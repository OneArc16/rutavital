import { crearPacienteSchema, MENSAJES_PACIENTE } from './paciente.js';

/** A birth date that makes the patient `anios` old today (Bogotá). */
function nacidoHace(anios: number, diasExtra = 0): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Bogota' }));
  d.setFullYear(d.getFullYear() - anios);
  d.setDate(d.getDate() - diasExtra);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const adulto = {
  tipoDoc: 'CC',
  numDoc: '1020304050',
  nombres: ' Ana María ',
  apellidos: 'Pérez Gómez',
  fechaNacimiento: nacidoHace(30),
  sexoBiologico: 'M',
  regimen: 'contributivo',
  epsCodigo: 'EPS001',
  etnia: 'ninguna',
  discapacidad: 'ninguna',
  municipioDivipola: '05001',
  zona: 'U',
  autorizaTratamientoDatos: true,
};

const acompanante = { nombre: 'Luis Pérez', parentesco: 'padre', telefono: '3001234567' };

function issues(input: unknown) {
  const r = crearPacienteSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

describe('crearPacienteSchema (S7)', () => {
  it('accepts a complete adult and normalizes text', () => {
    const r = crearPacienteSchema.parse({ ...adulto, numDoc: ' 1020304050 ' });
    expect(r.nombres).toBe('Ana María');
    expect(r.numDoc).toBe('1020304050');
    expect(r.acompanantes).toEqual([]);
  });

  it('requires birth date, biological sex, municipality, EPS and regime, ethnicity and disability', () => {
    const paths = issues({ tipoDoc: 'CC', numDoc: '123', nombres: 'A', apellidos: 'B', autorizaTratamientoDatos: true }).map(
      (i) => i.path,
    );
    expect(paths).toEqual(
      expect.arrayContaining(['fechaNacimiento', 'sexoBiologico', 'municipioDivipola', 'regimen', 'etnia', 'discapacidad']),
    );
  });

  it('requires the EPS unless the patient is uninsured', () => {
    expect(issues({ ...adulto, epsCodigo: undefined })).toContainEqual({
      path: 'epsCodigo',
      message: MENSAJES_PACIENTE.epsObligatoria,
    });
    expect(issues({ ...adulto, regimen: 'no_asegurado', epsCodigo: undefined })).toEqual([]);
  });

  it('requires a companion for patients under 18', () => {
    expect(issues({ ...adulto, fechaNacimiento: nacidoHace(17, 364) })).toContainEqual({
      path: 'acompanantes',
      message: MENSAJES_PACIENTE.acompananteObligatorio,
    });
    expect(issues({ ...adulto, fechaNacimiento: nacidoHace(17), acompanantes: [acompanante] })).toEqual([]);
  });

  it('does not require a companion from the 18th birthday on', () => {
    expect(issues({ ...adulto, fechaNacimiento: nacidoHace(18) })).toEqual([]);
  });

  it('rejects a future or impossible birth date', () => {
    expect(issues({ ...adulto, fechaNacimiento: nacidoHace(-1) })).toContainEqual({
      path: 'fechaNacimiento',
      message: MENSAJES_PACIENTE.fechaFutura,
    });
    expect(issues({ ...adulto, fechaNacimiento: '2026-02-30' })).toContainEqual({
      path: 'fechaNacimiento',
      message: MENSAJES_PACIENTE.fechaInvalida,
    });
  });

  it('requires the data-processing authorization (Ley 1581)', () => {
    expect(issues({ ...adulto, autorizaTratamientoDatos: false })).toContainEqual({
      path: 'autorizaTratamientoDatos',
      message: MENSAJES_PACIENTE.autorizacionObligatoria,
    });
  });

  it('validates document and municipality formats', () => {
    const paths = issues({ ...adulto, numDoc: 'ab', municipioDivipola: '5001' }).map((i) => i.path);
    expect(paths).toEqual(expect.arrayContaining(['numDoc', 'municipioDivipola']));
  });
});
