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
  const iniciales = `${usuario.nombres.trim().charAt(0)}${usuario.apellidos.trim().charAt(0)}`.toUpperCase() || 'RV';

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
    <div className="flex min-h-dvh bg-fondo">
      <aside className={`flex shrink-0 flex-col border-r border-borde bg-superficie print:hidden transition-[width] duration-300 ${colapsado ? 'w-16 lg:w-16' : 'w-16 md:w-20 lg:w-60'}`}>
        <div className="flex h-16 items-center justify-center gap-2 px-3 font-semibold text-primario lg:justify-start lg:px-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primario-tenue">
            <HeartPulse aria-hidden className="size-5" />
          </span>
          {!colapsado && <span className="hidden tracking-tight lg:inline">RutaVital</span>}
        </div>
        <nav aria-label="Módulos" className="flex flex-1 flex-col gap-1.5 px-2 pt-4 lg:px-3">
          {modulos.map(({ ruta, etiqueta, icono: Icono }) => (
            <NavLink
              key={ruta}
              to={ruta}
              end={ruta === '/'}
              title={etiqueta}
              aria-label={etiqueta}
              className={({ isActive }) =>
                `flex min-h-11 items-center justify-center gap-3 rounded-xl px-2 text-sm transition-colors lg:justify-start lg:px-3 ${
                  isActive ? 'bg-primario-tenue font-semibold text-primario' : 'text-texto hover:bg-fondo'
                }`
              }
            >
              <Icono aria-hidden className="size-5 shrink-0" />
              {!colapsado && <span className="hidden lg:inline">{etiqueta}</span>}
            </NavLink>
          ))}
        </nav>
        <button
          type="button"
          onClick={alternar}
          aria-label={colapsado ? 'Expandir menú' : 'Contraer menú'}
          title={colapsado ? 'Expandir menú' : 'Contraer menú'}
          className="m-3 hidden min-h-10 items-center justify-center rounded-control text-texto-suave transition-colors hover:bg-fondo lg:flex"
        >
          {colapsado ? <PanelLeftOpen aria-hidden className="size-5" /> : <PanelLeftClose aria-hidden className="size-5" />}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-3 border-b border-borde bg-superficie/95 px-4 backdrop-blur-sm print:hidden sm:px-6">
          <div className="flex min-w-0 items-center gap-2 rounded-full bg-fondo px-3 py-2 text-sm">
            <Building2 aria-hidden className="size-4 shrink-0 text-primario" />
            {sedes.length > 1 ? (
              <select
                aria-label="Sede activa"
                value={sede.sedeId}
                onChange={(e) => elegirSede(sedes.find((s) => s.sedeId === e.target.value)!)}
                className="min-h-8 min-w-0 max-w-40 truncate bg-transparent font-medium outline-none focus-visible:ring-2 focus-visible:ring-primario sm:max-w-64"
              >
                {sedes.map((s) => (
                  <option key={s.sedeId} value={s.sedeId}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            ) : (
              <span className="truncate font-medium text-texto">{sede.nombre}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="flex size-9 items-center justify-center rounded-full bg-primario-tenue text-xs font-semibold text-primario" aria-hidden="true">
              {iniciales}
            </div>
            <p className="hidden max-w-40 truncate text-sm font-medium sm:block">
              {usuario.nombres} {usuario.apellidos}
            </p>
            <Button variant="fantasma" onClick={() => void salir()} aria-label="Salir">
              <LogOut aria-hidden className="size-4" />
              <span className="hidden sm:inline">Salir</span>
            </Button>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
      <AvisoInactividad />
    </div>
  );
}
