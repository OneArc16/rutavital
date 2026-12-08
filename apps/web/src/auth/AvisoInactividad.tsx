import { Clock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui';
import { AVISO_INACTIVIDAD_MS, AVISOS, INACTIVIDAD_MS, useAuth } from './auth';

function mmss(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Warns 5 minutes before the server closes an idle session (S4) and lets the
 * user renew it; at 60 minutes it closes the local session too.
 */
export function AvisoInactividad() {
  const { ultimaActividad, renovarSesion, salir } = useAuth();
  const [ahora, setAhora] = useState(() => Date.now());
  const [renovando, setRenovando] = useState(false);
  const cerrando = useRef(false);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const inactivo = ahora - ultimaActividad;
  const restante = INACTIVIDAD_MS - inactivo;
  const visible = inactivo >= AVISO_INACTIVIDAD_MS && restante > 0;

  useEffect(() => {
    if (restante <= 0 && !cerrando.current) {
      cerrando.current = true;
      void salir(AVISOS.inactividad);
    }
  }, [restante, salir]);

  useEffect(() => {
    if (visible) boton.current?.focus();
  }, [visible]);

  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-texto/40 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="inactividad-titulo"
        aria-describedby="inactividad-texto"
        className="w-full max-w-sm rounded-control border border-borde bg-superficie p-6 shadow-lg"
      >
        <h2 id="inactividad-titulo" className="mb-2 flex items-center gap-2 text-lg font-semibold">
          <Clock aria-hidden className="size-5 text-advertencia" />
          ¿Sigue ahí?
        </h2>
        <p id="inactividad-texto" className="mb-5 text-sm text-texto">
          Por seguridad, su sesión se cerrará por inactividad en{' '}
          <strong className="tabular-nums text-advertencia" aria-live="polite">
            {mmss(restante)}
          </strong>
          .
        </p>
        <Button
          ref={boton}
          className="w-full"
          cargando={renovando}
          onClick={async () => {
            setRenovando(true);
            try {
              await renovarSesion();
            } finally {
              setRenovando(false);
            }
          }}
        >
          Seguir conectado
        </Button>
      </div>
    </div>
  );
}
