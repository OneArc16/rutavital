import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { Buscador } from '../components/Buscador';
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
  const [texto, setTexto] = useState(inicial ? etiquetaDe(inicial) : '');
  const q = useDeferredValue(texto.trim());
  const { data: opciones = [] } = useQuery({
    queryKey: ['catalogo', 'divipola', q],
    queryFn: () => api.get<Municipio[]>(`/catalogos/divipola?q=${encodeURIComponent(q)}`),
    enabled: q.length >= 2,
    staleTime: Infinity,
  });

  return (
    <Buscador
      label="Municipio"
      nombreLista="Municipios"
      required
      error={error}
      texto={texto}
      onTexto={(t) => {
        setTexto(t);
        onChange('');
      }}
      opciones={q.length >= 2 ? opciones : []}
      clave={(m) => m.codigo}
      contenido={(m) => (
        <>
          {m.nombre} <span className="text-texto-suave">· {m.departamentoNombre} · {m.codigo}</span>
        </>
      )}
      onElegir={(m) => {
        onChange(m.codigo);
        setTexto(etiquetaDe(m));
      }}
    />
  );
}
