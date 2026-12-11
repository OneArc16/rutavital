import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Toaster } from 'sonner';

/** Icon on a soft circle of its type color (plan: status colors as text or icon over their tint). */
const icono = (Icono: typeof Info, clase: string, girar = false) => (
  <span className={`grid size-8 place-items-center rounded-full ${clase}`}>
    <Icono aria-hidden className={`size-4 ${girar ? 'motion-safe:animate-spin' : ''}`} />
  </span>
);

/**
 * Sonner with the RutaVital look: unstyled toasts dressed with the design tokens, so they
 * follow light and dark mode. Announced to screen readers by Sonner's live region.
 */
export function Notificaciones() {
  return (
    <Toaster
      position="top-right"
      closeButton
      visibleToasts={4}
      gap={10}
      offset={20}
      containerAriaLabel="Notificaciones"
      icons={{
        success: icono(CircleCheck, 'bg-exito/12 text-exito'),
        error: icono(CircleAlert, 'bg-peligro/12 text-peligro'),
        warning: icono(TriangleAlert, 'bg-advertencia/12 text-advertencia'),
        info: icono(Info, 'bg-primario-tenue text-primario'),
        loading: icono(LoaderCircle, 'bg-primario-tenue text-primario', true),
      }}
      toastOptions={{
        unstyled: true,
        closeButtonAriaLabel: 'Cerrar notificación',
        classNames: {
          toast:
            'group relative flex w-[min(22rem,calc(100vw-2.5rem))] items-start gap-3 overflow-hidden rounded-2xl border border-borde bg-superficie py-3.5 pr-10 pl-4 font-sans text-texto shadow-lg shadow-primario/10 before:absolute before:inset-y-0 before:left-0 before:w-1',
          icon: 'mt-0.5 shrink-0',
          content: 'flex min-w-0 flex-col gap-0.5',
          title: 'text-sm font-semibold leading-5 [overflow-wrap:anywhere]',
          description: 'text-sm leading-5 text-texto-suave [overflow-wrap:anywhere]',
          closeButton:
            'absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-full text-texto-suave transition-colors hover:bg-fondo hover:text-texto focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none [&>svg]:size-3.5',
          success: 'before:bg-exito',
          error: 'before:bg-peligro',
          warning: 'before:bg-advertencia',
          info: 'before:bg-primario',
          loading: 'before:bg-primario',
        },
      }}
    />
  );
}
