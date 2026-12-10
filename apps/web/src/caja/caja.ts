import type { TipoAtencion } from '@rutavital/shared';

export const MEDIOS_PAGO = { efectivo: 'Efectivo', transferencia_qr: 'Transferencia QR', datafono: 'Datáfono' } as const;
export type MedioPago = keyof typeof MEDIOS_PAGO;

export interface PacienteCorto {
  tipoDoc: string;
  numDoc: string;
  primerApellido: string;
  segundoApellido?: string | null;
  primerNombre: string;
  segundoNombre?: string | null;
}

export interface PorCobrar {
  admisionId: string;
  tipoAtencion: TipoAtencion | null;
  cobroConcepto: 'cuota_moderadora' | 'copago' | null;
  cobroValor: number | null;
  cobroPendiente: boolean;
  cobroMotivo: string | null;
  paciente: PacienteCorto;
}

export interface Recibo {
  id: string;
  recibo: string;
  admisionId: string;
  concepto: string;
  valor: number;
  medioPago: MedioPago;
  estado: 'vigente' | 'anulado';
  fecha: string;
  motivoAnulacion: string | null;
  paciente: PacienteCorto;
}

export interface Cierre {
  totalEfectivo: number;
  efectivoContado: number;
  diferencia: number;
  observaciones: string | null;
}

export interface Resumen {
  porMedio: Record<MedioPago, { cantidad: number; total: number }>;
  anulados: { cantidad: number; total: number };
  totalEfectivo: number;
  totalElectronico: number;
  total: number;
  cierre: Cierre | null;
}
