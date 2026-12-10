import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, type TestContext } from './support/app.js';

let seq = 0;

describe('professional schedules and blocks (citas T2: S2)', () => {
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

  /** A doctor who attends in the given sede. */
  async function medico(sede = sedeId) {
    const u = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, u.id, 'medico', sede);
    seq += 1;
    return (await ctx.prisma.profesional.create({ data: { usuarioId: u.id, registroRethus: `HR${Date.now().toString().slice(-7)}${seq}`, profesion: 'medicina' } })).id;
  }

  const lunes = { diaSemana: 1, horaInicio: '08:00', horaFin: '12:00', duracionMinutos: 20, vigenteDesde: '2027-01-01' };
  const crear = (profesionalId: string, body: object, h = headers) => http().post(`/profesionales/${profesionalId}/horarios`).set(h).send(body);

  it('an administrator sets a schedule in the active sede, audited, and lists it', async () => {
    const id = await medico();
    const res = await crear(id, lunes);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ profesionalId: id, sedeId, diaSemana: 1, horaInicio: '08:00', horaFin: '12:00', duracionMinutos: 20, vigenteDesde: '2027-01-01', vigenteHasta: null, activo: true });
    const lista = await http().get(`/profesionales/${id}/horarios`).set(headers);
    expect(lista.body.map((h: { id: string }) => h.id)).toEqual([res.body.id]);
    expect(await ctx.prisma.auditoria.count({ where: { entidad: 'horario_profesional', entidadId: res.body.id, accion: 'crear' } })).toBe(1);
  });

  it('rejects a schedule that overlaps another one of the professional', async () => {
    const id = await medico();
    await crear(id, lunes);
    const res = await crear(id, { ...lunes, horaInicio: '11:00', horaFin: '13:00' });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('El horario se cruza con otro horario del profesional.');
  });

  it('validates hours, slot length and validity', async () => {
    const id = await medico();
    expect(JSON.stringify((await crear(id, { ...lunes, horaFin: '07:00' })).body.message)).toContain('La hora final debe ser posterior a la inicial.');
    expect((await crear(id, { ...lunes, duracionMinutos: 3 })).status).toBe(400);
    expect(JSON.stringify((await crear(id, { ...lunes, horaInicio: '08:00', horaFin: '08:10' })).body.message)).toContain('El horario debe alcanzar al menos para un cupo.');
    expect(JSON.stringify((await crear(id, { ...lunes, vigenteHasta: '2026-12-31' })).body.message)).toContain('La vigencia termina antes de empezar.');
    expect((await crear(id, { ...lunes, diaSemana: 8 })).status).toBe(400);
  });

  it('only schedules professionals who attend in the active sede', async () => {
    const ajeno = await medico(await createSede(ctx.prisma));
    const res = await crear(ajeno, lunes);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('El profesional no atiende en esta sede.');
  });

  it('admissions can read schedules but not change them', async () => {
    const id = await medico();
    await crear(id, lunes);
    const clerk = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, clerk.id, 'admisionista', sedeId);
    const { body } = await http().post('/auth/login').send({ usuario: clerk.usuario, password: clerk.password });
    const h = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
    expect((await http().get(`/profesionales/${id}/horarios`).set(h)).status).toBe(200);
    expect((await crear(id, { ...lunes, diaSemana: 2 }, h)).status).toBe(403);
  });

  it('deactivating a schedule frees its hours for a new one', async () => {
    const id = await medico();
    const { body: h } = await crear(id, lunes);
    const res = await http().patch(`/horarios/${h.id as string}/desactivar`).set(headers);
    expect(res.status).toBe(200);
    expect(res.body.activo).toBe(false);
    expect((await crear(id, { ...lunes, horaInicio: '09:00' })).status).toBe(201);
    const activos = (await http().get(`/profesionales/${id}/horarios`).set(headers)).body as { activo: boolean }[];
    expect(activos.every((x) => x.activo)).toBe(true);
  });

  it('blocks a period with a reason, lists and lifts it', async () => {
    const id = await medico();
    const desde = '2027-02-01T08:00:00-05:00';
    const hasta = '2027-02-05T18:00:00-05:00';
    const res = await http().post(`/profesionales/${id}/bloqueos`).set(headers).send({ desde, hasta, motivo: 'Vacaciones' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ profesionalId: id, motivo: 'Vacaciones', activo: true });
    expect(new Date(res.body.desde as string).toISOString()).toBe('2027-02-01T13:00:00.000Z');

    const mal = await http().post(`/profesionales/${id}/bloqueos`).set(headers).send({ desde: hasta, hasta: desde, motivo: 'Error' });
    expect(mal.status).toBe(400);
    expect(JSON.stringify(mal.body.message)).toContain('El bloqueo debe terminar después de empezar.');

    expect((await http().get(`/profesionales/${id}/bloqueos`).set(headers)).body).toHaveLength(1);
    expect((await http().patch(`/bloqueos/${res.body.id as string}/desactivar`).set(headers)).body.activo).toBe(false);
    expect((await http().get(`/profesionales/${id}/bloqueos`).set(headers)).body).toHaveLength(0);
  });
});
