import { Link } from 'react-router';
import { useAuth } from '../auth/auth';
import { useModulos } from './modulos';

/** Landing page: greeting and shortcuts to the modules available in the active sede (no data requests). */
export function InicioPage() {
  const { estado } = useAuth();
  const modulos = useModulos().filter((m) => m.ruta !== '/');
  if (estado.paso !== 'listo') return null;
  return (
    <section className="max-w-3xl">
      <h1 className="mb-1 text-xl font-semibold">Hola, {estado.usuario.nombres}</h1>
      <p className="mb-6 text-texto-suave">{estado.sede.nombre}</p>
      {modulos.length === 0 ? (
        <p className="text-texto-suave">Su rol no tiene módulos disponibles en esta sede todavía.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {modulos.map(({ ruta, etiqueta, icono: Icono }) => (
            <li key={ruta}>
              <Link
                to={ruta}
                className="flex min-h-14 items-center gap-3 rounded-control border border-borde bg-superficie px-4 hover:bg-primario-tenue"
              >
                <Icono aria-hidden className="size-5 text-primario" />
                {etiqueta}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
