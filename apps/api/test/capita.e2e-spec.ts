import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

const anio = Number(hoyEnBogota().slice(0, 4));
const ENCABEZADO = 'tipo_doc;num_doc;nombres;fecha_nacimiento;sexo;municipio';
const fila = (doc: string, nombres = 'Afiliado Prueba') => `CC;${doc};${nombres};1990-01-01;F;${TEST_MUNICIPIO}`;
const csv = (...filas: string[]) => Buffer.from([ENCABEZADO, ...filas].join('\n'));

describe('capitation population upload (Fase 2 T7f)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;
  let sedeId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    ({ headers, sedeId } = await adminSession(ctx));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  let seq = 0;
  async function contrato(modalidad = 'capita') {
    seq += 1;
    const { body } = await http()
      .post('/contratos')
      .set(headers)
      .send({
        epsCodigo: TEST_EPS,
        numero: `CAP-${Date.now()}-${seq}`,
        cucon: `CUCAP${seq}${Date.now().toString().slice(-5)}`,
        modalidad,
        regimen: 'subsidiado',
        fechaInicio: `${anio}-01-01`,
        fechaFin: `${anio + 1}-12-31`,
        sedes: [sedeId],
        servicios: [],
      });
    return body.id as string;
  }

  const subir = (contratoId: string, periodo: string, archivo: Buffer, h = headers) =>
    http().post(`/contratos/${contratoId}/poblacion`).set(h).field('periodo', periodo).attach('archivo', archivo, 'poblacion.csv');

  it('loads a month, counting records and new affiliates', async () => {
    const id = await contrato();
    const res = await subir(id, `${anio}-10`, csv(fila('100001'), fila('100002'), fila('100003')));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ periodo: `${anio}-10`, totalRegistros: 3, altas: 3, bajas: 0 });
    expect(await ctx.prisma.auditoria.count({ where: { entidad: 'cargue_poblacion', entidadId: res.body.id } })).toBe(1);
  });

  it('shows additions and removals against the previous month', async () => {
    const id = await contrato();
    await subir(id, `${anio}-10`, csv(fila('200001'), fila('200002'), fila('200003')));
    const res = await subir(id, `${anio}-11`, csv(fila('200001'), fila('200002'), fila('200004')));
    expect(res.body).toMatchObject({ totalRegistros: 3, altas: 1, bajas: 1 });
  });

  it('accepts one load per contract and month', async () => {
    const id = await contrato();
    await subir(id, `${anio}-10`, csv(fila('300001')));
    const dup = await subir(id, `${anio}-10`, csv(fila('300001')));
    expect(dup.status).toBe(409);
    expect(dup.body.message).toBe(`Ya se cargó la población de ${anio}-10 para este contrato.`);
  });

  it('only capitation contracts have an assigned population', async () => {
    const res = await subir(await contrato('evento'), `${anio}-10`, csv(fila('400001')));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Solo los contratos por cápita tienen población asignada.');
  });

  it('rejects the whole file when rows are invalid, reporting them', async () => {
    const id = await contrato();
    const res = await subir(id, `${anio}-10`, csv(fila('500001'), 'CC;;Sin documento;1990-01-01;F;91001', fila('500001'), 'CC;500003;Fecha mala;1990-13-01;F;91001'));
    expect(res.status).toBe(400);
    expect(res.body.message).toEqual([
      'Fila 3 · num_doc: El documento es obligatorio.',
      'Fila 4 · num_doc: Documento repetido en el archivo (fila 2).',
      'Fila 5 · fecha_nacimiento: Fecha inválida: 1990-13-01.',
    ]);
    expect(await ctx.prisma.carguePoblacion.count({ where: { contratoId: id } })).toBe(0);
  });

  it('rejects a file without the required columns and an invalid period', async () => {
    const id = await contrato();
    const sinColumnas = await subir(id, `${anio}-10`, Buffer.from('documento;nombre\n1;A'));
    expect(sinColumnas.status).toBe(400);
    expect(sinColumnas.body.message).toContain('Falta la columna obligatoria: tipo_doc.');
    expect((await subir(id, `${anio}-13`, csv(fila('600001')))).status).toBe(400);
  });

  it('the admissions clerk can load it; a role without capita.cargar cannot', async () => {
    const id = await contrato();
    const clerk = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, clerk.id, 'admisionista', sedeId);
    const login = async (u: { usuario: string; password: string }) => {
      const { body } = await http().post('/auth/login').send({ usuario: u.usuario, password: u.password });
      return { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
    };
    expect((await subir(id, `${anio}-10`, csv(fila('700001')), await login(clerk))).status).toBe(201);

    const auditor = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, auditor.id, 'auditor_medico', sedeId);
    expect((await subir(id, `${anio}-11`, csv(fila('700001')), await login(auditor))).status).toBe(403);
  });
});
