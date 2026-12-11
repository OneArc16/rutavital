import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';

/**
 * Type-to-search field (ARIA combobox with a listbox): arrows move, Enter picks, Escape closes.
 * The caller owns the text and decides which options match it.
 */
export function Buscador<T>({
  label,
  nombreLista,
  texto,
  onTexto,
  opciones,
  clave,
  contenido,
  onElegir,
  required,
  error,
  placeholder,
  icono,
}: {
  label: string;
  nombreLista: string;
  texto: string;
  /** Typing invalidates the previous choice; the caller clears it here. */
  onTexto: (texto: string) => void;
  opciones: T[];
  clave: (o: T) => string;
  contenido: (o: T) => ReactNode;
  onElegir: (o: T) => void;
  required?: boolean;
  error?: string;
  placeholder?: string;
  /** Decorative icon inside the field, on the left. */
  icono?: ReactNode;
}) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const visible = abierto && opciones.length > 0;

  function elegir(o: T) {
    onElegir(o);
    setAbierto(false);
  }

  function teclado(e: KeyboardEvent<HTMLInputElement>) {
    if (!visible) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const paso = e.key === 'ArrowDown' ? 1 : -1;
      setActivo((a) => (a + paso + opciones.length) % opciones.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      elegir(opciones[Math.min(activo, opciones.length - 1)]);
    } else if (e.key === 'Escape') {
      setAbierto(false);
    }
  }

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-texto">
        {label}
      </label>
      <div className="relative">
      {icono && <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-texto-suave">{icono}</span>}
      <input
        id={id}
        placeholder={placeholder}
        role="combobox"
        required={required}
        aria-expanded={visible}
        aria-controls={`${id}-lista`}
        aria-autocomplete="list"
        aria-activedescendant={visible ? `${id}-op-${activo}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        autoComplete="off"
        value={texto}
        onChange={(e) => {
          onTexto(e.target.value);
          setAbierto(true);
          setActivo(0);
        }}
        onKeyDown={teclado}
        onBlur={() => setAbierto(false)}
        className={`min-h-10 w-full rounded-control border bg-superficie px-3 text-base text-texto placeholder:text-texto-suave ${icono ? 'pl-9' : ''} ${error ? 'border-peligro' : 'border-borde'}`}
      />
      </div>
      {visible && (
        <ul
          id={`${id}-lista`}
          role="listbox"
          aria-label={nombreLista}
          className="absolute top-full z-10 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-borde bg-superficie p-1 shadow-lg shadow-primario/8"
        >
          {opciones.map((o, i) => (
            <li
              key={clave(o)}
              id={`${id}-op-${i}`}
              role="option"
              aria-selected={i === activo}
              // Keep focus in the input so blur does not close the list before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => elegir(o)}
              className={`cursor-pointer rounded-control px-3 py-2 text-sm ${i === activo ? 'bg-primario-tenue text-primario' : ''}`}
            >
              {contenido(o)}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-peligro">
          {error}
        </p>
      )}
    </div>
  );
}
