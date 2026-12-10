import { Controller, Get, Module, NotFoundException, Param, Query } from '@nestjs/common';
import { REGIMEN } from '@rutavital/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';

/** Municipalities are searched; document types and EPS are short lists shown whole. */
const LIMITE_BUSQUEDA = 50;
const LIMITE_LISTA = 500;
const consultaSchema = z.object({ q: z.string().trim().max(60).optional(), regimen: z.enum(REGIMEN).optional() });

/**
 * SISPRO's EntidadResponsablePago type ("EPS REGIMEN CONTRIBUTIVO", "ENTIDAD ADAPTADA"…) is
 * stored in `regimenes`; these are the types that insure each regime. EPS without a type stay visible.
 */
const TIPOS_POR_REGIMEN: Record<(typeof REGIMEN)[number], string[]> = {
  contributivo: ['CONTRIBUTIVO', 'ENTIDAD ADAPTADA'],
  subsidiado: ['SUBSIDIADO'],
  especial: ['ESPECIAL Y DE EXCEPCION'],
  excepcion: ['ESPECIAL Y DE EXCEPCION'],
  no_asegurado: [],
};

/**
 * Read-only lookup of the official catalogs in force, for form selectors. Any
 * signed-in user may read them: they are public reference data from the norms.
 */
@Controller('catalogos')
export class CatalogosController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':tipo')
  consultar(@Param('tipo') tipo: string, @Query({ schema: consultaSchema }) { q, regimen }: z.infer<typeof consultaSchema>) {
    const filtro = q
      ? { activo: true, OR: [{ codigo: { startsWith: q } }, { nombre: { contains: q, mode: 'insensitive' as const } }] }
      : { activo: true };
    const base = { where: filtro, orderBy: { nombre: 'asc' as const }, take: tipo === 'divipola' ? LIMITE_BUSQUEDA : LIMITE_LISTA };
    switch (tipo) {
      case 'tipo-documento':
        return this.prisma.catalogoTipoDocumento.findMany({ ...base, select: { codigo: true, nombre: true } });
      case 'eps': {
        if (!regimen) return this.prisma.catalogoEps.findMany({ ...base, select: { codigo: true, nombre: true } });
        const tipos = TIPOS_POR_REGIMEN[regimen];
        if (tipos.length === 0) return [];
        return this.prisma.catalogoEps.findMany({
          ...base,
          where: {
            ...filtro,
            AND: [{ OR: [{ regimenes: null }, ...tipos.map((t) => ({ regimenes: { contains: t, mode: 'insensitive' as const } }))] }],
          },
          select: { codigo: true, nombre: true },
        });
      }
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
