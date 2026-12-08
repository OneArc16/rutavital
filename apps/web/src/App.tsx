import { LoaderCircle } from 'lucide-react';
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
import { Inicio } from './Inicio';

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
      return <Inicio usuario={estado.usuario} sede={estado.sede} />;
  }
}

export default function App() {
  return (
    <AuthProvider>
      <Pantalla />
    </AuthProvider>
  );
}
