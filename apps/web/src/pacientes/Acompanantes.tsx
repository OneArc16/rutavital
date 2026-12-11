import { useMutation, useQueryClient } from '@tanstack/react-query';
import { acompananteSchema } from '@rutavital/shared';
import { UserPlus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Alert, Button, Field } from '../components/ui';
import { api } from '../lib/api';
import { clavePaciente, type Paciente } from './paciente';
import { notificar } from '../lib/notificar';

type Campo = 'nombre' | 'parentesco' | 'telefono' | 'documento';
const VACIO: Record<Campo, string> = { nombre: '', parentesco: '', telefono: '', documento: '' };
const MENSAJES: Record<Campo, string> = {
  nombre: 'Obligatorio (hasta 150 caracteres).',
  parentesco: 'Obligatorio (hasta 50 caracteres).',
  telefono: 'Teléfono no válido (7 a 15 dígitos).',
  documento: 'Hasta 30 caracteres.',
};

/** Companions are added or deactivated, never deleted; a minor always keeps one (the API enforces it too). */
export function Acompanantes({ paciente: p, puedeEditar }: { paciente: Paciente; puedeEditar: boolean }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [agregando, setAgregando] = useState(false);
  const [v, setV] = useState(VACIO);
  const [errores, setErrores] = useState<Partial<Record<Campo, string>>>({});
  const [confirmando, setConfirmando] = useState<string>();
  const unicoDeMenor = p.esMenor && p.acompanantes.length === 1;

  const guardarFicha = (actualizado: Paciente) => queryClient.setQueryData(clavePaciente(actualizado.tipoDoc, actualizado.numDoc), actualizado);
  const agregar = useMutation({
    mutationFn: (datos: object) => api.post<Paciente>(`/pacientes/${p.id}/acompanantes`, datos),
    onSuccess: (actualizado) => {
      guardarFicha(actualizado);
      notificar.exito('Acompañante agregado', v.nombre.trim());
      setV(VACIO);
      setAgregando(false);
    },
  });
  const desactivar = useMutation({
    mutationFn: (acompananteId: string) => api.patch<Paciente>(`/pacientes/${p.id}/acompanantes/${acompananteId}/desactivar`),
    onSuccess: (actualizado) => {
      guardarFicha(actualizado);
      notificar.exito('Acompañante desactivado');
      setConfirmando(undefined);
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    const r = acompananteSchema.safeParse({ ...v, documento: v.documento.trim() || undefined });
    if (!r.success) {
      setErrores(Object.fromEntries(r.error.issues.map((i) => [i.path[0], MENSAJES[i.path[0] as Campo]])));
      return;
    }
    setErrores({});
    agregar.mutate(r.data);
  }

  if (!puedeEditar && p.acompanantes.length === 0) return null;

  return (
    <section aria-labelledby={id} className="px-4 py-4 text-sm sm:px-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h3 id={id} className="font-semibold">
            Acompañantes
          </h3>
          {p.acompanantes.length > 0 && (
            <span className="rounded-full bg-primario-tenue px-2 py-0.5 text-xs font-medium text-primario">{p.acompanantes.length}</span>
          )}
        </div>
        {puedeEditar && !agregando && (
          <Button variant="contorno" onClick={() => setAgregando(true)}>
            <UserPlus aria-hidden className="size-4" /> Agregar acompañante
          </Button>
        )}
      </div>

      {p.acompanantes.length === 0 && (
        <p className="rounded-xl border border-dashed border-borde px-4 py-5 text-center text-texto-suave">Sin acompañantes registrados.</p>
      )}
      <ul role="list" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
        {p.acompanantes.map((a) => (
          <li key={a.id ?? a.nombre} className="flex flex-col gap-3 rounded-xl border border-borde bg-fondo p-4">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                {a.nombre}
                <span className="rounded-full bg-superficie px-2 py-0.5 text-xs font-medium text-texto-suave">{a.parentesco}</span>
              </p>
              <p className="mt-1 text-texto-suave">
                {a.telefono}
                {a.documento && ` · ${a.documento}`}
              </p>
            </div>
            {puedeEditar && a.id && !unicoDeMenor && confirmando !== a.id && (
              <Button variant="fantasma" className="self-start" aria-label={`Desactivar a ${a.nombre}`} onClick={() => setConfirmando(a.id)}>
                Desactivar
              </Button>
            )}
            {confirmando === a.id && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-texto-suave">¿Desactivar?</span>
                <Button onClick={() => desactivar.mutate(a.id!)} cargando={desactivar.isPending}>
                  Confirmar
                </Button>
                <Button variant="fantasma" onClick={() => setConfirmando(undefined)}>
                  Cancelar
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {puedeEditar && unicoDeMenor && (
        <p className="mt-3 rounded-control border-l-2 border-advertencia bg-fondo px-3 py-2 text-texto-suave">
          Un menor de edad debe conservar al menos un acompañante.
        </p>
      )}

      {agregando && (
        <form onSubmit={enviar} noValidate className="mt-4 grid gap-3 rounded-xl border border-borde bg-fondo p-4 sm:grid-cols-2">
          <Field label="Nombre" autoComplete="off" value={v.nombre} onChange={(e) => setV({ ...v, nombre: e.target.value })} error={errores.nombre} />
          <Field label="Parentesco" autoComplete="off" value={v.parentesco} onChange={(e) => setV({ ...v, parentesco: e.target.value })} error={errores.parentesco} />
          <Field label="Teléfono" type="tel" autoComplete="off" value={v.telefono} onChange={(e) => setV({ ...v, telefono: e.target.value })} error={errores.telefono} />
          <Field label="Documento" autoComplete="off" value={v.documento} onChange={(e) => setV({ ...v, documento: e.target.value })} error={errores.documento} />
          <div className="flex gap-3 sm:col-span-2">
            <Button type="submit" cargando={agregar.isPending}>
              Guardar acompañante
            </Button>
            <Button type="button" variant="fantasma" onClick={() => setAgregando(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {(agregar.error ?? desactivar.error) && (
        <div className="mt-3">
          <Alert tono="error">{(agregar.error ?? desactivar.error)!.message}</Alert>
        </div>
      )}
    </section>
  );
}
