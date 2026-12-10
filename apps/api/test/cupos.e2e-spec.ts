import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

/** A Monday at least a week ahead, as YYYY-MM-DD. */
function proximoLunes(): string {
  const t = Date.parse(`${hoyEnBogota()}T00:00:00Z`) + 7 * 86_400_000;
  const d = new Date(t);
  const faltan = (8 - (d.getUTCDay() || 7)) % 7;
  return new Date(t + faltan * 86_400_000).toISOString().slice(0, 10);
}

describe('slots endpoint (citas T3: S3)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let admin: Record<string, string>;
  let clerk: Record<string, string>;
  let sedeId: string;
  let profesionalId: string;
  const lunes = proximoLunes();

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    ({ headers: admin, sedeId } = await adminSession(ctx));
    const medico = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, medico.id, 'medico', sedeId);
    profesionalId = (await ctx.prisma.profesional.create({ data: { usuarioId: medico.id, registroRethus: `CU${medico.id.slice(-10)}`, profesion: 'medicina' } })).id;
    await http()
      .post(`/profesionales/${profesionalId}/horarios`)
      .set(admin)
      .send({ diaSemana: 1, horaInicio: '08:00', horaFin: '09:00', duracionMinutos: 20, vigenteDesde: hoyEnBogota() });
    const u = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, u.id, 'admisionista', sedeId);
    const { body } = await http().post('/auth/login').send({ usuario: u.usuario, password: u.password });
    clerk = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const cupos = (h = clerk, desde = lunes, hasta = lunes) => http().get(`/profesionales/${profesionalId}/cupos?desde=${desde}&hasta=${hasta}`).set(h);

  it('offers the free slots of the day to admissions, marking taken ones', async () => {
    const libres = await cupos();
    expect(libres.status).toBe(200);
    expect(libres.body).toEqual([
      { inicio: `${lunes}T13:00:00.000Z`, fin: `${lunes}T13:20:00.000Z`, libre: true },
      { inicio: `${lunes}T13:20:00.000Z`, fin: `${lunes}T13:40:00.000Z`, libre: true },
      { inicio: `${lunes}T13:40:00.000Z`, fin: `${lunes}T14:00:00.000Z`, libre: true },
    ]);

    const paciente = await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `CU${Date.now()}`,
        primerApellido: 'Ruiz',
        primerNombre: 'Eva',
        fechaNacimiento: new Date('1980-01-01T00:00:00Z'),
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
    const inicio = new Date(`${lunes}T13:20:00.000Z`);
    await ctx.prisma.withSede(sedeId, (tx) =>
      tx.cita.create({ data: { sedeId, pacienteId: paciente.id, profesionalId, inicio, fin: new Date(inicio.getTime() + 20 * 60_000), asignadaPorId: paciente.id } }),
    );
    expect((await cupos()).body.map((c: { libre: boolean }) => c.libre)).toEqual([true, false, true]);
  });

  it('leaves out blocked slots', async () => {
    const { body: b } = await http()
      .post(`/profesionales/${profesionalId}/bloqueos`)
      .set(admin)
      .send({ desde: `${lunes}T08:00:00-05:00`, hasta: `${lunes}T08:20:00-05:00`, motivo: 'Reunión' });
    expect((await cupos()).body.map((c: { inicio: string }) => c.inicio)).not.toContain(`${lunes}T13:00:00.000Z`);
    await http().patch(`/bloqueos/${b.id as string}/desactivar`).set(admin);
  });

  it('limits the range to 31 days and needs cita.gestionar', async () => {
    const lejos = new Date(Date.parse(`${lunes}T00:00:00Z`) + 40 * 86_400_000).toISOString().slice(0, 10);
    const largo = await cupos(clerk, lunes, lejos);
    expect(largo.status).toBe(400);
    expect(JSON.stringify(largo.body.message)).toContain('Consulte como máximo 31 días.');

    const medico = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, medico.id, 'medico', sedeId);
    const { body } = await http().post('/auth/login').send({ usuario: medico.usuario, password: medico.password });
    expect((await cupos({ Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId })).status).toBe(403);
  });
});
