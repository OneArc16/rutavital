import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { TipoSoporte } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ObjectStoreService } from '../storage/object-store.service.js';
import { MENSAJES_ADMISION, type Actor } from './admisiones.service.js';

export const MAX_SOPORTE_BYTES = 10 * 1024 * 1024;

export const MENSAJES_SOPORTE = {
  sinArchivo: 'Adjunte el archivo.',
  formato: 'El archivo debe ser PDF, JPG o PNG.',
  noEncontrado: 'Soporte no encontrado.',
  integridad: 'El archivo no coincide con su huella de integridad (SHA-256).',
} as const;

/** Detects the real type from the first bytes ("magic numbers"), ignoring name and declared type. */
export function tipoReal(bytes: Buffer): string | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  return null;
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Supports are delivered while the admission waits for the professional (plan: "Entrega de soportes"). */
const ESTADOS_QUE_ACEPTAN_SOPORTES = ['registrada', 'activada'];

@Injectable()
export class SoportesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: ObjectStoreService,
    private readonly audit: AuditService,
  ) {}

  async subir(admisionId: string, tipo: TipoSoporte, archivo: Express.Multer.File | undefined, actor: Actor) {
    if (!archivo) throw new BadRequestException(MENSAJES_SOPORTE.sinArchivo);
    const contentType = tipoReal(archivo.buffer);
    if (!contentType) throw new BadRequestException(MENSAJES_SOPORTE.formato);

    const admision = await this.prisma.withSede(actor.sedeId, (tx) => tx.admision.findUnique({ where: { id: admisionId } }));
    if (!admision) throw new NotFoundException(MENSAJES_ADMISION.noEncontrada);
    if (!ESTADOS_QUE_ACEPTAN_SOPORTES.includes(admision.estado)) throw new ConflictException(MENSAJES_ADMISION.estadoInvalido);

    const id = randomUUID();
    const claveObjeto = `sedes/${actor.sedeId}/admisiones/${admisionId}/${id}`;
    const hashSha256 = sha256(archivo.buffer);
    // Object first: a failed insert leaves an orphan object, never a row without its file.
    await this.store.put(claveObjeto, archivo.buffer, contentType);
    const soporte = await this.prisma.withSede(actor.sedeId, (tx) =>
      tx.soporteAdmision.create({
        data: {
          id,
          admisionId,
          sedeId: actor.sedeId,
          tipo,
          nombreOriginal: archivo.originalname.slice(0, 200),
          contentType,
          tamanoBytes: archivo.size,
          hashSha256,
          claveObjeto,
          subidoPorId: actor.usuarioId,
        },
      }),
    );
    await this.registrar('crear', soporte.id, actor, { despues: { admisionId, tipo, hashSha256, tamanoBytes: archivo.size } });
    return soporte;
  }

  async listar(admisionId: string, actor: Actor) {
    return this.prisma.withSede(actor.sedeId, async (tx) => {
      if (!(await tx.admision.findUnique({ where: { id: admisionId }, select: { id: true } }))) {
        throw new NotFoundException(MENSAJES_ADMISION.noEncontrada);
      }
      return tx.soporteAdmision.findMany({ where: { admisionId }, orderBy: { subidoEn: 'asc' } });
    });
  }

  /** Every download is checked against the stored SHA-256: an altered file is never served. */
  async descargar(admisionId: string, soporteId: string, actor: Actor) {
    const soporte = await this.prisma.withSede(actor.sedeId, (tx) =>
      tx.soporteAdmision.findFirst({ where: { id: soporteId, admisionId } }),
    );
    if (!soporte) throw new NotFoundException(MENSAJES_SOPORTE.noEncontrado);
    const bytes = await this.store.get(soporte.claveObjeto);
    if (sha256(bytes) !== soporte.hashSha256) {
      await this.registrar('ver', soporte.id, actor, { detalle: { integridad: 'fallida' } });
      throw new ConflictException(MENSAJES_SOPORTE.integridad);
    }
    await this.registrar('ver', soporte.id, actor);
    return { soporte, bytes };
  }

  private registrar(accion: 'crear' | 'ver', soporteId: string, actor: Actor, snapshot: { despues?: unknown; detalle?: unknown } = {}) {
    return this.audit.record({
      accion,
      entidad: 'soporte_admision',
      entidadId: soporteId,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      ...snapshot,
    });
  }
}
