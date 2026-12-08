import { Building2, HeartPulse } from 'lucide-react';
import type { SedeAcceso, Usuario } from './auth/auth';

/** Landing page after sign-in; the application shell arrives with the next phases. */
export function Inicio({ usuario, sede }: { usuario: Usuario; sede: SedeAcceso }) {
  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between gap-4 border-b border-borde bg-superficie px-4 py-3">
        <p className="flex items-center gap-2 font-semibold text-primario">
          <HeartPulse aria-hidden className="size-5" /> RutaVital
        </p>
        <div className="text-right text-sm">
          <p className="font-medium">
            {usuario.nombres} {usuario.apellidos}
          </p>
          <p className="flex items-center justify-end gap-1 text-texto-suave">
            <Building2 aria-hidden className="size-4" />
            {sede.nombre}
          </p>
        </div>
      </header>
      <main className="p-4">
        <p className="text-texto-suave">Bienvenido(a).</p>
      </main>
    </div>
  );
}
