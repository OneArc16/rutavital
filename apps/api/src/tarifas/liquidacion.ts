import type { RangoIngreso, Regimen, TipoAfiliado, TipoAtencion } from '../generated/prisma/client.js';

export interface EntradaLiquidacion {
  tipoAtencion: TipoAtencion;
  regimen: Regimen;
  tipoAfiliado: TipoAfiliado | null;
  rango: RangoIngreso | null;
  exencion: { id: string; motivo: string; norma: string } | null;
  /** Cuota moderadora in force in pesos for the regime, affiliate type and range; null when not loaded. */
  valorTarifa: number | null;
}

export interface Liquidacion {
  concepto: 'cuota_moderadora' | null;
  /** 0 when exonerated; null when it cannot be computed (pending) or does not apply (private). */
  valor: number | null;
  exonerado: boolean;
  /** Settlement could not be computed; the attention is never blocked by it. */
  pendiente: boolean;
  motivo: string;
  exencionId: string | null;
}

const exonerado = (motivo: string, exencionId: string | null = null): Liquidacion => ({
  concepto: null,
  valor: 0,
  exonerado: true,
  pendiente: false,
  motivo,
  exencionId,
});

const pendiente = (motivo: string): Liquidacion => ({
  concepto: 'cuota_moderadora',
  valor: null,
  exonerado: false,
  pendiente: true,
  motivo,
  exencionId: null,
});

/**
 * Cuota moderadora at activation (plan table "Cuota moderadora en consulta
 * externa"). Copagos depend on the services provided and are settled when
 * billing. Pure: the caller loads exemption and tariff.
 */
export function liquidarCuota(e: EntradaLiquidacion): Liquidacion {
  if (e.tipoAtencion === 'ruta_pym') {
    return exonerado('Ruta de promoción y mantenimiento (Res. 3280): no se cobra cuota moderadora.');
  }
  if (e.tipoAtencion === 'materno_perinatal') {
    return exonerado('Ruta materno perinatal (Res. 3280): no se cobra cuota moderadora.');
  }
  if (e.exencion) {
    return exonerado(`Exención vigente: ${e.exencion.motivo} (${e.exencion.norma}).`, e.exencion.id);
  }
  switch (e.regimen) {
    case 'subsidiado':
      return exonerado('Régimen subsidiado: no se cobra cuota moderadora.');
    case 'especial':
    case 'excepcion':
      return exonerado('Régimen especial o de excepción: no se cobra cuota moderadora.');
    case 'no_asegurado':
      return {
        concepto: null,
        valor: null,
        exonerado: false,
        pendiente: false,
        motivo: 'Paciente particular: se cobra el servicio prestado.',
        exencionId: null,
      };
    case 'contributivo':
      break;
  }
  if (!e.tipoAfiliado || !e.rango) return pendiente('Falta el tipo de afiliado o el rango de ingreso del paciente.');
  if (e.valorTarifa === null) {
    return pendiente(`No hay tarifa de cuota moderadora vigente para contributivo · ${e.tipoAfiliado} · rango ${e.rango}.`);
  }
  return {
    concepto: 'cuota_moderadora',
    valor: e.valorTarifa,
    exonerado: false,
    pendiente: false,
    motivo: `Contributivo · ${e.tipoAfiliado} · rango ${e.rango}`,
    exencionId: null,
  };
}
