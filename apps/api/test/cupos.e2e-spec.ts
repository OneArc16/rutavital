import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, type TestContext } from './support/app.js';

/** A Monday at least a week ahead, as YYYY-MM-DD. */
function proximoLunes(): string {
  const t = Date.parse(`${hoyEnBogota()}T00:00:00Z`) + 7 * 86_400_000;
  const faltan = (8 - (new Date(t).getUTCDay() || 7)) % 7;
  return new Date(t + faltan * 86_400_000).toISOString().slice(0, 10);
}

let seq = 0;

describe('agenda generation and stored slots (citas S8, S9)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let admin: Record<string, string>;
  let clerk: Record<string, string>;
  let sedeId: string;
  let conSede: string;
  let particular: string;
  const lunes = proximoLunes();
  const z = (hhmm: string) => new Date(`${lunes}T${hhmm}:00-05:00`).toISOString();

  async function medico(sede = sedeId) {
    const u = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, u.id, 'medico', sede);
    seq += 1;
    return (await ctx.prisma.profesional.create({ data: { usuarioId: u.id, registroRethus: `GA${Date.now().toString().slice(-7)}${seq}`, profesion: 'medicina' } })).id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    ({ headers: admin, sedeId } = await adminSession(ctx));
    conSede = await medico();
    particular = await medico();
    await http().post('/horarios-laborales').set(admin).send({ nombre: 'Sede', bloques: [{ diaSemana: 1, horaInicio: '08:00', horaFin: '09:00' }] });
    await http()
      .post('/horarios-laborales')
      .set(admin)
      .send({ nombre: 'Tardes', profesionalId: particular, bloques: [{ diaSemana: 1, horaInicio: '14:00', horaFin: '15:00' }] });
    const u = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, u.id, 'admisionista', sedeId);
    const { body } = await http().post('/auth/login').send({ usuario: u.usuario, password: u.password });
    clerk = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const generar = (body: object, h = admin) => http().post('/agendas/generar').set(h).send(body);
  const cupos = (prof: string, h = clerk) => http().get(`/profesionales/${prof}/cupos?desde=${lunes}&hasta=${lunes}`).set(h);

  it("creates each professional's slots from the particular schedule or else the sede's, and lists them", async () => {
    const res = await generar({ desde: lunes, hasta: lunes, duracionMinutos: 20, profesionalIds: [conSede, particular] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ cupos: 6, profesionales: 2, duracionMinutos: 20, desde: lunes, hasta: lunes });
    expect(res.body.detalle).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ profesionalId: conSede, cupos: 3, horario: 'Sede' }),
        expect.objectContaining({ profesionalId: particular, cupos: 3, horario: 'Tardes' }),
      ]),
    );
    expect((await cupos(conSede)).body.map((c: { inicio: string; libre: boolean }) => [c.inicio, c.libre])).toEqual([
      [z('08:00'), true],
      [z('08:20'), true],
      [z('08:40'), true],
    ]);
    expect((await cupos(particular)).body[0]).toMatchObject({ id: expect.any(String), inicio: z('14:00'), fin: z('14:20'), libre: true });
    const generaciones = await http().get('/agendas/generaciones').set(admin);
    expect(generaciones.body[0]).toMatchObject({ id: res.body.id, cupos: 6 });
  });

  it('never duplicates or overlaps slots when generating again, even with another length', async () => {
    const otra = await generar({ desde: lunes, hasta: lunes, duracionMinutos: 30, profesionalIds: [conSede] });
    expect(otra.status).toBe(201);
    expect(otra.body.cupos).toBe(0);
    expect((await cupos(conSede)).body).toHaveLength(3);
  });

  it('skips blocked periods and rejects professionals of another sede', async () => {
    const nuevo = await medico();
    await http().post(`/profesionales/${nuevo}/bloqueos`).set(admin).send({ desde: `${lunes}T08:00:00-05:00`, hasta: `${lunes}T08:40:00-05:00`, motivo: 'Reunión' });
    const res = await generar({ desde: lunes, hasta: lunes, duracionMinutos: 20, profesionalIds: [nuevo] });
    expect(res.body.detalle).toEqual([expect.objectContaining({ profesionalId: nuevo, cupos: 1, sinHorario: false })]);
    const ajeno = await generar({ desde: lunes, hasta: lunes, duracionMinutos: 20, profesionalIds: [await medico(await createSede(ctx.prisma))] });
    expect(ajeno.status).toBe(400);
    expect(ajeno.body.message).toBe('El profesional no atiende en esta sede.');
  });

  it('reports professionals without a schedule when the sede has none', async () => {
    const sede = await createSede(ctx.prisma);
    const adminRow = await ctx.prisma.usuario.findFirstOrThrow({ where: { asignaciones: { some: { sedeId } } }, orderBy: { creadoEn: 'asc' } });
    await ctx.prisma.usuarioRolSede.create({ data: { usuarioId: adminRow.id, rolId: (await ctx.prisma.rol.findUniqueOrThrow({ where: { codigo: 'administrador' } })).id, sedeId: sede } });
    const sinHorario = await medico(sede);
    const res = await generar({ desde: lunes, hasta: lunes, duracionMinutos: 20 }, { ...admin, 'x-sede-id': sede });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ cupos: 0, detalle: [expect.objectContaining({ profesionalId: sinHorario, cupos: 0, sinHorario: true })] });
  });

  it('a new block disables the free slots in its period', async () => {
    const prof = await medico();
    await generar({ desde: lunes, hasta: lunes, duracionMinutos: 20, profesionalIds: [prof] });
    await http().post(`/profesionales/${prof}/bloqueos`).set(admin).send({ desde: `${lunes}T08:20:00-05:00`, hasta: `${lunes}T09:00:00-05:00`, motivo: 'Capacitación' });
    expect((await cupos(prof)).body.map((c: { inicio: string }) => c.inicio)).toEqual([z('08:00')]);
  });

  it('limits a generation to 92 days and to agenda.configurar', async () => {
    const lejos = new Date(Date.parse(`${lunes}T00:00:00Z`) + 100 * 86_400_000).toISOString().slice(0, 10);
    const largo = await generar({ desde: lunes, hasta: lejos, duracionMinutos: 20 });
    expect(largo.status).toBe(400);
    expect(JSON.stringify(largo.body.message)).toContain('Genere como máximo 92 días a la vez.');
    expect((await generar({ desde: lunes, hasta: lunes, duracionMinutos: 20 }, clerk)).status).toBe(403);
  });
});
