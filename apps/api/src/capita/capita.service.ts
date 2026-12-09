import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ContratosService } from '../contratos/contratos.service.js';
import type { AccionCapita, NovedadCapita } from '../generated/prisma/client.js';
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
  pacienteNoEncontrado: 'Paciente no encontrado.',
  admisionNoEncontrada: 'Admisión no encontrada.',
  sinContrato: 'No hay contrato por cápita vigente con la EPS y el régimen del paciente en esta sede.',
  sinCargue: (periodo: string) => `No se ha cargado la población de ${periodo}.`,
  noEsta: (periodo: string) => `No está en la cápita de ${periodo}.`,
  adresIncompleta: 'Anote el resultado y la fecha de la consulta en ADRES.',
} as const;

const LOTE = 5000;

@Injectable()
export class CapitaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contratos: ContratosService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Plan: "al buscar el paciente aparece un indicador: En cápita · EPS · régimen ·
   * periodo o No está en la cápita". Looks the patient up in the population of the
   * month of `fecha` for the capitation contracts in force in the active sede.
   */
  async indicador(pacienteId: string, fecha: string, actor: Actor) {
    const p = await this.prisma.paciente.findUnique({
      where: { id: pacienteId },
      select: { tipoDoc: true, numDoc: true, regimen: true, eps: { select: { codigo: true, nombre: true } } },
    });
    if (!p) throw new NotFoundException(MENSAJES_CAPITA.pacienteNoEncontrado);
    const periodo = fecha.slice(0, 7);
    const capitas = (await this.contratos.vigentes(p.eps?.codigo ?? null, p.regimen, actor.sedeId, fecha)).filter(
      (c) => c.modalidad === 'capita',
    );
    if (capitas.length === 0) return { enCapita: false, motivo: MENSAJES_CAPITA.sinContrato };

    const ids = capitas.map((c) => c.id);
    if ((await this.prisma.carguePoblacion.count({ where: { contratoId: { in: ids }, periodo } })) === 0) {
      return { enCapita: false, motivo: MENSAJES_CAPITA.sinCargue(periodo) };
    }
    const afiliado = await this.prisma.poblacionAsignada.findFirst({
      where: { tipoDoc: p.tipoDoc, numDoc: p.numDoc, periodo, contratoId: { in: ids } },
      select: { contratoId: true },
    });
    if (!afiliado) return { enCapita: false, motivo: MENSAJES_CAPITA.noEsta(periodo) };
    const contrato = capitas.find((c) => c.id === afiliado.contratoId)!;
    return {
      enCapita: true,
      eps: p.eps,
      regimen: p.regimen,
      periodo,
      contrato: { id: contrato.id, numero: contrato.numero },
      etiqueta: `En cápita · ${p.eps!.nombre} · ${p.regimen} · ${periodo}`,
    };
  }

  /** Records what admissions did when the patient was not in the capitation population. */
  async registrarNovedad(
    admisionId: string,
    dto: { accion: AccionCapita; resultado?: string; fechaVerificacion?: string; observaciones?: string },
    actor: Actor,
  ) {
    if (dto.accion === 'verificacion_adres' && (!dto.resultado || !dto.fechaVerificacion)) {
      throw new BadRequestException(MENSAJES_CAPITA.adresIncompleta);
    }
    const novedad = await this.prisma.withSede(actor.sedeId, async (tx) => {
      if (!(await tx.admision.findUnique({ where: { id: admisionId }, select: { id: true } }))) {
        throw new NotFoundException(MENSAJES_CAPITA.admisionNoEncontrada);
      }
      return tx.novedadCapita.create({
        data: {
          sedeId: actor.sedeId,
          admisionId,
          accion: dto.accion,
          resultado: dto.resultado ?? null,
          fechaVerificacion: dto.fechaVerificacion ? new Date(`${dto.fechaVerificacion}T00:00:00Z`) : null,
          observaciones: dto.observaciones ?? null,
          usuarioId: actor.usuarioId,
        },
      });
    });
    const vista = vistaNovedad(novedad);
    await this.audit.record({
      accion: 'crear',
      entidad: 'novedad_capita',
      entidadId: novedad.id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      despues: vista,
    });
    return vista;
  }

  novedades(admisionId: string, actor: Actor) {
    return this.prisma.withSede(actor.sedeId, async (tx) => {
      if (!(await tx.admision.findUnique({ where: { id: admisionId }, select: { id: true } }))) {
        throw new NotFoundException(MENSAJES_CAPITA.admisionNoEncontrada);
      }
      return (await tx.novedadCapita.findMany({ where: { admisionId }, orderBy: { creadoEn: 'asc' } })).map(vistaNovedad);
    });
  }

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

function vistaNovedad(n: NovedadCapita) {
  return { ...n, fechaVerificacion: n.fechaVerificacion ? n.fechaVerificacion.toISOString().slice(0, 10) : null };
}
