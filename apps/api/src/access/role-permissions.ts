/**
 * Default permission catalog and role grants seeded into the database.
 * The database is the source of truth at runtime: administrators adjust
 * grants per role there (plan: fine-grained permissions, not hardcoded roles).
 */
export const PERMISSIONS = {
  'usuario.crear': 'Create users',
  'usuario.editar': 'Edit users, reset password and 2FA',
  'usuario.desactivar': 'Deactivate users',
  'rol.gestionar': 'Manage roles, permissions and user sede assignments',
  'sede.gestionar': 'Manage institution and sedes',
  'catalogo.gestionar': 'Load and update official catalogs',
  'auditoria.leer': 'Read and export the audit trail',
  'tarifas.editar': 'Edit fees and exemptions',
  'contrato.gestionar': 'Manage EPS contracts',
  'capita.cargar': 'Upload the monthly capitation population of a contract',
  'paciente.leer': 'Read patient administrative data',
  'paciente.crear': 'Register patients',
  'paciente.editar': 'Edit patient administrative data',
  'paciente.importar': 'Bulk import patients',
  'admision.gestionar': 'Register, activate and cancel admissions',
  'agenda.leer': 'Read the daily agenda',
  'agenda.configurar': "Configure professionals' schedules and blocks",
  'cita.gestionar': 'Assign, cancel and check in appointments',
  'caja.recaudar': 'Collect payments and close the cash register',
  'hc.leer': 'Read clinical content',
  'hc.escribir': 'Write clinical records',
  'hc.firmar': 'Sign clinical records',
  'hc.acceso_excepcional': 'Open clinical content with an audited reason',
} as const;

export type Permission = keyof typeof PERMISSIONS;

const ADMINISTRATIVE: Permission[] = ['paciente.leer', 'agenda.leer'];
const CLINICAL: Permission[] = ['hc.leer', 'hc.escribir', 'hc.firmar'];

export const ROLES: Record<string, { nombre: string; permisos: Permission[] }> = {
  administrador: {
    nombre: 'Administrador',
    permisos: [
      'usuario.crear',
      'usuario.editar',
      'usuario.desactivar',
      'rol.gestionar',
      'sede.gestionar',
      'catalogo.gestionar',
      'auditoria.leer',
      'tarifas.editar',
      'contrato.gestionar',
      'capita.cargar',
      'paciente.crear',
      'paciente.editar',
      'paciente.importar',
      'admision.gestionar',
      'cita.gestionar',
      'agenda.configurar',
      'hc.acceso_excepcional',
      ...ADMINISTRATIVE,
    ],
  },
  admisionista: {
    nombre: 'Admisionista',
    permisos: ['paciente.crear', 'paciente.editar', 'admision.gestionar', 'cita.gestionar', 'caja.recaudar', 'capita.cargar', ...ADMINISTRATIVE],
  },
  medico: { nombre: 'Médico', permisos: [...CLINICAL, ...ADMINISTRATIVE] },
  enfermeria: { nombre: 'Enfermería', permisos: [...CLINICAL, ...ADMINISTRATIVE] },
  auditor_medico: { nombre: 'Auditor médico', permisos: ['hc.leer', 'auditoria.leer', ...ADMINISTRATIVE] },
};

export function permissionsOf(rol: string): Permission[] {
  const def = ROLES[rol];
  if (!def) throw new Error(`Unknown role: ${rol}`);
  return def.permisos;
}

/** Permissions that open clinical content. */
export const CLINICAL_PERMISSIONS: readonly string[] = ['hc.leer', 'hc.escribir', 'hc.firmar'];

/**
 * Roles that may never hold clinical permissions, whatever an administrator
 * edits (plan: admisionista sees no clinical content; administrador only
 * through audited exceptional access).
 */
export const ROLES_WITHOUT_CLINICAL_ACCESS: readonly string[] = ['administrador', 'admisionista'];

/** The administrador role always keeps these, so the institution can always be administered. */
export const CORE_ADMIN_PERMISSIONS: readonly string[] = [
  'usuario.crear',
  'usuario.editar',
  'usuario.desactivar',
  'rol.gestionar',
  'hc.acceso_excepcional',
];

/** Holding any of these makes 2FA mandatory, whatever the role is called (plan: admins and signers). */
export const MFA_REQUIRED_PERMISSIONS: readonly string[] = ['hc.firmar', ...CORE_ADMIN_PERMISSIONS];
