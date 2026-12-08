import { liquidarCuota, type EntradaLiquidacion } from './liquidacion.js';

const base: EntradaLiquidacion = {
  tipoAtencion: 'consulta_externa',
  regimen: 'contributivo',
  tipoAfiliado: 'beneficiario',
  rango: 'B',
  exencion: null,
  valorTarifa: 4600,
};

describe('liquidarCuota (plan: "Cuota moderadora en consulta externa")', () => {
  it('charges the contributory regime by income range, explaining why', () => {
    expect(liquidarCuota(base)).toEqual({
      concepto: 'cuota_moderadora',
      valor: 4600,
      exonerado: false,
      pendiente: false,
      motivo: 'Contributivo · beneficiario · rango B',
      exencionId: null,
    });
  });

  it.each([
    ['ruta_pym', 'Ruta de promoción y mantenimiento (Res. 3280): no se cobra cuota moderadora.'],
    ['materno_perinatal', 'Ruta materno perinatal (Res. 3280): no se cobra cuota moderadora.'],
  ] as const)('never charges the %s route', (tipoAtencion, motivo) => {
    expect(liquidarCuota({ ...base, tipoAtencion })).toMatchObject({ concepto: null, valor: 0, exonerado: true, motivo });
  });

  it('applies an exemption in force before the regime rules', () => {
    const r = liquidarCuota({ ...base, exencion: { id: 'e1', motivo: 'Emergencia sanitaria', norma: 'Decreto 123 de 2026' } });
    expect(r).toMatchObject({
      valor: 0,
      exonerado: true,
      exencionId: 'e1',
      motivo: 'Exención vigente: Emergencia sanitaria (Decreto 123 de 2026).',
    });
  });

  it('does not charge the subsidized regime', () => {
    expect(liquidarCuota({ ...base, regimen: 'subsidiado' })).toMatchObject({
      valor: 0,
      exonerado: true,
      motivo: 'Régimen subsidiado: no se cobra cuota moderadora.',
    });
  });

  it.each(['especial', 'excepcion'] as const)('does not charge the %s regime', (regimen) => {
    expect(liquidarCuota({ ...base, regimen })).toMatchObject({
      valor: 0,
      exonerado: true,
      motivo: 'Régimen especial o de excepción: no se cobra cuota moderadora.',
    });
  });

  it('treats an uninsured patient as private: the service is charged later, not a cuota', () => {
    expect(liquidarCuota({ ...base, regimen: 'no_asegurado' })).toEqual({
      concepto: null,
      valor: null,
      exonerado: false,
      pendiente: false,
      motivo: 'Paciente particular: se cobra el servicio prestado.',
      exencionId: null,
    });
  });

  it('leaves the settlement pending, without blocking, when the patient data is missing', () => {
    expect(liquidarCuota({ ...base, rango: null })).toMatchObject({
      valor: null,
      pendiente: true,
      motivo: 'Falta el tipo de afiliado o el rango de ingreso del paciente.',
    });
  });

  it('leaves the settlement pending when no tariff is in force', () => {
    expect(liquidarCuota({ ...base, valorTarifa: null })).toMatchObject({
      valor: null,
      pendiente: true,
      motivo: 'No hay tarifa de cuota moderadora vigente para contributivo · beneficiario · rango B.',
    });
  });
});
