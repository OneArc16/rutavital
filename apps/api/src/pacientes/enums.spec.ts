import {
  CURSOS_VIDA,
  DISCAPACIDAD,
  ESTADOS_ADMISION,
  ETNIA,
  IDENTIDAD_GENERO,
  RANGO_INGRESO,
  TIPO_AFILIADO,
  REGIMEN,
  SEXO_BIOLOGICO,
  TIPOS_ATENCION,
  ZONA,
} from '@rutavital/shared';
import {
  CursoVida,
  Discapacidad,
  EstadoAdmision,
  Etnia,
  IdentidadGenero,
  RangoIngreso,
  TipoAfiliado,
  Regimen,
  SexoBiologico,
  TipoAtencion,
  Zona,
} from '../generated/prisma/enums.js';

/** The shared schemas and the database enums must list the same values. */
describe('patient vocabularies match the database enums', () => {
  it.each([
    ['sexo_biologico', SEXO_BIOLOGICO, SexoBiologico],
    ['identidad_genero', IDENTIDAD_GENERO, IdentidadGenero],
    ['regimen', REGIMEN, Regimen],
    ['etnia', ETNIA, Etnia],
    ['discapacidad', DISCAPACIDAD, Discapacidad],
    ['zona', ZONA, Zona],
  ])('%s', (_name, shared, db) => {
    expect([...shared].sort()).toEqual(Object.values(db).sort());
  });
});

describe('admission vocabularies match the database enums', () => {
  it.each([
    ['estado_admision', ESTADOS_ADMISION, EstadoAdmision],
    ['tipo_atencion', TIPOS_ATENCION, TipoAtencion],
    ['curso_vida', CURSOS_VIDA, CursoVida],
    ['tipo_afiliado', TIPO_AFILIADO, TipoAfiliado],
    ['rango_ingreso', RANGO_INGRESO, RangoIngreso],
  ])('%s', (_name, shared, db) => {
    expect([...shared].sort()).toEqual(Object.values(db).sort());
  });
});
