import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { nombreCompleto, type CursoVida, type EstadoAdmision, type TipoAtencion } from '@rutavital/shared';
import { useNavigate } from 'react-router';
import { api, session } from '../lib/api';
import { notificar } from '../lib/notificar';

export interface Admision {
  id: string;
  estado: EstadoAdmision;
  pacienteId: string;
  tipoAtencion: TipoAtencion | null;
  cursoVida: CursoVida | null;
  fechaAtencion: string | null;
  profesional: { id: string; profesion: string; nombre: string } | null;
  contratoId: string | null;
  cucon: string | null;
  modalidadContrato: 'capita' | 'evento' | 'pgp' | null;
  numeroAutorizacion: string | null;
  cobroConcepto: 'cuota_moderadora' | 'copago' | null;
  cobroValor: number | null;
  cobroExonerado: boolean;
  cobroPendiente: boolean;
  cobroMotivo: string | null;
  motivoAnulacion: string | null;
  /** Citas S5: the appointment this admission came from. */
  cita?: { id: string; profesionalId: string; fecha: string; tipoAtencion: TipoAtencion | null } | null;
  paciente: { id: string; tipoDoc: string; numDoc: string; primerApellido: string; segundoApellido?: string | null; primerNombre: string; segundoNombre?: string | null; fechaNacimiento: string };
}

export interface Profesional {
  id: string;
  profesion: string;
  especialidad: string | null;
  nombre: string;
}

export interface ContratoCandidato {
  id: string;
  numero: string;
  modalidad: 'capita' | 'evento' | 'pgp';
}

export type EstadoCapita = { enCapita: true; etiqueta: string } | { enCapita: false; motivo: string };

export const MODALIDAD_ETIQUETA: Record<ContratoCandidato['modalidad'], string> = { capita: 'Cápita', evento: 'Evento', pgp: 'PGP' };

/** Admissions are per sede (RLS): the key carries the active sede. */
export const claveAdmision = (id: string) => ['admision', session.sede(), id] as const;

export function useAdmision(id: string) {
  return useQuery({ queryKey: claveAdmision(id), queryFn: () => api.get<Admision>(`/admisiones/${id}`) });
}

/** Registers the patient's arrival and opens the new admission. */
export function useRegistrarAdmision() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (pacienteId: string) => api.post<Admision>('/admisiones', { pacienteId }),
    onSuccess: (a) => {
      queryClient.setQueryData(claveAdmision(a.id), a);
      notificar.exito('Admisión registrada', nombreCompleto(a.paciente));
      navigate(`/admisiones/${a.id}`);
    },
  });
}

const CONFIRMACION = { activar: 'Admisión activada', anular: 'Admisión anulada', 'no-asistio': 'Inasistencia registrada' } as const;

/** Activation, cancellation and no-show all answer the updated admission. */
export function useAccionAdmision(id: string, accion: 'activar' | 'anular' | 'no-asistio') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body?: object) => api.post<Admision>(`/admisiones/${id}/${accion}`, body),
    onSuccess: (a) => {
      queryClient.setQueryData(claveAdmision(id), a);
      void queryClient.invalidateQueries({ queryKey: ['agenda'] });
      notificar.exito(CONFIRMACION[accion], nombreCompleto(a.paciente));
    },
  });
}
