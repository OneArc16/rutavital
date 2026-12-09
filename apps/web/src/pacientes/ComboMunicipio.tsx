import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useId, useState, type KeyboardEvent } from 'react';
import { api } from '../lib/api';
import type { Municipio } from './paciente';

const etiquetaDe = (m: Municipio) => `${m.nombre} (${m.departamentoNombre})`;

/** DIVIPOLA has about 1,100 municipalities: search by name or code instead of a long select. */
export function ComboMunicipio({
  inicial,
  onChange,
  error,
}: {
  inicial?: Municipio;
  onChange: (codigo: string) => void;
  error?: string;
}) {
  const id = useId();
  const [texto, setTexto] = useState(inicial ? etiquetaDe(inicial) : '');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const q = useDeferredValue(texto.trim());
  const { data: opciones = [] } = useQuery({
    queryKey: ['catalogo', 'divipola', q],
    queryFn: () => api.get<Municipio[]>(`/catalogos/divipola?q=${encodeURIComponent(q)}`),
    enabled: abierto && q.length >= 2,
    staleTime: Infinity,
  });
  const visible = abierto && opciones.length > 0;

  function elegir(m: Municipio) {
    onChange(m.codigo);
    setTexto(etiquetaDe(m));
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
        Municipio
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={visible}
        aria-controls={`${id}-lista`}
        aria-autocomplete="list"
        aria-activedescendant={visible ? `${id}-op-${activo}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : `${id}-ayuda`}
        autoComplete="off"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setAbierto(true);
          setActivo(0);
          onChange('');
        }}
        onKeyDown={teclado}
        onBlur={() => setAbierto(false)}
        className={`min-h-10 rounded-control border bg-superficie px-3 text-base text-texto ${error ? 'border-peligro' : 'border-borde'}`}
      />
      {visible && (
        <ul
          id={`${id}-lista`}
          role="listbox"
          aria-label="Municipios"
          className="absolute top-full z-10 mt-1 max-h-64 w-full overflow-auto rounded-control border border-borde bg-superficie shadow-sm"
        >
          {opciones.map((m, i) => (
            <li
              key={m.codigo}
              id={`${id}-op-${i}`}
              role="option"
              aria-selected={i === activo}
              // Keep focus in the input so blur does not close the list before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => elegir(m)}
              className={`cursor-pointer px-3 py-2 text-sm ${i === activo ? 'bg-primario-tenue' : ''}`}
            >
              {m.nombre} <span className="text-texto-suave">· {m.departamentoNombre} · {m.codigo}</span>
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-peligro">
          {error}
        </p>
      ) : (
        <p id={`${id}-ayuda`} className="text-sm text-texto-suave">
          Escriba al menos dos letras del nombre o el código DIVIPOLA.
        </p>
      )}
    </div>
  );
}
