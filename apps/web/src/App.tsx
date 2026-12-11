import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AdmisionesPage } from './admisiones/AdmisionesPage';
import { AdmisionPage } from './admisiones/AdmisionPage';
import { AgendaPage } from './agenda/AgendaPage';
import { BandejaPage } from './bandeja/BandejaPage';
import { CajaPage } from './caja/CajaPage';
import { CitasPage } from './citas/CitasPage';
import { GenerarAgendaPage } from './citas/GenerarAgendaPage';
import { HorarioLaboralPage } from './citas/HorarioLaboralPage';
import { ReciboPage } from './caja/ReciboPage';
import { AppShell } from './app/AppShell';
import { Notificaciones } from './components/Notificaciones';
import { InicioPage } from './app/InicioPage';
import { PacienteFormPage } from './pacientes/PacienteFormPage';
import { PacientesPage } from './pacientes/PacientesPage';
import { usePermisos } from './app/modulos';
import { ApiError } from './lib/api';
import { notificar } from './lib/notificar';
import { useAuth } from './auth/auth';
import { AuthProvider } from './auth/AuthContext';
import {
  CambiarContrasenaScreen,
  Codigo2faScreen,
  Configurar2faScreen,
  ElegirSedeScreen,
  LoginScreen,
  SinSedesScreen,
} from './auth/screens';

function Pantalla() {
  const { estado } = useAuth();
  switch (estado.paso) {
    case 'cargando':
      return (
        <main className="grid min-h-dvh place-items-center" aria-busy="true">
          <LoaderCircle aria-label="Cargando" className="size-6 animate-spin text-primario" />
        </main>
      );
    case 'login':
      return <LoginScreen aviso={estado.aviso} />;
    case 'codigo2fa':
      return <Codigo2faScreen />;
    case 'cambiarContrasena':
      return <CambiarContrasenaScreen />;
    case 'configurar2fa':
      return <Configurar2faScreen />;
    case 'elegirSede':
      return <ElegirSedeScreen sedes={estado.sedes} />;
    case 'sinSedes':
      return <SinSedesScreen />;
    case 'listo':
      return (
        <BrowserRouter>
          <Routes>
            <Route element={<AppShell usuario={estado.usuario} sede={estado.sede} sedes={estado.sedes} />}>
              <Route index element={<InicioPage />} />
              <Route
                path="agenda"
                element={
                  <ConPermiso permiso="agenda.leer">
                    <AgendaPage />
                  </ConPermiso>
                }
              />
              <Route path="pacientes">
                <Route
                  index
                  element={
                    <ConPermiso permiso="paciente.leer">
                      <PacientesPage />
                    </ConPermiso>
                  }
                />
                <Route
                  path="nuevo"
                  element={
                    <ConPermiso permiso="paciente.crear">
                      <PacienteFormPage modo="nuevo" />
                    </ConPermiso>
                  }
                />
                <Route
                  path="editar"
                  element={
                    <ConPermiso permiso="paciente.editar">
                      <PacienteFormPage modo="editar" />
                    </ConPermiso>
                  }
                />
              </Route>
              <Route path="admisiones">
                <Route
                  index
                  element={
                    <ConPermiso permiso="admision.gestionar">
                      <AdmisionesPage />
                    </ConPermiso>
                  }
                />
                <Route
                  path=":id"
                  element={
                    <ConPermiso permiso="admision.gestionar">
                      <AdmisionPage />
                    </ConPermiso>
                  }
                />
              </Route>
              <Route path="caja">
                <Route
                  index
                  element={
                    <ConPermiso permiso="caja.recaudar">
                      <CajaPage />
                    </ConPermiso>
                  }
                />
                <Route
                  path="recibos/:id"
                  element={
                    <ConPermiso permiso="caja.recaudar">
                      <ReciboPage />
                    </ConPermiso>
                  }
                />
              </Route>
              <Route
                path="bandeja"
                element={
                  <ConPermiso permiso="hc.escribir">
                    <BandejaPage />
                  </ConPermiso>
                }
              />
              <Route
                path="citas"
                element={
                  <ConPermiso permiso="cita.gestionar">
                    <CitasPage />
                  </ConPermiso>
                }
              />
              <Route path="agenda-medica">
                <Route index element={<Navigate to="horario-laboral" replace />} />
                <Route
                  path="horario-laboral"
                  element={
                    <ConPermiso permiso="agenda.configurar">
                      <HorarioLaboralPage />
                    </ConPermiso>
                  }
                />
                <Route
                  path="generar"
                  element={
                    <ConPermiso permiso="agenda.configurar">
                      <GenerarAgendaPage />
                    </ConPermiso>
                  }
                />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      );
  }
}

/** A page the user may not open in the active sede sends them home (the API refuses it anyway). */
function ConPermiso({ permiso, children }: { permiso: string; children: ReactNode }) {
  return usePermisos().has(permiso) ? children : <Navigate to="/" replace />;
}

function nuevoQueryClient() {
  return new QueryClient({
    // Every action that fails (save, collect, assign…) is told with an error notification.
    mutationCache: new MutationCache({
      onError: (error) => notificar.error(error instanceof ApiError || error.message ? error.message : 'No se pudo completar la acción.'),
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Client errors (4xx) do not get better by retrying.
        retry: (intentos, error) => !(error instanceof ApiError && error.status < 500) && intentos < 2,
      },
    },
  });
}

export default function App() {
  const [queryClient] = useState(nuevoQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Pantalla />
        <Notificaciones />
      </AuthProvider>
    </QueryClientProvider>
  );
}
