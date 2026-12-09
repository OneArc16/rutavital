import { Controller, Get, Module, NotFoundException, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';

/** Municipalities are searched; document types and EPS are short lists shown whole. */
const LIMITE_BUSQUEDA = 50;
const LIMITE_LISTA = 500;
const consultaSchema = z.object({ q: z.string().trim().max(60).optional() });

/**
 * Read-only lookup of the official catalogs in force, for form selectors. Any
 * signed-in user may read them: they are public reference data from the norms.
 */
@Controller('catalogos')
export class CatalogosController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':tipo')
  consultar(@Param('tipo') tipo: string, @Query({ schema: consultaSchema }) { q }: z.infer<typeof consultaSchema>) {
    const filtro = q
      ? { activo: true, OR: [{ codigo: { startsWith: q } }, { nombre: { contains: q, mode: 'insensitive' as const } }] }
      : { activo: true };
    const base = { where: filtro, orderBy: { nombre: 'asc' as const }, take: tipo === 'divipola' ? LIMITE_BUSQUEDA : LIMITE_LISTA };
    switch (tipo) {
      case 'tipo-documento':
        return this.prisma.catalogoTipoDocumento.findMany({ ...base, select: { codigo: true, nombre: true } });
      case 'eps':
        return this.prisma.catalogoEps.findMany({ ...base, select: { codigo: true, nombre: true } });
      case 'divipola':
        return this.prisma.catalogoDivipola.findMany({
          ...base,
          select: { codigo: true, nombre: true, departamentoNombre: true },
        });
      default:
        throw new NotFoundException('Catálogo no disponible.');
    }
  }
}

@Module({ controllers: [CatalogosController] })
export class CatalogosModule {}
