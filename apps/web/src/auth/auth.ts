import { createContext, useContext } from 'react';

export interface Usuario {
  id: string;
  usuario: string;
  nombres: string;
  apellidos: string;
  email: string;
}

export interface SedeAcceso {
  sedeId: string;
  nombre: string;
  roles: string[];
  permisos: string[];
}

export interface SesionAbierta {
  accessToken: string;
  debeCambiarContrasena: boolean;
  configurar2fa: boolean;
}

/** Every screen of the sign-in flow is a state: no URL can skip a required step. */
export type Paso =
  | { paso: 'cargando' }
  | { paso: 'login'; aviso?: string }
  | { paso: 'codigo2fa'; desafio: string }
  | { paso: 'cambiarContrasena' }
  | { paso: 'configurar2fa' }
  | { paso: 'elegirSede'; usuario: Usuario; sedes: SedeAcceso[] }
  | { paso: 'sinSedes'; usuario: Usuario }
  | { paso: 'listo'; usuario: Usuario; sede: SedeAcceso; sedes: SedeAcceso[] };

/** Plan: the server closes the session after 60 minutes without activity; the browser warns at 55. */
export const INACTIVIDAD_MS = 60 * 60 * 1000;
export const AVISO_INACTIVIDAD_MS = 55 * 60 * 1000;

export const AVISOS = {
  contrasenaCambiada: 'Contraseña actualizada. Ingrese con la nueva contraseña.',
  dosPasosActivado: 'Verificación en dos pasos activada. Ingrese de nuevo con su código.',
  sesionExpirada: 'Su sesión expiró. Ingrese de nuevo.',
  inactividad: 'Su sesión se cerró por inactividad. Ingrese de nuevo.',
  salida: 'Sesión cerrada.',
} as const;

export interface AuthApi {
  estado: Paso;
  /** Username typed at login: the password policy rejects passwords that contain it. */
  usuarioIngresado: string;
  iniciar(usuario: string, password: string): Promise<void>;
  verificar2fa(codigo: string): Promise<void>;
  cambiarContrasena(actual: string, nueva: string): Promise<void>;
  iniciarConfiguracion2fa(): Promise<{ secret: string; otpauthUri: string }>;
  confirmar2fa(codigo: string): Promise<void>;
  elegirSede(sede: SedeAcceso): void;
  /** Time (ms) of the last successful authenticated request: the server's inactivity clock. */
  ultimaActividad: number;
  /** Makes an authenticated request so the server renews the inactivity window. */
  renovarSesion(): Promise<void>;
  salir(aviso?: string): Promise<void>;
}

export const AuthContext = createContext<AuthApi | null>(null);

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
