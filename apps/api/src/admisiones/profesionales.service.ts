import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Single rule for "can attend in this sede": active record, active user, a role that writes clinical records there. */
function disponibleEn(sedeId: string): Prisma.ProfesionalWhereInput {
  return {
    activo: true,
    usuario: {
      activo: true,
      asignaciones: {
        some: { sedeId, sede: { activa: true }, rol: { permisos: { some: { permiso: { codigo: 'hc.escribir' } } } } },
      },
    },
  };
}

@Injectable()
export class ProfesionalesService {
  constructor(private readonly prisma: PrismaService) {}

  async disponibles(sedeId: string) {
    const filas = await this.prisma.profesional.findMany({
      where: disponibleEn(sedeId),
      select: {
        id: true,
        usuarioId: true,
        profesion: true,
        especialidad: true,
        registroRethus: true,
        usuario: { select: { nombres: true, apellidos: true } },
      },
      orderBy: [{ usuario: { apellidos: 'asc' } }, { usuario: { nombres: 'asc' } }],
    });
    return filas.map(({ usuario, ...p }) => ({ ...p, nombre: `${usuario.nombres} ${usuario.apellidos}` }));
  }

  async atiendeEn(profesionalId: string, sedeId: string): Promise<boolean> {
    return (await this.prisma.profesional.count({ where: { id: profesionalId, ...disponibleEn(sedeId) } })) > 0;
  }
}
