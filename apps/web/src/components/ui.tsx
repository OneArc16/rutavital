import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

type Variant = 'primario' | 'contorno' | 'fantasma';

const VARIANTS: Record<Variant, string> = {
  primario: 'bg-primario text-primario-contraste hover:brightness-110',
  contorno: 'border border-borde bg-superficie text-texto hover:bg-primario-tenue',
  fantasma: 'text-primario hover:bg-primario-tenue',
};

/** One filled primary button per screen; the rest outline or ghost (plan). Min height 40 px for tablets. */
export function Button({
  variant = 'primario',
  cargando = false,
  className = '',
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; cargando?: boolean }) {
  return (
    <button
      {...props}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-control px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
    >
      {cargando && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export const Field = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; ayuda?: string }
>(function Field({ label, error, ayuda, className = '', ...props }, ref) {
  const id = useId();
  const describedBy = [error && `${id}-error`, ayuda && `${id}-ayuda`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-texto">
        {label}
      </label>
      <input
        {...props}
        ref={ref}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`min-h-10 rounded-control border bg-superficie px-3 text-base text-texto placeholder:text-texto-suave ${
          error ? 'border-peligro' : 'border-borde'
        } ${className}`}
      />
      {ayuda && (
        <p id={`${id}-ayuda`} className="text-sm text-texto-suave">
          {ayuda}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-peligro">
          {error}
        </p>
      )}
    </div>
  );
});

/** Status color as text and icon over its tint, never as a large block (plan). */
export function Alert({ tono, children }: { tono: 'error' | 'exito'; children: ReactNode }) {
  const Icon = tono === 'error' ? CircleAlert : CircleCheck;
  return (
    <div
      role={tono === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-control px-3 py-2 text-sm ${
        tono === 'error' ? 'bg-peligro/10 text-peligro' : 'bg-exito/10 text-exito'
      }`}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
