import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { fechaHora } from '../lib/formato';

const TIPOS = { autorizacion: 'Autorización', orden: 'Orden médica', carne: 'Carné', otro: 'Otro' } as const;
type TipoSoporte = keyof typeof TIPOS;

/** Same limits the API enforces (it also checks the real type from the file's first bytes). */
const MAX_BYTES = 10 * 1024 * 1024;
const FORMATOS = ['application/pdf', 'image/jpeg', 'image/png'];

interface Soporte {
  id: string;
  tipo: TipoSoporte;
  nombreOriginal: string;
  contentType: string;
  tamanoBytes: number;
  subidoEn: string;
}

const tamano = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Plan: authorization, order or card attached to the admission, visible later to the professional. */
export function Soportes({ admisionId, puedeSubir }: { admisionId: string; puedeSubir: boolean }) {
  const id = useId();
  const clave = ['admision', session.sede(), admisionId, 'soportes'];
  const queryClient = useQueryClient();
  const lista = useQuery({ queryKey: clave, queryFn: () => api.get<Soporte[]>(`/admisiones/${admisionId}/soportes`) });

  const [tipo, setTipo] = useState<TipoSoporte>('autorizacion');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorArchivo, setErrorArchivo] = useState<string>();
  const entrada = useRef<HTMLInputElement>(null);

  const subir = useMutation({
    mutationFn: (f: File) => {
      const datos = new FormData();
      datos.append('tipo', tipo);
      datos.append('archivo', f);
      return api.post<Soporte>(`/admisiones/${admisionId}/soportes`, datos);
    },
    onSuccess: () => {
      setArchivo(null);
      if (entrada.current) entrada.current.value = '';
      void queryClient.invalidateQueries({ queryKey: clave });
    },
  });

  const descargar = useMutation({
    mutationFn: async (s: Soporte) => {
      const blob = await api.blob(`/admisiones/${admisionId}/soportes/${s.id}/archivo`);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = s.nombreOriginal;
      enlace.click();
      URL.revokeObjectURL(url);
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!archivo) return setErrorArchivo('Adjunte el archivo.');
    if (!FORMATOS.includes(archivo.type)) return setErrorArchivo('El archivo debe ser PDF, JPG o PNG.');
    if (archivo.size > MAX_BYTES) return setErrorArchivo('El archivo supera 10 MB.');
    setErrorArchivo(undefined);
    subir.mutate(archivo);
  }

  return (
    <section aria-labelledby={id} className="rounded-control border border-borde bg-superficie">
      <h2 id={id} className="border-b border-borde px-4 py-3 font-semibold">
        Soportes
      </h2>
      <div className="flex flex-col gap-4 px-4 py-3">
        {lista.error && <Alert tono="error">{lista.error.message}</Alert>}
        {lista.data?.length === 0 && <p className="text-sm text-texto-suave">Sin soportes adjuntos.</p>}
        {lista.data && lista.data.length > 0 && (
          <ul className="divide-y divide-borde text-sm">
            {lista.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <FileText aria-hidden className="size-4 text-texto-suave" />
                <span className="font-medium">{s.nombreOriginal}</span>
                <span className="text-texto-suave">
                  {TIPOS[s.tipo]} · {tamano(s.tamanoBytes)} · {fechaHora(s.subidoEn)}
                </span>
                <Button
                  variant="fantasma"
                  className="ml-auto"
                  aria-label={`Descargar ${s.nombreOriginal}`}
                  onClick={() => descargar.mutate(s)}
                  cargando={descargar.isPending && descargar.variables?.id === s.id}
                >
                  <Download aria-hidden className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {descargar.error && <Alert tono="error">{descargar.error.message}</Alert>}

        {puedeSubir && (
          <form onSubmit={enviar} noValidate className="flex flex-wrap items-end gap-3">
            <Select label="Tipo de soporte" value={tipo} onChange={(e) => setTipo(e.target.value as TipoSoporte)}>
              {Object.entries(TIPOS).map(([valor, etiqueta]) => (
                <option key={valor} value={valor}>
                  {etiqueta}
                </option>
              ))}
            </Select>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-archivo`} className="text-sm font-medium">
                Archivo
              </label>
              <input
                ref={entrada}
                id={`${id}-archivo`}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                aria-invalid={errorArchivo ? true : undefined}
                aria-describedby={`${id}-ayuda`}
                onChange={(e) => {
                  setArchivo(e.target.files?.[0] ?? null);
                  setErrorArchivo(undefined);
                }}
                className="text-sm"
              />
              <p id={`${id}-ayuda`} className={`text-sm ${errorArchivo ? 'text-peligro' : 'text-texto-suave'}`}>
                {errorArchivo ?? 'PDF, JPG o PNG de hasta 10 MB.'}
              </p>
            </div>
            <Button type="submit" variant="contorno" cargando={subir.isPending}>
              Subir soporte
            </Button>
          </form>
        )}
        {subir.error && <Alert tono="error">{subir.error.message}</Alert>}
      </div>
    </section>
  );
}
