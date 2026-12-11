import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, type TestContext } from './support/app.js';

let seq = 0;

describe('work schedules and blocks (citas S7)', () => {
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

  async function medico(sede = sedeId) {
    const u = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, u.id, 'medico', sede);
    seq += 1;
    return (await ctx.prisma.profesional.create({ data: { usuarioId: u.id, registroRethus: `HL${Date.now().toString().slice(-7)}${seq}`, profesion: 'medicina' } })).id;
  }

  /** Each test works in its own sede, so the one-active-per-sede rule does not collide. */
  async function adminEnSedeNueva() {
    const s = await createSede(ctx.prisma);
    const admin = await ctx.prisma.usuario.findFirstOrThrow({ where: { asignaciones: { some: { sedeId } } }, orderBy: { creadoEn: 'asc' } });
    const rol = await ctx.prisma.rol.findUniqueOrThrow({ where: { codigo: 'administrador' } });
    await ctx.prisma.usuarioRolSede.create({ data: { usuarioId: admin.id, rolId: rol.id, sedeId: s } });
    return { sede: s, h: { ...headers, 'x-sede-id': s } };
  }

  const semana = [
    { diaSemana: 1, horaInicio: '07:00', horaFin: '12:00' },
    { diaSemana: 1, horaInicio: '13:00', horaFin: '16:30' },
    { diaSemana: 5, horaInicio: '07:00', horaFin: '12:00' },
  ];
  const crear = (body: object, h = headers) => http().post('/horarios-laborales').set(h).send(body);

  it('an administrator creates the sede-wide schedule with several blocks a day, audited, and lists it', async () => {
    const { h } = await adminEnSedeNueva();
    const res = await crear({ nombre: 'Horario laboral de sede', bloques: semana }, h);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ nombre: 'Horario laboral de sede', profesional: null, activo: true });
    expect(res.body.bloques).toEqual([
      { diaSemana: 1, horaInicio: '07:00', horaFin: '12:00' },
      { diaSemana: 1, horaInicio: '13:00', horaFin: '16:30' },
      { diaSemana: 5, horaInicio: '07:00', horaFin: '12:00' },
    ]);
    const lista = await http().get('/horarios-laborales').set(h);
    expect(lista.body.map((x: { id: string }) => x.id)).toEqual([res.body.id]);
    expect(await ctx.prisma.auditoria.count({ where: { entidad: 'horario_laboral', entidadId: res.body.id, accion: 'crear' } })).toBe(1);
  });

  it('one active sede-wide schedule per sede, and one particular per professional', async () => {
    const { sede, h } = await adminEnSedeNueva();
    await crear({ nombre: 'Sede', bloques: semana }, h);
    const otra = await crear({ nombre: 'Otra', bloques: semana }, h);
    expect(otra.status).toBe(409);
    expect(otra.body.message).toBe('La sede ya tiene un horario laboral activo.');

    const id = await medico(sede);
    const particular = await crear({ nombre: 'Particular', profesionalId: id, bloques: semana }, h);
    expect(particular.status).toBe(201);
    expect(particular.body.profesional).toMatchObject({ id });
    const repetido = await crear({ nombre: 'Otro particular', profesionalId: id, bloques: semana }, h);
    expect(repetido.status).toBe(409);
    expect(repetido.body.message).toBe('El médico ya tiene un horario particular en esta sede.');
  });

  it('validates blocks and the professional of the sede', async () => {
    const { h } = await adminEnSedeNueva();
    const cruzados = await crear({ nombre: 'Mal', bloques: [semana[0], { diaSemana: 1, horaInicio: '11:00', horaFin: '13:00' }] }, h);
    expect(cruzados.status).toBe(400);
    expect(JSON.stringify(cruzados.body.message)).toContain('Los bloques del mismo día no pueden cruzarse.');
    expect(JSON.stringify((await crear({ nombre: 'Vacío', bloques: [] }, h)).body.message)).toContain('Agregue al menos un bloque de atención.');
    const ajeno = await crear({ nombre: 'Ajeno', profesionalId: await medico(await createSede(ctx.prisma)), bloques: semana }, h);
    expect(ajeno.status).toBe(400);
    expect(ajeno.body.message).toBe('El profesional no atiende en esta sede.');
  });

  it('edits the name and replaces the blocks; deactivating frees the scope', async () => {
    const { h } = await adminEnSedeNueva();
    const { body: hl } = await crear({ nombre: 'Sede', bloques: semana }, h);
    const editado = await http()
      .put(`/horarios-laborales/${hl.id as string}`)
      .set(h)
      .send({ nombre: 'Sede (diciembre)', bloques: [{ diaSemana: 2, horaInicio: '08:00', horaFin: '11:00' }] });
    expect(editado.status).toBe(200);
    expect(editado.body).toMatchObject({ nombre: 'Sede (diciembre)', bloques: [{ diaSemana: 2, horaInicio: '08:00', horaFin: '11:00' }] });

    expect((await http().patch(`/horarios-laborales/${hl.id as string}/desactivar`).set(h)).body.activo).toBe(false);
    expect((await http().get('/horarios-laborales').set(h)).body).toEqual([]);
    expect((await crear({ nombre: 'Nuevo', bloques: semana }, h)).status).toBe(201);
  });

  it('admissions can read work schedules but not change them', async () => {
    const clerk = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, clerk.id, 'admisionista', sedeId);
    const { body } = await http().post('/auth/login').send({ usuario: clerk.usuario, password: clerk.password });
    const h = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
    expect((await http().get('/horarios-laborales').set(h)).status).toBe(200);
    expect((await crear({ nombre: 'No', bloques: semana }, h)).status).toBe(403);
  });

  it('blocks a period with a reason, lists and lifts it', async () => {
    const id = await medico();
    const desde = '2027-02-01T08:00:00-05:00';
    const hasta = '2027-02-05T18:00:00-05:00';
    const res = await http().post(`/profesionales/${id}/bloqueos`).set(headers).send({ desde, hasta, motivo: 'Vacaciones' });
    expect(res.status).toBe(201);
    expect(new Date(res.body.desde as string).toISOString()).toBe('2027-02-01T13:00:00.000Z');
    const mal = await http().post(`/profesionales/${id}/bloqueos`).set(headers).send({ desde: hasta, hasta: desde, motivo: 'Error' });
    expect(JSON.stringify(mal.body.message)).toContain('El bloqueo debe terminar después de empezar.');
    expect((await http().get(`/profesionales/${id}/bloqueos`).set(headers)).body).toHaveLength(1);
    expect((await http().patch(`/bloqueos/${res.body.id as string}/desactivar`).set(headers)).body.activo).toBe(false);
    expect((await http().get(`/profesionales/${id}/bloqueos`).set(headers)).body).toHaveLength(0);
  });
});
