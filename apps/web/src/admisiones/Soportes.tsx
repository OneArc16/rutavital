import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Upload } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { fechaHora } from '../lib/formato';
import { notificar } from '../lib/notificar';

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
    onSuccess: (s) => {
      notificar.exito('Soporte adjuntado', s.nombreOriginal);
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
    <section aria-labelledby={id} className="rounded-2xl border border-borde bg-superficie shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-4 py-4 sm:px-5">
        <div>
          <h2 id={id} className="text-lg font-semibold tracking-tight">
            Soportes
          </h2>
          <p className="mt-1 text-sm text-texto-suave">Autorización, orden o carné que respaldan la atención.</p>
        </div>
        {lista.data && lista.data.length > 0 && (
          <span className="rounded-full bg-primario-tenue px-3 py-1 text-sm font-medium text-primario">
            {lista.data.length} {lista.data.length === 1 ? 'archivo' : 'archivos'}
          </span>
        )}
      </header>

      {lista.error && (
        <div className="p-4">
          <Alert tono="error">{lista.error.message}</Alert>
        </div>
      )}
      {lista.data?.length === 0 && <p className="px-4 py-8 text-center text-sm text-texto-suave">Sin soportes adjuntos.</p>}
      {lista.data && lista.data.length > 0 && (
        <ul role="list" className="rv-appear divide-y divide-borde text-sm">
          {lista.data.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
                <FileText aria-hidden className="size-4" />
              </span>
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <p className="font-medium">{s.nombreOriginal}</p>
                <p className="text-texto-suave">
                  {TIPOS[s.tipo]} · {tamano(s.tamanoBytes)} · {fechaHora(s.subidoEn)}
                </p>
              </div>
              <Button
                variant="fantasma"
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
      {descargar.error && (
        <div className="px-4 pb-4 sm:px-5">
          <Alert tono="error">{descargar.error.message}</Alert>
        </div>
      )}

      {puedeSubir && (
        <form onSubmit={enviar} noValidate className="flex flex-wrap items-end gap-4 border-t border-borde bg-fondo px-4 py-4 sm:px-5">
          <Select label="Tipo de soporte" value={tipo} onChange={(e) => setTipo(e.target.value as TipoSoporte)}>
            {Object.entries(TIPOS).map(([valor, etiqueta]) => (
              <option key={valor} value={valor}>
                {etiqueta}
              </option>
            ))}
          </Select>
          <div className="flex min-w-56 flex-1 flex-col gap-1.5">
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
              className={`min-h-10 rounded-control border border-dashed bg-superficie px-3 py-2 text-sm file:mr-3 file:rounded-control file:border-0 file:bg-primario-tenue file:px-3 file:py-1 file:text-sm file:font-medium file:text-primario ${
                errorArchivo ? 'border-peligro' : 'border-borde'
              }`}
            />
            <p id={`${id}-ayuda`} className={`text-sm ${errorArchivo ? 'text-peligro' : 'text-texto-suave'}`}>
              {errorArchivo ?? 'PDF, JPG o PNG de hasta 10 MB.'}
            </p>
          </div>
          <Button type="submit" variant="contorno" cargando={subir.isPending}>
            <Upload aria-hidden className="size-4" /> Subir soporte
          </Button>
        </form>
      )}
      {subir.error && (
        <div className="px-4 pb-4 sm:px-5">
          <Alert tono="error">{subir.error.message}</Alert>
        </div>
      )}
    </section>
  );
}
