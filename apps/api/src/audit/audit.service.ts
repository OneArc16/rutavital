import { Injectable } from '@nestjs/common';
import { Prisma, type AccionAuditoria } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { redactSecrets } from './redact.js';

export interface AuditEntry {
  accion: AccionAuditoria;
  entidad: string;
  entidadId?: string;
  usuarioId?: string | null;
  sedeId?: string | null;
  antes?: unknown;
  despues?: unknown;
  detalle?: unknown;
  ip?: string;
  userAgent?: string;
}

function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === undefined || value === null) return Prisma.DbNull;
  return redactSecrets(value) as Prisma.InputJsonValue;
}

/** Writes to the append-only audit trail (who did what, when, from where). */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.prisma.auditoria.create({
      data: {
        accion: entry.accion,
        entidad: entry.entidad,
        entidadId: entry.entidadId,
        usuarioId: entry.usuarioId ?? null,
        sedeId: entry.sedeId ?? null,
        antes: toJson(entry.antes),
        despues: toJson(entry.despues),
        detalle: toJson(entry.detalle),
        ip: entry.ip,
        userAgent: entry.userAgent,
      },
    });
  }
}
