import { PERMISSIONS, ROLES, permissionsOf } from './role-permissions.js';

const CLINICAL_READ = 'hc.leer';
const CLINICAL_WRITE = ['hc.escribir', 'hc.firmar'];

describe('role permissions (S2)', () => {
  it('defines the five minimum roles from the plan', () => {
    expect(Object.keys(ROLES).sort()).toEqual(
      ['administrador', 'admisionista', 'auditor_medico', 'enfermeria', 'medico'].sort(),
    );
  });

  it('only grants permissions that exist in the catalog', () => {
    for (const rol of Object.keys(ROLES)) {
      for (const permiso of permissionsOf(rol)) {
        expect(PERMISSIONS).toHaveProperty(permiso);
      }
    }
  });

  it('admisionista does not see clinical content', () => {
    expect(permissionsOf('admisionista')).not.toContain(CLINICAL_READ);
    expect(permissionsOf('admisionista')).toContain('paciente.crear');
  });

  it('auditor medico has clinical read-only access', () => {
    expect(permissionsOf('auditor_medico')).toContain(CLINICAL_READ);
    for (const p of CLINICAL_WRITE) expect(permissionsOf('auditor_medico')).not.toContain(p);
  });

  it('administrador reaches clinical content only through exceptional access', () => {
    const admin = permissionsOf('administrador');
    expect(admin).not.toContain(CLINICAL_READ);
    for (const p of CLINICAL_WRITE) expect(admin).not.toContain(p);
    expect(admin).toContain('hc.acceso_excepcional');
    expect(admin).toContain('usuario.crear');
  });

  it('medico and enfermeria can read, write and sign clinical records', () => {
    for (const rol of ['medico', 'enfermeria']) {
      expect(permissionsOf(rol)).toEqual(expect.arrayContaining([CLINICAL_READ, ...CLINICAL_WRITE]));
    }
  });

  it('rejects an unknown role', () => {
    expect(() => permissionsOf('superusuario')).toThrow('Unknown role: superusuario');
  });
  it('admissions assign appointments; only administrators configure professional schedules (citas S2, S4)', () => {
    expect(permissionsOf('admisionista')).toContain('cita.gestionar');
    expect(permissionsOf('administrador')).toEqual(expect.arrayContaining(['cita.gestionar', 'agenda.configurar']));
    for (const rol of ['admisionista', 'medico', 'enfermeria', 'auditor_medico']) expect(permissionsOf(rol)).not.toContain('agenda.configurar');
  });
});
