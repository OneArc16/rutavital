import { useState } from 'react';
import { Buscador } from '../components/Buscador';
import type { OpcionCatalogo } from './paciente';

const etiquetaDe = (e: OpcionCatalogo) => `${e.nombre} · ${e.codigo}`;
/** "Asmét" finds "ASMET": compare without accents or case. */
const normal = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** The EPS of the patient's regime (a short list already loaded): type part of the name or code. */
export function ComboEps({
  opciones,
  inicial,
  onChange,
  required,
  error,
}: {
  opciones: OpcionCatalogo[];
  /** The EPS already chosen (when editing); the list may still be loading. */
  inicial?: OpcionCatalogo | null;
  onChange: (codigo: string) => void;
  required?: boolean;
  error?: string;
}) {
  const [texto, setTexto] = useState(inicial ? etiquetaDe(inicial) : '');
  const q = normal(texto.trim());
  const coincidencias = q ? opciones.filter((e) => normal(e.nombre).includes(q) || normal(e.codigo).includes(q)) : [];

  return (
    <Buscador
      label="EPS"
      nombreLista="EPS"
      required={required}
      error={error}
      texto={texto}
      onTexto={(t) => {
        setTexto(t);
        onChange('');
      }}
      opciones={coincidencias}
      clave={(e) => e.codigo}
      contenido={(e) => (
        <>
          {e.nombre} <span className="text-texto-suave">· {e.codigo}</span>
        </>
      )}
      onElegir={(e) => {
        onChange(e.codigo);
        setTexto(etiquetaDe(e));
      }}
    />
  );
}
