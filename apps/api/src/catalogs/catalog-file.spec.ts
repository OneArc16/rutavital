import { parseCatalogFile } from './catalog-file.js';

describe('parseCatalogFile (S6)', () => {
  it('reads codigo and nombre, trimming values', () => {
    const { items, errors } = parseCatalogFile('cie10', 'codigo,nombre\n A000 , Cólera debida a Vibrio cholerae \n');
    expect(errors).toEqual([]);
    expect(items).toEqual([{ codigo: 'A000', nombre: 'Cólera debida a Vibrio cholerae', extra: {}, datos: null }]);
  });

  it('accepts official-style headers: accents, case, semicolons and a BOM', () => {
    const { items, errors } = parseCatalogFile('cups', '﻿Código;Nombre;Descripción\n890201;CONSULTA DE PRIMERA VEZ POR MEDICINA GENERAL;x\n');
    expect(errors).toEqual([]);
    expect(items[0]).toEqual({
      codigo: '890201',
      nombre: 'CONSULTA DE PRIMERA VEZ POR MEDICINA GENERAL',
      extra: {},
      datos: { descripcion: 'x' },
    });
  });

  it('maps catalog-specific columns', () => {
    const csv = 'codigo,nombre,departamento_codigo,departamento_nombre\n05001,Medellín,05,Antioquia\n';
    expect(parseCatalogFile('divipola', csv).items[0]).toEqual({
      codigo: '05001',
      nombre: 'Medellín',
      extra: { departamentoCodigo: '05', departamentoNombre: 'Antioquia' },
      datos: null,
    });
  });

  it('reports a missing required column', () => {
    const { errors } = parseCatalogFile('divipola', 'codigo,nombre\n05001,Medellín\n');
    expect(errors).toContainEqual({ fila: 1, campo: 'departamento_codigo', mensaje: 'Falta la columna obligatoria.' });
  });

  it('reports row errors with the line number of the file', () => {
    const csv = 'codigo,nombre\nA000,Cólera\n,Sin código\nA000,Repetido\nZZ,Mal formado\nB001,\n';
    expect(parseCatalogFile('cie10', csv).errors).toEqual([
      { fila: 3, campo: 'codigo', mensaje: 'El código es obligatorio.' },
      { fila: 4, campo: 'codigo', mensaje: 'Código repetido en el archivo (fila 2).' },
      { fila: 5, campo: 'codigo', mensaje: 'Formato de código inválido: ZZ.' },
      { fila: 6, campo: 'nombre', mensaje: 'El nombre es obligatorio.' },
    ]);
  });

  it('rejects an empty file', () => {
    expect(parseCatalogFile('cie10', 'codigo,nombre\n').errors).toEqual([
      { fila: 1, campo: '', mensaje: 'El archivo no tiene filas.' },
    ]);
  });

  it('rejects an unknown catalog', () => {
    expect(() => parseCatalogFile('inventado' as never, 'codigo,nombre\n')).toThrow('Unknown catalog: inventado');
  });
});
