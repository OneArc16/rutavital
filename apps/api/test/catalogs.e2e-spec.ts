import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AuditService } from '../src/audit/audit.service.js';
import { CatalogImportError, importCatalog } from '../src/catalogs/catalog-importer.js';
import { createTestApp, type TestContext } from './support/app.js';

const fixture = (name: string) => readFileSync(resolve(import.meta.dirname, 'fixtures/catalogos', name), 'utf8');

describe('catalog import (S6)', () => {
  let ctx: TestContext;
  let audit: AuditService;

  beforeAll(async () => {
    ctx = await createTestApp();
    audit = ctx.app.get(AuditService);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const v1 = new Date('2026-01-01T00:00:00Z');
  const v2 = new Date('2026-07-01T00:00:00Z');

  it('loads a catalog, then versions it with a newer official file', async () => {
    const first = await importCatalog(ctx.prisma, audit, {
      tipo: 'divipola',
      contenido: fixture('divipola-v1.csv'),
      archivo: 'divipola-v1.csv',
      vigenteDesde: v1,
    });
    expect(first).toEqual({ creados: 3, actualizados: 0, inactivados: 0, sinCambios: 1 });

    const second = await importCatalog(ctx.prisma, audit, {
      tipo: 'divipola',
      contenido: fixture('divipola-v2.csv'),
      archivo: 'divipola-v2.csv',
      vigenteDesde: v2,
    });
    expect(second).toEqual({ creados: 1, actualizados: 1, inactivados: 1, sinCambios: 2 });

    const rows = await ctx.prisma.catalogoDivipola.findMany({ orderBy: { codigo: 'asc' } });
    expect(rows.map((r) => [r.codigo, r.nombre, r.activo])).toEqual([
      ['05001', 'Medellín', true],
      ['08001', 'Barranquilla', true],
      ['11001', 'Bogotá, D.C.', true],
      ['76001', 'Cali', false],
      ['91001', 'Leticia', true],
    ]);
    expect(rows.find((r) => r.codigo === '05001')).toMatchObject({ departamentoCodigo: '05', departamentoNombre: 'Antioquia' });
    const cali = rows.find((r) => r.codigo === '76001')!;
    expect(cali.vigenteHasta).toEqual(v2);
    expect(rows.find((r) => r.codigo === '08001')!.vigenteDesde).toEqual(v2);
    expect(rows.find((r) => r.codigo === '05001')!.vigenteDesde).toEqual(v1);
  });

  it('is idempotent: the same file twice changes nothing', async () => {
    const input = { tipo: 'divipola' as const, contenido: fixture('divipola-v2.csv'), archivo: 'v2', vigenteDesde: v2 };
    expect(await importCatalog(ctx.prisma, audit, input)).toEqual({
      creados: 0,
      actualizados: 0,
      inactivados: 0,
      sinCambios: 4,
    });
  });

  it('writes nothing when any row is invalid, and reports the rows', async () => {
    const before = await ctx.prisma.catalogoDivipola.findMany();
    const attempt = importCatalog(ctx.prisma, audit, {
      tipo: 'divipola',
      contenido: fixture('divipola-invalido.csv'),
      archivo: 'divipola-invalido.csv',
      vigenteDesde: v2,
    });

    await expect(attempt).rejects.toBeInstanceOf(CatalogImportError);
    await expect(attempt).rejects.toMatchObject({
      errores: [{ fila: 3, campo: 'codigo', mensaje: 'Formato de código inválido: 999.' }],
    });
    expect(await ctx.prisma.catalogoDivipola.findMany()).toEqual(before);
  });

  it('audits each import with its counts', async () => {
    const rows = await ctx.prisma.auditoria.findMany({
      where: { accion: 'importar', entidad: 'catalogo_divipola' },
      orderBy: { fecha: 'asc' },
    });
    expect(rows).toHaveLength(3);
    expect(rows[1].detalle).toMatchObject({
      archivo: 'divipola-v2.csv',
      vigenteDesde: '2026-07-01',
      creados: 1,
      actualizados: 1,
      inactivados: 1,
    });
  });

  it('the API role cannot delete catalog rows', async () => {
    await expect(ctx.prisma.$executeRawUnsafe('DELETE FROM catalogo_divipola')).rejects.toThrow(/permission denied/);
  });
});
