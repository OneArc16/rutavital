import ExcelJS from 'exceljs';
import { vi } from 'vitest';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { ProcesadorImportacion } from '../src/importaciones/procesador.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

const COLUMNAS = [
  'tipo_doc',
  'num_doc',
  'primer_apellido',
  'segundo_apellido',
  'primer_nombre',
  'segundo_nombre',
  'fecha_nacimiento',
  'sexo_biologico',
  'regimen',
  'tipo_afiliado',
  'rango_ingreso',
  'eps_codigo',
  'etnia',
  'discapacidad',
  'municipio',
  'zona',
  'telefono',
  'autoriza_datos',
  'acompanante_nombre',
  'acompanante_parentesco',
  'acompanante_telefono',
];

let seq = 0;
const doc = () => `IM${Date.now().toString().slice(-7)}${(seq += 1)}`;

function fila(extra: Record<string, string | Date> = {}): Record<string, string | Date> {
  const base: Record<string, string | Date> = {
    tipo_doc: 'CC',
    num_doc: doc(),
    primer_apellido: 'Ochoa',
    primer_nombre: 'Carmen',
    fecha_nacimiento: new Date(Date.UTC(1985, 4, 20)),
    sexo_biologico: 'M',
    regimen: 'contributivo',
    tipo_afiliado: 'cotizante',
    rango_ingreso: 'B',
    eps_codigo: TEST_EPS,
    etnia: 'ninguna',
    discapacidad: 'ninguna',
    municipio: TEST_MUNICIPIO,
    zona: 'U',
    telefono: '3001112233',
    autoriza_datos: 'SI',
  };
  return { ...base, ...extra };
}

