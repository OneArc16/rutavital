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
    const res = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, medicos: [{ profesionalId: conSede }, { profesionalId: particular }] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ cupos: 6, profesionales: 2, duracionMinutos: 20, desde: lunes, hasta: lunes });
    expect(res.body.detalle).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ profesionalId: conSede, cupos: 3, horario: 'Sede' }),
        expect.objectContaining({ profesionalId: particular, cupos: 3, horario: 'Tardes' }),
      ]),
    );
    expect(res.body.detalle.find((d: { profesionalId: string }) => d.profesionalId === conSede).porFecha).toEqual([
      { fecha: lunes, cupos: 3, horas: [
        { inicio: z('08:00'), fin: z('08:20') },
        { inicio: z('08:20'), fin: z('08:40') },
        { inicio: z('08:40'), fin: z('09:00') },
      ] },
    ]);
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
    const otra = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 30, medicos: [{ profesionalId: conSede }] });
    expect(otra.status).toBe(201);
    expect(otra.body.cupos).toBe(0);
    expect(otra.body.detalle[0].porFecha[0].horas).toEqual([]);
    expect((await cupos(conSede)).body).toHaveLength(3);
  });

  it('skips blocked periods and rejects professionals of another sede', async () => {
    const nuevo = await medico();
    await http().post(`/profesionales/${nuevo}/bloqueos`).set(admin).send({ desde: `${lunes}T08:00:00-05:00`, hasta: `${lunes}T08:40:00-05:00`, motivo: 'Reunión' });
    const res = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, medicos: [{ profesionalId: nuevo }] });
    expect(res.body.detalle).toEqual([expect.objectContaining({ profesionalId: nuevo, cupos: 1, sinHorario: false })]);
    const ajeno = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, medicos: [{ profesionalId: await medico(await createSede(ctx.prisma)) }] });
    expect(ajeno.status).toBe(400);
    expect(ajeno.body.message).toBe('El profesional no atiende en esta sede.');
  });

  it('reports professionals without a schedule when the sede has none', async () => {
    const sede = await createSede(ctx.prisma);
    const adminRow = await ctx.prisma.usuario.findFirstOrThrow({ where: { asignaciones: { some: { sedeId } } }, orderBy: { creadoEn: 'asc' } });
    await ctx.prisma.usuarioRolSede.create({ data: { usuarioId: adminRow.id, rolId: (await ctx.prisma.rol.findUniqueOrThrow({ where: { codigo: 'administrador' } })).id, sedeId: sede } });
    const sinHorario = await medico(sede);
    const res = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, medicos: [{ profesionalId: sinHorario }] }, { ...admin, 'x-sede-id': sede });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ cupos: 0, detalle: [expect.objectContaining({ profesionalId: sinHorario, cupos: 0, sinHorario: true })] });
  });

  it('a new block disables the free slots in its period', async () => {
    const prof = await medico();
    await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, medicos: [{ profesionalId: prof }] });
    await http().post(`/profesionales/${prof}/bloqueos`).set(admin).send({ desde: `${lunes}T08:20:00-05:00`, hasta: `${lunes}T09:00:00-05:00`, motivo: 'Capacitación' });
    expect((await cupos(prof)).body.map((c: { inicio: string }) => c.inicio)).toEqual([z('08:00')]);
  });

  it('limits a generation to 90 days, lengths to multiples of 5, at least one doctor, and agenda.configurar', async () => {
    const lejos = new Date(Date.parse(`${lunes}T00:00:00Z`) + 90 * 86_400_000).toISOString().slice(0, 10);
    const medicos = [{ profesionalId: conSede }];
    const largo = await generar({ modalidad: 'presencial', desde: lunes, hasta: lejos, duracionMinutos: 20, medicos });
    expect(largo.status).toBe(400);
    expect(JSON.stringify(largo.body.message)).toContain('Genere como máximo 90 días a la vez.');
    const impar = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 22, medicos });
    expect(impar.status).toBe(400);
    expect(JSON.stringify(impar.body.message)).toContain('Use múltiplos de 5, entre 5 y 240 minutos.');
    const vacia = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, medicos: [] });
    expect(JSON.stringify(vacia.body.message)).toContain('Agregue al menos un médico.');
    expect((await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, medicos }, clerk)).status).toBe(403);
  });

  it('calculates an agenda without storing anything', async () => {
    const prof = await medico();
    const antes = await ctx.prisma.agendaGeneracion.count();
    const res = await http()
      .post('/agendas/calcular')
      .set(admin)
      .send({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 15, medicos: [{ profesionalId: prof }] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: null, simulada: true, cupos: 4, detalle: [expect.objectContaining({ profesionalId: prof, cupos: 4 })] });
    expect(res.body.detalle[0].porFecha[0]).toEqual({
      fecha: lunes,
      cupos: 4,
      horas: [
        { inicio: z('08:00'), fin: z('08:15') },
        { inicio: z('08:15'), fin: z('08:30') },
        { inicio: z('08:30'), fin: z('08:45') },
        { inicio: z('08:45'), fin: z('09:00') },
      ],
    });
    expect(await ctx.prisma.agendaGeneracion.count()).toBe(antes);
    expect((await cupos(prof)).body).toEqual([]);
    expect((await http().post('/agendas/calcular').set(clerk).send({})).status).toBe(403);
  });

  it("applies per-doctor minutes, excluded dates and customized days without touching the schedule, and stores the modality", async () => {
    const [propios, excluido, personal] = [await medico(), await medico(), await medico()];
    const martes = new Date(Date.parse(`${lunes}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const res = await generar({
      modalidad: 'teleconsulta',
      desde: lunes,
      hasta: martes,
      duracionMinutos: 20,
      medicos: [
        { profesionalId: propios, duracionMinutos: 30 },
        { profesionalId: excluido, fechasExcluidas: [lunes] },
        { profesionalId: personal, dias: [{ fecha: martes, bloques: [{ horaInicio: '10:00', horaFin: '10:45' }], duracionMinutos: 15 }] },
      ],
    });
    expect(res.status).toBe(201);
    const por = (id: string) => res.body.detalle.find((d: { profesionalId: string }) => d.profesionalId === id);
    expect(por(propios)).toMatchObject({ cupos: 2, porFecha: [{ fecha: lunes, cupos: 2 }] });
    expect(por(excluido)).toMatchObject({ cupos: 0 });
    expect(por(personal)).toMatchObject({ cupos: 6, porFecha: [{ fecha: lunes, cupos: 3 }, { fecha: martes, cupos: 3 }] });
    expect((await cupos(propios)).body[0]).toMatchObject({ inicio: z('08:00'), fin: z('08:30'), modalidad: 'teleconsulta' });
    const delMartes = await http().get(`/profesionales/${personal}/cupos?desde=${martes}&hasta=${martes}`).set(clerk);
    expect(delMartes.body.map((c: { inicio: string }) => c.inicio)).toEqual(
      ['10:00', '10:15', '10:30'].map((h) => new Date(`${martes}T${h}:00-05:00`).toISOString()),
    );
    const horarios = await http().get('/horarios-laborales').set(admin);
    expect(JSON.stringify(horarios.body)).not.toContain('10:45');
  });

  it('keeps presencial and teleconsulta agendas apart but never lets their slots overlap', async () => {
    const prof = await medico();
    const presencial = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, medicos: [{ profesionalId: prof }] });
    expect(presencial.body.cupos).toBe(3);
    const cruzada = await generar({ modalidad: 'teleconsulta', desde: lunes, hasta: lunes, duracionMinutos: 30, medicos: [{ profesionalId: prof }] });
    expect(cruzada.body.cupos).toBe(0);
    const tarde = await generar({
      modalidad: 'teleconsulta',
      desde: lunes,
      hasta: lunes,
      duracionMinutos: 30,
      medicos: [{ profesionalId: prof, dias: [{ fecha: lunes, bloques: [{ horaInicio: '09:00', horaFin: '10:00' }] }] }],
    });
    expect(tarde.body.cupos).toBe(2);
    expect((await cupos(prof)).body.map((c: { inicio: string; modalidad: string }) => [c.inicio, c.modalidad])).toEqual([
      [z('08:00'), 'presencial'],
      [z('08:20'), 'presencial'],
      [z('08:40'), 'presencial'],
      [z('09:00'), 'teleconsulta'],
      [z('09:30'), 'teleconsulta'],
    ]);
  });

  it('excludes general dates for every doctor', async () => {
    const prof = await medico();
    const res = await generar({ modalidad: 'presencial', desde: lunes, hasta: lunes, duracionMinutos: 20, fechasExcluidas: [lunes], medicos: [{ profesionalId: prof }] });
    expect(res.body).toMatchObject({ cupos: 0 });
  });
});
