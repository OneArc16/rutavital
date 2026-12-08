import { Controller, Get } from '@nestjs/common';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, type AuthContext } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Professionals that can be assigned attentions in the active sede (activation dropdown). */
@Controller('profesionales')
export class ProfesionalesController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('admision.gestionar')
  @Get()
  async disponibles(@CurrentAuth() auth: AuthContext) {
    const filas = await this.prisma.profesional.findMany({
      where: {
        activo: true,
        usuario: {
          activo: true,
          asignaciones: {
            some: { sedeId: auth.sedeId, rol: { permisos: { some: { permiso: { codigo: 'hc.escribir' } } } } },
          },
        },
      },
      select: {
        id: true,
        usuarioId: true,
        profesion: true,
        especialidad: true,
        usuario: { select: { nombres: true, apellidos: true } },
      },
      orderBy: [{ usuario: { apellidos: 'asc' } }, { usuario: { nombres: 'asc' } }],
    });
    return filas.map(({ usuario, ...p }) => ({ ...p, nombre: `${usuario.nombres} ${usuario.apellidos}` }));
  }
}
