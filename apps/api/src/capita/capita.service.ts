import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parsePoblacion, periodoAnterior } from './poblacion-file.js';

export interface Actor extends RequestMeta {
  usuarioId: string;
  sedeId: string;
}

export const MENSAJES_CAPITA = {
  contratoNoEncontrado: 'Contrato no encontrado.',
  noCapita: 'Solo los contratos por cápita tienen población asignada.',
  sedeAjena: 'El contrato no incluye la sede activa.',
  duplicado: (periodo: string) => `Ya se cargó la población de ${periodo} para este contrato.`,
  sinArchivo: 'Adjunte el archivo.',
} as const;

const LOTE = 5000;

@Injectable()
export class CapitaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Monthly population of a capitation contract (plan: validates the structure,
   * counts records, shows additions and removals against the previous month).
   * All-or-nothing: a file with invalid rows is rejected with the row list.
   */
  async cargar(contratoId: string, periodo: string, archivo: Express.Multer.File | undefined, actor: Actor) {
    if (!archivo) throw new BadRequestException(MENSAJES_CAPITA.sinArchivo);
    const contrato = await this.prisma.contrato.findUnique({ where: { id: contratoId }, include: { sedes: true } });
    if (!contrato) throw new NotFoundException(MENSAJES_CAPITA.contratoNoEncontrado);
    if (contrato.modalidad !== 'capita') throw new BadRequestException(MENSAJES_CAPITA.noCapita);
    if (!contrato.sedes.some((s) => s.sedeId === actor.sedeId)) throw new ForbiddenException(MENSAJES_CAPITA.sedeAjena);

    const { afiliados, errores } = parsePoblacion(archivo.buffer.toString('utf8'));
    if (errores.length > 0) throw new BadRequestException(errores.slice(0, 100));

    const anterior = await this.prisma.carguePoblacion.findUnique({
      where: { contratoId_periodo: { contratoId, periodo: periodoAnterior(periodo) } },
      select: { id: true },
    });
    const previos = new Set(
      anterior
        ? (await this.prisma.poblacionAsignada.findMany({ where: { cargueId: anterior.id }, select: { tipoDoc: true, numDoc: true } })).map(
            (a) => `${a.tipoDoc}:${a.numDoc}`,
          )
        : [],
    );
    const actuales = new Set(afiliados.map((a) => `${a.tipoDoc}:${a.numDoc}`));
    const altas = [...actuales].filter((k) => !previos.has(k)).length;
    const bajas = [...previos].filter((k) => !actuales.has(k)).length;

    let cargue;
    try {
      cargue = await this.prisma.$transaction(
        async (tx) => {
          const c = await tx.carguePoblacion.create({
            data: {
              contratoId,
              periodo,
              archivo: archivo.originalname.slice(0, 200),
              totalRegistros: afiliados.length,
              altas,
              bajas,
              cargadoPorId: actor.usuarioId,
            },
          });
          for (let i = 0; i < afiliados.length; i += LOTE) {
            await tx.poblacionAsignada.createMany({
              data: afiliados.slice(i, i + LOTE).map((a) => ({
                ...a,
                cargueId: c.id,
                contratoId,
                periodo,
                fechaNacimiento: a.fechaNacimiento ? new Date(`${a.fechaNacimiento}T00:00:00Z`) : null,
              })),
            });
          }
          return c;
        },
        { timeout: 5 * 60 * 1000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(MENSAJES_CAPITA.duplicado(periodo));
      }
      throw error;
    }

    await this.audit.record({
      accion: 'importar',
      entidad: 'cargue_poblacion',
      entidadId: cargue.id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      detalle: { contratoId, periodo, archivo: cargue.archivo, totalRegistros: afiliados.length, altas, bajas },
    });
    return { id: cargue.id, contratoId, periodo, totalRegistros: afiliados.length, altas, bajas };
  }
}