async function xlsx(filas: Record<string, string | Date>[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Pacientes');
  ws.addRow(COLUMNAS);
  for (const f of filas) ws.addRow(COLUMNAS.map((c) => f[c] ?? ''));
  return Buffer.from(await wb.xlsx.writeBuffer()) as unknown as Buffer;
}

describe('bulk patient import: template and preview (Fase 2 T8)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    ({ headers } = await adminSession(ctx));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const previsualizar = (archivo: Buffer, nombre = 'pacientes.xlsx', h = headers) =>
    http().post('/importaciones/pacientes').set(h).attach('archivo', archivo, nombre);

  it('downloads the Excel template with the exact columns and an instructions sheet', async () => {
    const res = await http()
      .get('/importaciones/pacientes/plantilla')
      .set(headers)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as unknown as ArrayBuffer);
    const encabezados = (wb.getWorksheet('Pacientes')!.getRow(1).values as string[]).slice(1);
    expect(encabezados).toEqual(expect.arrayContaining(COLUMNAS));
    expect(wb.getWorksheet('Instrucciones')).toBeDefined();
  });

  it('previews an Excel file without saving any patient', async () => {
    const existente = fila();
    await http()
      .post('/importaciones/pacientes')
      .set(headers)
      .attach('archivo', await xlsx([existente]), 'previo.xlsx');
    // Register the "existing" patient directly.
    await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: existente.num_doc as string,
        primerApellido: 'Existe',
        primerNombre: 'Ya',
        fechaNacimiento: new Date('1985-05-20T00:00:00Z'),
        sexoBiologico: 'M',
        regimen: 'contributivo',
        epsCodigo: TEST_EPS,
        etnia: 'ninguna',
        discapacidad: 'ninguna',
        municipioDivipola: TEST_MUNICIPIO,
        zona: 'U',
        autorizacionDatosEn: new Date(),
      },
    });
    const antes = await ctx.prisma.paciente.count();

    const res = await previsualizar(await xlsx([fila(), fila(), existente]));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      estado: 'borrador',
      archivo: 'pacientes.xlsx',
      totalFilas: 3,
      validas: 3,
      nuevas: 2,
      existentes: 1,
      rechazadas: 0,
      errores: [],
    });
    expect(await ctx.prisma.paciente.count()).toBe(antes);
  });

  it('reports every invalid row with its line and column', async () => {
    const repetido = fila();
    const res = await previsualizar(
      await xlsx([
        fila({ fecha_nacimiento: '2026-02-30' }),
        fila({ municipio: '00000' }),
        fila({ fecha_nacimiento: new Date(Date.UTC(2020, 0, 1)) }),
        repetido,
        { ...repetido },
        fila({ autoriza_datos: 'NO' }),
        fila({ primer_nombre: 'J' }),
      ]),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ totalFilas: 7, validas: 1, rechazadas: 6 });
    expect(res.body.errores).toEqual(
      expect.arrayContaining([
        { fila: 2, campo: 'fecha_nacimiento', mensaje: 'Fecha inválida (use AAAA-MM-DD).' },
        { fila: 3, campo: 'municipio', mensaje: 'El municipio no existe en DIVIPOLA o no está vigente.' },
        { fila: 4, campo: 'acompanante_nombre', mensaje: 'Los menores de 18 años requieren acompañante.' },
        { fila: 6, campo: 'num_doc', mensaje: 'Documento repetido en el archivo (fila 5).' },
        { fila: 7, campo: 'autoriza_datos', mensaje: 'Debe registrar la autorización de tratamiento de datos personales.' },
        { fila: 8, campo: 'primer_nombre', mensaje: 'Debe tener entre 2 y 60 caracteres.' },
      ]),
    );
  });

  it('accepts a minor with a companion, and CSV files', async () => {
    const menor = fila({
      fecha_nacimiento: new Date(Date.UTC(2020, 0, 1)),
      acompanante_nombre: 'Rosa Ochoa',
      acompanante_parentesco: 'madre',
      acompanante_telefono: '3004445566',
    });
    expect((await previsualizar(await xlsx([menor]))).body).toMatchObject({ validas: 1, rechazadas: 0 });

    const csv = [COLUMNAS.join(';'), COLUMNAS.map((c) => {
      const v = fila({ fecha_nacimiento: '1990-01-15' })[c];
      return v instanceof Date ? v.toISOString().slice(0, 10) : (v ?? '');
    }).join(';')].join('\n');
    expect((await previsualizar(Buffer.from(csv), 'pacientes.csv')).body).toMatchObject({ validas: 1, rechazadas: 0 });
  });

  it('rejects unsupported files and requires paciente.importar', async () => {
    const pdf = await previsualizar(Buffer.from('%PDF-1.7'), 'pacientes.pdf');
    expect(pdf.status).toBe(400);
    expect(pdf.body.message).toBe('Use un archivo .xlsx o .csv.');

    const clerk = await createUser(ctx.prisma);
    const sede = await grantRole(ctx.prisma, clerk.id, 'admisionista');
    const { body } = await http().post('/auth/login').send({ usuario: clerk.usuario, password: clerk.password });
    const res = await previsualizar(await xlsx([fila()]), 'p.xlsx', { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede });
    expect(res.status).toBe(403);
  });

  describe('confirmation and background processing', () => {
    async function esperar(id: string) {
      for (let i = 0; i < 60; i++) {
        const { body } = await http().get(`/importaciones/pacientes/${id}`).set(headers);
        if (body.estado !== 'en_proceso') return body;
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error('import did not finish');
    }

    async function existenteCon(telefono: string) {
      const f = fila({ telefono: '3209998877' });
      await ctx.prisma.paciente.create({
        data: {
          tipoDoc: 'CC',
          numDoc: f.num_doc as string,
          primerApellido: 'Existe',
          primerNombre: 'Ya',
          fechaNacimiento: new Date('1985-05-20T00:00:00Z'),
          sexoBiologico: 'M',
          regimen: 'contributivo',
          epsCodigo: TEST_EPS,
          etnia: 'ninguna',
          discapacidad: 'ninguna',
          municipioDivipola: TEST_MUNICIPIO,
          zona: 'U',
          telefono,
          autorizacionDatosEn: new Date(),
        },
      });
      return f;
    }

    it('creates new patients in the background and skips existing ones (omitir)', async () => {
      const nuevo1 = fila();
      const menor = fila({
        fecha_nacimiento: new Date(Date.UTC(2019, 5, 1)),
        acompanante_nombre: 'Rosa Ochoa',
        acompanante_parentesco: 'madre',
        acompanante_telefono: '3004445566',
      });
      const existente = await existenteCon('3101112222');
      const { body: preview } = await previsualizar(await xlsx([nuevo1, menor, existente, fila({ municipio: '00000' })]));

      const res = await http().post(`/importaciones/pacientes/${preview.id as string}/confirmar`).set(headers).send({ duplicados: 'omitir' });
      expect(res.status).toBe(202);
      expect(res.body.estado).toBe('en_proceso');

      const lote = await esperar(preview.id);
      expect(lote).toMatchObject({ estado: 'completado', creados: 2, actualizados: 0, omitidos: 1, rechazadas: 1 });
      const creado = await ctx.prisma.paciente.findUniqueOrThrow({
        where: { tipoDoc_numDoc: { tipoDoc: 'CC', numDoc: menor.num_doc as string } },
        include: { acompanantes: true },
      });
      expect(creado.acompanantes.map((a) => a.nombre)).toEqual(['Rosa Ochoa']);
      const intacto = await ctx.prisma.paciente.findUniqueOrThrow({ where: { tipoDoc_numDoc: { tipoDoc: 'CC', numDoc: existente.num_doc as string } } });
      expect(intacto.telefono).toBe('3101112222');
    });

    it('updates only the contact data of existing patients (actualizar)', async () => {
      const existente = await existenteCon('3101112222');
      const { body: preview } = await previsualizar(await xlsx([{ ...existente, primer_nombre: 'Otro' }]));
      await http().post(`/importaciones/pacientes/${preview.id as string}/confirmar`).set(headers).send({ duplicados: 'actualizar' });

      expect(await esperar(preview.id)).toMatchObject({ estado: 'completado', creados: 0, actualizados: 1 });
      const p = await ctx.prisma.paciente.findUniqueOrThrow({ where: { tipoDoc_numDoc: { tipoDoc: 'CC', numDoc: existente.num_doc as string } } });
      expect(p).toMatchObject({ telefono: '3209998877', primerNombre: 'Ya' });
    });

    it('confirms a batch only once', async () => {
      const { body: preview } = await previsualizar(await xlsx([fila()]));
      await http().post(`/importaciones/pacientes/${preview.id as string}/confirmar`).set(headers).send({ duplicados: 'omitir' });
      const again = await http().post(`/importaciones/pacientes/${preview.id as string}/confirmar`).set(headers).send({ duplicados: 'omitir' });
      expect(again.status).toBe(409);
      expect(again.body.message).toBe('El lote ya fue confirmado.');
      await esperar(preview.id);
    });

    it('downloads the rejected rows as Excel', async () => {
      const { body: preview } = await previsualizar(await xlsx([fila(), fila({ municipio: '00000' })]));
      const res = await http()
        .get(`/importaciones/pacientes/${preview.id as string}/errores`)
        .set(headers)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as unknown as ArrayBuffer);
      const ws = wb.worksheets[0];
      expect((ws.getRow(1).values as string[]).slice(1)).toEqual(['fila', 'campo', 'mensaje']);
      expect((ws.getRow(2).values as unknown[]).slice(1)).toEqual([3, 'municipio', 'El municipio no existe en DIVIPOLA o no está vigente.']);
    });
  });

  describe('revert', () => {
    async function procesado(filas: Record<string, string | Date>[], duplicados: 'omitir' | 'actualizar' = 'actualizar') {
      const { body: preview } = await previsualizar(await xlsx(filas));
      await http().post(`/importaciones/pacientes/${preview.id as string}/confirmar`).set(headers).send({ duplicados });
      for (let i = 0; i < 60; i++) {
        const { body } = await http().get(`/importaciones/pacientes/${preview.id as string}`).set(headers);
        if (body.estado !== 'en_proceso') return preview.id as string;
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error('import did not finish');
    }
    const buscar = (numDoc: string) => ctx.prisma.paciente.findUnique({ where: { tipoDoc_numDoc: { tipoDoc: 'CC', numDoc } } });

    it('removes the patients it created and restores the contacts it changed', async () => {
      const existente = fila({ telefono: '3209998877' });
      await ctx.prisma.paciente.create({
        data: {
          tipoDoc: 'CC',
          numDoc: existente.num_doc as string,
          primerApellido: 'Existe',
          primerNombre: 'Ya',
          fechaNacimiento: new Date('1985-05-20T00:00:00Z'),
          sexoBiologico: 'M',
          regimen: 'contributivo',
          epsCodigo: TEST_EPS,
          etnia: 'ninguna',
          discapacidad: 'ninguna',
          municipioDivipola: TEST_MUNICIPIO,
          zona: 'U',
          telefono: '3101112222',
          autorizacionDatosEn: new Date(),
        },
      });
      const nuevo = fila({
        fecha_nacimiento: new Date(Date.UTC(2019, 5, 1)),
        acompanante_nombre: 'Rosa Ochoa',
        acompanante_parentesco: 'madre',
        acompanante_telefono: '3004445566',
      });
      const id = await procesado([nuevo, existente]);
      expect((await buscar(existente.num_doc as string))?.telefono).toBe('3209998877');

      const res = await http().post(`/importaciones/pacientes/${id}/revertir`).set(headers);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ estado: 'revertido', eliminados: 1, restaurados: 1 });
      expect(await buscar(nuevo.num_doc as string)).toBeNull();
      expect((await buscar(existente.num_doc as string))?.telefono).toBe('3101112222');
      expect(await ctx.prisma.auditoria.count({ where: { entidad: 'lote_importacion', entidadId: id, detalle: { path: ['paso'], equals: 'reversion' } } })).toBe(1);
    });

    it('refuses while a patient of the batch has an attention', async () => {
      const nuevo = fila();
      const id = await procesado([nuevo]);
      const p = (await buscar(nuevo.num_doc as string))!;
      const sede = await createSede(ctx.prisma);
      await ctx.prisma.withSede(sede, (tx) => tx.admision.create({ data: { pacienteId: p.id, sedeId: sede, registradaPorId: p.creadoPorId! } }));

      const res = await http().post(`/importaciones/pacientes/${id}/revertir`).set(headers);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('No se puede revertir: hay pacientes del lote con atenciones.');
      expect(await buscar(nuevo.num_doc as string)).not.toBeNull();
    });

    async function pacienteAjeno() {
      const f = fila();
      return ctx.prisma.paciente.create({
        data: {
          tipoDoc: 'CC',
          numDoc: f.num_doc as string,
          primerApellido: 'Lote',
          primerNombre: 'Sin',
          fechaNacimiento: new Date('1980-01-01T00:00:00Z'),
          sexoBiologico: 'H',
          regimen: 'contributivo',
          epsCodigo: TEST_EPS,
          etnia: 'ninguna',
          discapacidad: 'ninguna',
          municipioDivipola: TEST_MUNICIPIO,
          zona: 'U',
          autorizacionDatosEn: new Date(),
        },
      });
    }

    it('deletes only the patients the batch created, even with a forged batch record', async () => {
      const ajeno = await pacienteAjeno();
      const nuevo = fila();
      const id = await procesado([nuevo]);
      expect((await buscar(nuevo.num_doc as string))?.loteId).toBe(id);
      // The API role can insert batch records; that must not reach other patients.
      await ctx.prisma.loteRegistro.create({ data: { loteId: id, pacienteId: ajeno.id, accion: 'creado' } });

      const res = await http().post(`/importaciones/pacientes/${id}/revertir`).set(headers);
      expect(res.status).toBe(200);
      expect(res.body.eliminados).toBe(1);
      expect(await buscar(nuevo.num_doc as string)).toBeNull();
      expect(await buscar(ajeno.numDoc)).not.toBeNull();
    });

    it('never lets a patient change its batch', async () => {
      const ajeno = await pacienteAjeno();
      const id = await procesado([fila()]);
      await expect(ctx.prisma.paciente.update({ where: { id: ajeno.id }, data: { loteId: id } })).rejects.toThrow(/lote_inmutable/);
    });

    it('lets a batch that failed partway be reverted, with the totals it really wrote', async () => {
      const proc = ctx.app.get(ProcesadorImportacion) as unknown as { crear: (...a: unknown[]) => Promise<string> };
      const original = proc.crear.bind(proc);
      let n = 0;
      const espia = vi.spyOn(proc, 'crear').mockImplementation(async (...a: unknown[]) => {
        n += 1;
        if (n > 200) throw new Error('fallo interno en /srv/app/procesador.ts:93');
        return original(...a);
      });
      try {
        const id = await procesado(Array.from({ length: 250 }, () => fila()));
        const { body: lote } = await http().get(`/importaciones/pacientes/${id}`).set(headers);
        expect(lote).toMatchObject({
          estado: 'fallido',
          creados: 200,
          error: 'El procesamiento se interrumpió. Revierta el lote y vuelva a importar el archivo.',
        });
        expect(await ctx.prisma.paciente.count({ where: { loteId: id } })).toBe(200);

        const res = await http().post(`/importaciones/pacientes/${id}/revertir`).set(headers);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ estado: 'revertido', eliminados: 200 });
        expect(await ctx.prisma.paciente.count({ where: { loteId: id } })).toBe(0);
      } finally {
        espia.mockRestore();
      }
    });

    it('refuses while a patient of the batch has an appointment', async () => {
      const nuevo = fila();
      const id = await procesado([nuevo]);
      const p = (await buscar(nuevo.num_doc as string))!;
      const sede = await createSede(ctx.prisma);
      const medico = await createUser(ctx.prisma);
      const profesional = await ctx.prisma.profesional.create({ data: { usuarioId: medico.id, registroRethus: `IC${medico.id.slice(-10)}`, profesion: 'medicina' } });
      const inicio = new Date(Date.now() + 86_400_000);
      await ctx.prisma.withSede(sede, (tx) =>
        tx.cita.create({ data: { sedeId: sede, pacienteId: p.id, profesionalId: profesional.id, inicio, fin: new Date(inicio.getTime() + 1_200_000), asignadaPorId: medico.id } }),
      );

      const res = await http().post(`/importaciones/pacientes/${id}/revertir`).set(headers);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('No se puede revertir: hay pacientes del lote con citas.');
      expect(await buscar(nuevo.num_doc as string)).not.toBeNull();
    });

    it('reverts a batch only once, and only when completed', async () => {
      const id = await procesado([fila()]);
      expect((await http().post(`/importaciones/pacientes/${id}/revertir`).set(headers)).status).toBe(200);
      const again = await http().post(`/importaciones/pacientes/${id}/revertir`).set(headers);
      expect(again.status).toBe(409);
      expect(again.body.message).toBe('Solo se revierte un lote completado o fallido.');

      const { body: borrador } = await previsualizar(await xlsx([fila()]));
      expect((await http().post(`/importaciones/pacientes/${borrador.id as string}/revertir`).set(headers)).status).toBe(409);
    });
  });
});
