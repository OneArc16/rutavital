import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, session } from '../lib/api';
import { AuthContext, AVISOS, type AuthApi, type Paso, type SedeAcceso, type SesionAbierta, type Usuario } from './auth';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Paso>({ paso: 'cargando' });
  const [usuarioIngresado, setUsuarioIngresado] = useState('');
  const [ultimaActividad, setUltimaActividad] = useState(() => Date.now());
  const iniciado = useRef(false);

  const volverAlLogin = useCallback((aviso?: string) => {
    session.clear();
    setEstado({ paso: 'login', aviso });
  }, []);

  /** After a token: pending steps first, then the user and their sedes. */
  const continuar = useCallback(async () => {
    const { debeCambiarContrasena, configurar2fa } = session.pendientes();
    if (debeCambiarContrasena) return setEstado({ paso: 'cambiarContrasena' });
    if (configurar2fa) return setEstado({ paso: 'configurar2fa' });

    const [usuario, sedes] = await Promise.all([api.get<Usuario>('/auth/me'), api.get<SedeAcceso[]>('/auth/sedes')]);
    if (sedes.length === 0) return setEstado({ paso: 'sinSedes', usuario });
    if (sedes.length === 1) {
      session.setSede(sedes[0].sedeId);
      return setEstado({ paso: 'listo', usuario, sede: sedes[0], sedes });
    }
    setEstado({ paso: 'elegirSede', usuario, sedes });
  }, []);

  const abrir = useCallback(
    async (s: SesionAbierta) => {
      session.setAccessToken(s.accessToken);
      session.setPendientes({ debeCambiarContrasena: s.debeCambiarContrasena, configurar2fa: s.configurar2fa });
      await continuar();
    },
    [continuar],
  );

  useEffect(() => {
    session.onExpired(() => volverAlLogin(AVISOS.sesionExpirada));
    session.onActivity(() => setUltimaActividad(Date.now()));
    if (iniciado.current) return;
    iniciado.current = true;
    // A page reload keeps the HttpOnly refresh cookie: resume the session if it is still valid.
    void session.refresh().then(async (ok) => {
      if (!ok) return setEstado({ paso: 'login' });
      try {
        await continuar();
      } catch {
        volverAlLogin();
      }
    });
  }, [continuar, volverAlLogin]);

  const value = useMemo<AuthApi>(
    () => ({
      estado,
      usuarioIngresado,
      ultimaActividad,
      async renovarSesion() {
        await api.get('/auth/me');
      },
      async iniciar(usuario, password) {
        setUsuarioIngresado(usuario);
        const r = await api.post<SesionAbierta | { requiere2fa: true; desafio: string }>(
          '/auth/login',
          { usuario, password },
          { auth: false },
        );
        if ('requiere2fa' in r) return setEstado({ paso: 'codigo2fa', desafio: r.desafio });
        await abrir(r);
      },
      async verificar2fa(codigo) {
        if (estado.paso !== 'codigo2fa') return;
        const r = await api.post<SesionAbierta>('/auth/login/2fa', { desafio: estado.desafio, codigo }, { auth: false });
        await abrir(r);
      },
      async cambiarContrasena(actual, nueva) {
        await api.post('/auth/change-password', { actual, nueva });
        volverAlLogin(AVISOS.contrasenaCambiada);
      },
      iniciarConfiguracion2fa: () => api.post('/auth/2fa/setup'),
      async confirmar2fa(codigo) {
        await api.post('/auth/2fa/confirm', { codigo });
        volverAlLogin(AVISOS.dosPasosActivado);
      },
      elegirSede(sede) {
        if (estado.paso !== 'elegirSede' && estado.paso !== 'listo') return;
        session.setSede(sede.sedeId);
        setEstado({ paso: 'listo', usuario: estado.usuario, sede, sedes: estado.sedes });
      },
      async salir(aviso = AVISOS.salida) {
        try {
          await api.post('/auth/logout');
        } catch {
          // The server session may already be gone; the local one is cleared anyway.
        }
        volverAlLogin(aviso);
      },
    }),
    [estado, usuarioIngresado, ultimaActividad, abrir, volverAlLogin],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
