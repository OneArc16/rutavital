import { X } from 'lucide-react';
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const ENFOCABLES = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * Modal dialog: focus moves inside and returns on close, Tab stays inside, Escape or the
 * backdrop closes it. Rendered in <body> so Enter in its fields never submits a page form.
 */
export function Dialogo({
  titulo,
  descripcion,
  onCerrar,
  children,
  pie,
  ancho = 'max-w-lg',
  icono,
}: {
  titulo: string;
  descripcion?: string;
  onCerrar: () => void;
  children: ReactNode;
  pie?: ReactNode;
  ancho?: string;
  /** Decorative icon before the title. */
  icono?: ReactNode;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>(ENFOCABLES)?.focus();
    return () => previo?.focus();
  }, []);

  function teclado(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCerrar();
      return;
    }
    if (e.key !== 'Tab' || !panel.current) return;
    const todos = [...panel.current.querySelectorAll<HTMLElement>(ENFOCABLES)];
    const [primero, ultimo] = [todos[0], todos.at(-1)];
    if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault();
      ultimo?.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primero?.focus();
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div aria-hidden className="absolute inset-0 bg-texto/40 backdrop-blur-[2px]" onClick={onCerrar} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-titulo`}
        aria-describedby={descripcion ? `${id}-desc` : undefined}
        onKeyDown={teclado}
        className={`rv-appear relative flex max-h-[90vh] w-full ${ancho} flex-col overflow-hidden rounded-2xl border border-borde bg-superficie shadow-xl`}
      >
        <header className="flex items-start gap-3 border-b border-borde px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-titulo`} className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              {icono && (
                <span aria-hidden className="text-primario">
                  {icono}
                </span>
              )}
              {titulo}
            </h2>
            {descripcion && (
              <p id={`${id}-desc`} className="mt-1 text-sm text-texto-suave">
                {descripcion}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onCerrar}
            className="grid size-9 shrink-0 place-items-center rounded-xl text-texto-suave hover:bg-primario-tenue hover:text-primario focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
          >
            <X aria-hidden className="size-4" />
          </button>
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {pie && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-borde px-5 py-3">{pie}</footer>}
      </div>
    </div>,
    document.body,
  );
}
