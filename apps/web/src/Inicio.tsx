import { Building2, HeartPulse, LogOut } from 'lucide-react';
import { useAuth, type SedeAcceso, type Usuario } from './auth/auth';
import { AvisoInactividad } from './auth/AvisoInactividad';
import { Button } from './components/ui';

/** Landing page after sign-in; the application shell arrives with the next phases. */
export function Inicio({ usuario, sede }: { usuario: Usuario; sede: SedeAcceso }) {
  const { salir } = useAuth();
  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between gap-4 border-b border-borde bg-superficie px-4 py-3">
        <p className="flex items-center gap-2 font-semibold text-primario">
          <HeartPulse aria-hidden className="size-5" /> RutaVital
        </p>
        <div className="flex items-center gap-3">
          <div className="text-right text-sm">
            <p className="font-medium">
              {usuario.nombres} {usuario.apellidos}
            </p>
            <p className="flex items-center justify-end gap-1 text-texto-suave">
              <Building2 aria-hidden className="size-4" />
              {sede.nombre}
            </p>
          </div>
          <Button variant="fantasma" onClick={() => void salir()}>
            <LogOut aria-hidden className="size-4" />
            Salir
          </Button>
        </div>
      </header>
      <AvisoInactividad />
      <main className="p-4">
        <p className="text-texto-suave">Bienvenido(a).</p>
      </main>
    </div>
  );
}
