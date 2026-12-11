import { Building2, HeartPulse, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useAuth, type SedeAcceso, type Usuario } from '../auth/auth';
import { AvisoInactividad } from '../auth/AvisoInactividad';
import { useModulos, type Modulo } from './modulos';

const FIJADO_KEY = 'rv.menu.fijado';
/** Small delay so the menu does not open when the cursor only crosses it. */
const DEMORA_APERTURA_MS = 120;

function leerFijado(): boolean {
  try {
    return localStorage.getItem(FIJADO_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Plan: collapsible sidebar. It rests as an icon rail and opens while the cursor
 * is over it or the keyboard moves through it; it can be pinned open. The page
 * content moves with it instead of being covered.
 */
export function AppShell({ usuario, sede, sedes }: { usuario: Usuario; sede: SedeAcceso; sedes: SedeAcceso[] }) {
  const { salir, elegirSede } = useAuth();
  const modulos = useModulos();
  const [fijado, setFijado] = useState(leerFijado);
  const [encima, setEncima] = useState(false);
  const [conFoco, setConFoco] = useState(false);
  const temporizador = useRef<number>(undefined);
  // Focus that comes from a click must not hold the menu open; only keyboard focus does.
  const usaPuntero = useRef(false);
  const abierto = fijado || encima || conFoco;
  const iniciales = `${usuario.nombres.trim().charAt(0)}${usuario.apellidos.trim().charAt(0)}`.toUpperCase() || 'RV';

  useEffect(() => () => window.clearTimeout(temporizador.current), []);

  const entrar = () => {
    window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => setEncima(true), DEMORA_APERTURA_MS);
  };
  const salirDelMenu = () => {
    window.clearTimeout(temporizador.current);
    setEncima(false);
    setConFoco(false);
  };

  const alternarFijado = () => {
    setFijado((f) => {
      try {
        localStorage.setItem(FIJADO_KEY, f ? '0' : '1');
      } catch {
        // Private mode: the preference just isn't remembered.
      }
      return !f;
    });
  };

  /** Fades labels in only when there is room for them. */
  const etiqueta = `whitespace-nowrap transition-opacity duration-200 ${abierto ? 'opacity-100 delay-100' : 'pointer-events-none opacity-0'}`;
  const location = useLocation();

  /** A module link: icon, fading label and the active marker. */
  const enlace = ({ ruta, etiqueta: nombre, icono: Icono }: Modulo) => (
    <NavLink
      to={ruta}
      end={ruta === '/'}
      title={abierto ? undefined : nombre}
      aria-label={nombre}
      className={({ isActive }) =>
        `group relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${
          isActive ? 'bg-primario-tenue font-semibold text-primario' : 'text-texto-suave hover:bg-fondo hover:text-texto'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <span
            aria-hidden
            className={`absolute top-2 bottom-2 left-0 w-1 rounded-full bg-primario transition-opacity ${isActive ? 'opacity-100' : 'opacity-0'}`}
          />
          <Icono aria-hidden className="size-5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
          <span className={etiqueta}>{nombre}</span>
        </>
      )}
    </NavLink>
  );


  return (
    <div className="flex min-h-dvh bg-fondo">
      <aside
        aria-label="Menú principal"
        data-abierto={abierto}
        onMouseEnter={entrar}
        onMouseLeave={salirDelMenu}
        onPointerDown={() => {
          usaPuntero.current = true;
        }}
        onKeyDown={() => {
          usaPuntero.current = false;
        }}
        onFocus={() => {
          if (!usaPuntero.current) setConFoco(true);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setConFoco(false);
        }}
        className={`sticky top-0 z-20 flex h-dvh shrink-0 flex-col overflow-hidden border-r border-borde bg-superficie shadow-primario/5 transition-[width,box-shadow] duration-300 ease-out motion-reduce:transition-none print:hidden ${
          abierto ? 'w-64 shadow-xl' : 'w-[4.5rem]'
        }`}
      >
        <div className="flex h-16 shrink-0 items-center gap-3 px-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primario to-primario/70 text-primario-contraste shadow-sm">
            <HeartPulse aria-hidden className="size-5" />
          </span>
          <span className={`text-lg font-semibold tracking-tight text-primario ${etiqueta}`}>RutaVital</span>
        </div>

        <div className="shrink-0 px-3 pt-2">
          <div title={abierto ? undefined : sede.nombre} className="flex min-h-11 items-center gap-3 rounded-xl bg-fondo px-3">
            <Building2 aria-hidden className="size-5 shrink-0 text-primario" />
            {sedes.length > 1 ? (
              <select
                aria-label="Sede activa"
                value={sede.sedeId}
                onChange={(e) => elegirSede(sedes.find((s) => s.sedeId === e.target.value)!)}
                className={`min-h-9 min-w-0 flex-1 truncate bg-transparent text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-primario ${etiqueta}`}
              >
                {sedes.map((s) => (
                  <option key={s.sedeId} value={s.sedeId}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            ) : (
              <span className={`min-w-0 truncate text-sm font-medium ${etiqueta}`}>{sede.nombre}</span>
            )}
          </div>
        </div>

        <p className={`px-6 pt-4 pb-2 text-xs font-medium tracking-wide text-texto-suave uppercase ${etiqueta}`}>Menú</p>
        <nav aria-label="Módulos" className="flex flex-1 flex-col gap-1 overflow-y-auto px-3">
          {modulos.map((m) => {
            const abiertoModulo = Boolean(m.hijos?.length) && location.pathname.startsWith(m.ruta);
            return (
              <div key={m.ruta} className="flex flex-col gap-1">
                {enlace(m)}
                {abiertoModulo && (
                  <>
                    <p className={`px-3 pt-3 pb-1 text-xs font-medium tracking-wide text-texto-suave uppercase ${etiqueta}`}>{m.etiqueta}</p>
                    <ul aria-label={m.etiqueta} className="flex flex-col gap-1">
                      {m.hijos!.map((h) => (
                        <li key={h.ruta}>{enlace(h)}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            );
          })}
        </nav>

        <div className="flex shrink-0 flex-col gap-1 border-t border-borde p-3">
          <div title={abierto ? undefined : `${usuario.nombres} ${usuario.apellidos}`} className="flex min-h-11 items-center gap-3 px-1.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primario-tenue text-xs font-semibold text-primario" aria-hidden>
              {iniciales}
            </span>
            <span className={`min-w-0 truncate text-sm font-medium ${etiqueta}`}>
              {usuario.nombres} {usuario.apellidos}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void salir()}
            aria-label="Salir"
            title={abierto ? undefined : 'Salir'}
            className="flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-sm text-texto-suave transition-colors hover:bg-peligro/10 hover:text-peligro focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
          >
            <LogOut aria-hidden className="size-5 shrink-0" />
            <span className={etiqueta}>Salir</span>
          </button>
          <button
            type="button"
            onClick={alternarFijado}
            aria-label={fijado ? 'Soltar menú' : 'Fijar menú abierto'}
            aria-pressed={fijado}
            title={fijado ? 'Soltar menú' : 'Fijar menú abierto'}
            className="flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-sm text-texto-suave transition-colors hover:bg-fondo hover:text-texto focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
          >
            {fijado ? <PanelLeftClose aria-hidden className="size-5 shrink-0" /> : <PanelLeftOpen aria-hidden className="size-5 shrink-0" />}
            <span className={etiqueta}>{fijado ? 'Soltar menú' : 'Fijar abierto'}</span>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
      <AvisoInactividad />
    </div>
  );
}
