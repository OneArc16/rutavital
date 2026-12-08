import { DISCAPACIDAD, ETNIA, IDENTIDAD_GENERO, REGIMEN, SEXO_BIOLOGICO, ZONA } from '@rutavital/shared';
import { Discapacidad, Etnia, IdentidadGenero, Regimen, SexoBiologico, Zona } from '../generated/prisma/enums.js';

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
