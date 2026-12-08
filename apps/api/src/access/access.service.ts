import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export interface SedeAccess {
  sedeId: string;
  nombre: string;
  roles: string[];
  permisos: string[];
}

/** Resolves what a user may do, per sede, from the database (admins edit grants there). */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Permissions in one active sede, or null when the user has no role there (or the sede is inactive). */
  async permissionsIn(usuarioId: string, sedeId: string): Promise<Set<string> | null> {
    const rows = await this.prisma.usuarioRolSede.findMany({
      where: { usuarioId, sedeId, sede: { activa: true } },
      select: { rol: { select: { permisos: { select: { permiso: { select: { codigo: true } } } } } } },
    });
    if (rows.length === 0) return null;
    return new Set(rows.flatMap((r) => r.rol.permisos.map((p) => p.permiso.codigo)));
  }

  /** Active sedes where the user holds `permiso`: the sedes where they may perform that action. */
  async sedesConPermiso(usuarioId: string, permiso: string): Promise<Set<string>> {
    const rows = await this.prisma.usuarioRolSede.findMany({
      where: {
        usuarioId,
        sede: { activa: true },
        rol: { permisos: { some: { permiso: { codigo: permiso } } } },
      },
      select: { sedeId: true },
    });
    return new Set(rows.map((r) => r.sedeId));
  }

  /** Sedes the user can work in, for the sede selector. */
  async sedesOf(usuarioId: string): Promise<SedeAccess[]> {
    const rows = await this.prisma.usuarioRolSede.findMany({
      where: { usuarioId, sede: { activa: true } },
      select: {
        sede: { select: { id: true, nombre: true } },
        rol: { select: { codigo: true, permisos: { select: { permiso: { select: { codigo: true } } } } } },
      },
      orderBy: { sede: { nombre: 'asc' } },
    });

    const bySede = new Map<string, SedeAccess>();
    for (const { sede, rol } of rows) {
      const entry = bySede.get(sede.id) ?? { sedeId: sede.id, nombre: sede.nombre, roles: [], permisos: [] };
      entry.roles.push(rol.codigo);
      entry.permisos.push(...rol.permisos.map((p) => p.permiso.codigo));
      bySede.set(sede.id, entry);
    }
    return [...bySede.values()].map((s) => ({ ...s, permisos: [...new Set(s.permisos)].sort() }));
  }
}
