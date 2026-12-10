import { Building2, HeartPulse, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useAuth, type SedeAcceso, type Usuario } from '../auth/auth';
import { AvisoInactividad } from '../auth/AvisoInactividad';
import { Button } from '../components/ui';
import { useModulos } from './modulos';

const COLAPSADO_KEY = 'rv.menu.colapsado';

function leerColapsado(): boolean {
  try {
    return localStorage.getItem(COLAPSADO_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Plan: collapsible sidebar (open: icon + name; collapsed: icons only), one
 * primary action per screen, calm surfaces.
 */
export function AppShell({ usuario, sede, sedes }: { usuario: Usuario; sede: SedeAcceso; sedes: SedeAcceso[] }) {
  const { salir, elegirSede } = useAuth();
  const modulos = useModulos();
  const [colapsado, setColapsado] = useState(leerColapsado);

  const alternar = () => {
    setColapsado((c) => {
      try {
        localStorage.setItem(COLAPSADO_KEY, c ? '0' : '1');
      } catch {
        // Private mode: the preference just isn't remembered.
      }
      return !c;
    });
  };

  return (
    <div className="flex min-h-dvh">
      <aside className={`flex shrink-0 flex-col border-r border-borde bg-superficie print:hidden ${colapsado ? 'w-16' : 'w-56'}`}>
        <div className="flex h-14 items-center gap-2 px-4 font-semibold text-primario">
          <HeartPulse aria-hidden className="size-5 shrink-0" />
          {!colapsado && 'RutaVital'}
        </div>
        <nav aria-label="Módulos" className="flex flex-1 flex-col gap-1 px-2">
          {modulos.map(({ ruta, etiqueta, icono: Icono }) => (
            <NavLink
              key={ruta}
              to={ruta}
              end={ruta === '/'}
              title={colapsado ? etiqueta : undefined}
              aria-label={colapsado ? etiqueta : undefined}
              className={({ isActive }) =>
                `flex min-h-10 items-center gap-3 rounded-control px-3 text-sm ${
                  isActive ? 'bg-primario-tenue font-medium text-primario' : 'text-texto hover:bg-fondo'
                }`
              }
            >
              <Icono aria-hidden className="size-5 shrink-0" />
              {!colapsado && etiqueta}
            </NavLink>
          ))}
        </nav>
        <button
          type="button"
          onClick={alternar}
          aria-label={colapsado ? 'Expandir menú' : 'Contraer menú'}
          title={colapsado ? 'Expandir menú' : 'Contraer menú'}
          className="m-2 flex min-h-10 items-center justify-center rounded-control text-texto-suave hover:bg-fondo"
        >
          {colapsado ? <PanelLeftOpen aria-hidden className="size-5" /> : <PanelLeftClose aria-hidden className="size-5" />}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-end gap-4 border-b border-borde bg-superficie px-4 print:hidden">
          <div className="flex items-center gap-2 text-sm">
            <Building2 aria-hidden className="size-4 text-texto-suave" />
            {sedes.length > 1 ? (
              <select
                aria-label="Sede activa"
                value={sede.sedeId}
                onChange={(e) => elegirSede(sedes.find((s) => s.sedeId === e.target.value)!)}
                className="min-h-10 rounded-control border border-borde bg-superficie px-2"
              >
                {sedes.map((s) => (
                  <option key={s.sedeId} value={s.sedeId}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-texto-suave">{sede.nombre}</span>
            )}
          </div>
          <p className="text-sm font-medium">
            {usuario.nombres} {usuario.apellidos}
          </p>
          <Button variant="fantasma" onClick={() => void salir()}>
            <LogOut aria-hidden className="size-4" />
            Salir
          </Button>
        </header>
        <main className="min-w-0 flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </div>
      <AvisoInactividad />
    </div>
  );
}
