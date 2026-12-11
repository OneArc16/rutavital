import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

function proximoLunes(): string {
  const t = Date.parse(`${hoyEnBogota()}T00:00:00Z`) + 7 * 86_400_000;
  const faltan = (8 - (new Date(t).getUTCDay() || 7)) % 7;
  return new Date(t + faltan * 86_400_000).toISOString().slice(0, 10);
}

let seq = 0;

describe('appointments (citas T4: S4, S5)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let admin: Record<string, string>;
  let clerk: Record<string, string>;
  let sedeId: string;
  let profesionalId: string;
  const lunes = proximoLunes();
  const slot = (hhmm: string) => new Date(`${lunes}T${hhmm}:00-05:00`).toISOString();

  async function paciente(extra: object = {}) {
    seq += 1;
    return ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `CI${Date.now().toString().slice(-7)}${seq}`,
        primerApellido: 'Ríos',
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
        ...extra,
      },
    });
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    ({ headers: admin, sedeId } = await adminSession(ctx));
    const medico = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, medico.id, 'medico', sedeId);
    profesionalId = (await ctx.prisma.profesional.create({ data: { usuarioId: medico.id, registroRethus: `CI${medico.id.slice(-10)}`, profesion: 'medicina' } })).id;
    await http()
      .post(`/profesionales/${profesionalId}/horarios`)
      .set(admin)
      .send({ diaSemana: 1, horaInicio: '08:00', horaFin: '12:00', duracionMinutos: 20, vigenteDesde: hoyEnBogota() });
    const u = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, u.id, 'admisionista', sedeId);
    const { body } = await http().post('/auth/login').send({ usuario: u.usuario, password: u.password });
    clerk = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const asignar = (body: object, h = clerk) => http().post('/citas').set(h).send(body);

  describe('assigning', () => {
    it('assigns a free slot to a patient, audited, and the slot is then taken', async () => {
      const p = await paciente();
      const res = await asignar({ pacienteId: p.id, profesionalId, inicio: slot('08:00'), tipoAtencion: 'consulta_externa', nota: 'Control' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        estado: 'asignada',
        inicio: slot('08:00'),
        fin: slot('08:20'),
        tipoAtencion: 'consulta_externa',
        nota: 'Control',
        paciente: { id: p.id, primerNombre: 'Eva' },
        profesional: { id: profesionalId },
      });
      expect(await ctx.prisma.auditoria.count({ where: { entidad: 'cita', entidadId: res.body.id, accion: 'crear' } })).toBe(1);
      const cupos = await http().get(`/profesionales/${profesionalId}/cupos?desde=${lunes}&hasta=${lunes}`).set(clerk);
      expect(cupos.body[0]).toMatchObject({ inicio: slot('08:00'), libre: false });
    });

    it('refuses a taken slot, even when two clerks try at once', async () => {
      const [a, b] = await Promise.all([asignar({ pacienteId: (await paciente()).id, profesionalId, inicio: slot('08:20') }), asignar({ pacienteId: (await paciente()).id, profesionalId, inicio: slot('08:20') })]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect([a, b].find((r) => r.status === 409)!.body.message).toBe('Ese cupo ya está asignado.');
    });

    it('refuses a time that is not a slot of the schedule, or blocked', async () => {
      const p = await paciente();
      const fuera = await asignar({ pacienteId: p.id, profesionalId, inicio: slot('08:10') });
      expect(fuera.status).toBe(400);
      expect(fuera.body.message).toBe('Ese horario no es un cupo disponible del profesional.');
      expect((await asignar({ pacienteId: p.id, profesionalId, inicio: slot('13:00') })).status).toBe(400);
    });

    it('a patient cannot hold two appointments at the same time', async () => {
      const otro = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, otro.id, 'medico', sedeId);
      const otroProf = (await ctx.prisma.profesional.create({ data: { usuarioId: otro.id, registroRethus: `CJ${otro.id.slice(-10)}`, profesion: 'medicina' } })).id;
      await http().post(`/profesionales/${otroProf}/horarios`).set(admin).send({ diaSemana: 1, horaInicio: '08:00', horaFin: '12:00', duracionMinutos: 20, vigenteDesde: hoyEnBogota() });
      const p = await paciente();
      await asignar({ pacienteId: p.id, profesionalId, inicio: slot('09:00') });
      const res = await asignar({ pacienteId: p.id, profesionalId: otroProf, inicio: slot('09:00') });
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('El paciente ya tiene una cita a esa hora.');
    });

    it('never double-books a professional when the slot length changes (overlapping times)', async () => {
      const m = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, m.id, 'medico', sedeId);
      const prof = (await ctx.prisma.profesional.create({ data: { usuarioId: m.id, registroRethus: `CK${m.id.slice(-10)}`, profesion: 'medicina' } })).id;
      const base = { diaSemana: 1, horaInicio: '08:00', horaFin: '12:00', vigenteDesde: hoyEnBogota() };
      const { body: veinte } = await http().post(`/profesionales/${prof}/horarios`).set(admin).send({ ...base, duracionMinutos: 20 });
      expect((await asignar({ pacienteId: (await paciente()).id, profesionalId: prof, inicio: slot('08:20') })).status).toBe(201);

      await http().patch(`/horarios/${veinte.id as string}/desactivar`).set(admin);
      await http().post(`/profesionales/${prof}/horarios`).set(admin).send({ ...base, duracionMinutos: 30 });
      const cupos = await http().get(`/profesionales/${prof}/cupos?desde=${lunes}&hasta=${lunes}`).set(clerk);
      expect(cupos.body.slice(0, 2).map((c: { libre: boolean }) => c.libre)).toEqual([false, false]);

      const res = await asignar({ pacienteId: (await paciente()).id, profesionalId: prof, inicio: slot('08:00') });
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Ese cupo ya está asignado.');
    });

    it('the database refuses overlapping appointments of a professional even outside the service', async () => {
      const p1 = await paciente();
      const p2 = await paciente();
      const crear = (pacienteId: string, desde: string, hasta: string) =>
        ctx.prisma.withSede(sedeId, (tx) =>
          tx.cita.create({ data: { sedeId, pacienteId, profesionalId, inicio: new Date(slot(desde)), fin: new Date(slot(hasta)), asignadaPorId: pacienteId } }),
        );
      // Outside the schedule (it ends at 12:00), so no other test uses these times.
      await crear(p1.id, '13:10', '13:30');
      await expect(crear(p2.id, '13:20', '13:40')).rejects.toThrow(/cita_profesional_sin_solape/);
    });

    it('needs cita.gestionar', async () => {
      const m = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, m.id, 'medico', sedeId);
      const { body } = await http().post('/auth/login').send({ usuario: m.usuario, password: m.password });
      const res = await asignar({ pacienteId: (await paciente()).id, profesionalId, inicio: slot('09:20') }, { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId });
      expect(res.status).toBe(403);
    });
  });

  describe('lists', () => {
    it("lists a day's appointments of the sede by time, and a patient's upcoming ones", async () => {
      const p = await paciente();
      const { body: c } = await asignar({ pacienteId: p.id, profesionalId, inicio: slot('10:00') });
      const dia = await http().get(`/citas?fecha=${lunes}&profesionalId=${profesionalId}`).set(clerk);
      expect(dia.status).toBe(200);
      const inicios = dia.body.map((x: { inicio: string }) => x.inicio);
      expect(inicios).toEqual([...inicios].sort());
      expect(dia.body.find((x: { id: string }) => x.id === c.id)).toMatchObject({ paciente: { primerApellido: 'Ríos' }, profesional: { nombre: expect.any(String) } });
      const proximas = await http().get(`/pacientes/${p.id}/citas`).set(clerk);
      expect(proximas.body.map((x: { id: string }) => x.id)).toEqual([c.id]);
    });
  });

  describe('cancel and no-show', () => {
    it('cancels with a reason and frees the slot', async () => {
      const { body: c } = await asignar({ pacienteId: (await paciente()).id, profesionalId, inicio: slot('10:20') });
      expect((await http().post(`/citas/${c.id as string}/cancelar`).set(clerk).send({ motivo: 'a' })).status).toBe(400);
      const res = await http().post(`/citas/${c.id as string}/cancelar`).set(clerk).send({ motivo: 'El paciente llamó' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ estado: 'cancelada', motivoCancelacion: 'El paciente llamó' });
      expect((await asignar({ pacienteId: (await paciente()).id, profesionalId, inicio: slot('10:20') })).status).toBe(201);
      expect((await http().post(`/citas/${c.id as string}/cancelar`).set(clerk).send({ motivo: 'Otra vez' })).status).toBe(409);
    });

    it('marks a no-show only once the appointment has started', async () => {
      const { body: futura } = await asignar({ pacienteId: (await paciente()).id, profesionalId, inicio: slot('10:40') });
      const pronto = await http().post(`/citas/${futura.id as string}/no-asistio`).set(clerk);
      expect(pronto.status).toBe(409);
      expect(pronto.body.message).toBe('La cita todavía no ha empezado.');

      const p = await paciente();
      const pasada = await ctx.prisma.withSede(sedeId, (tx) =>
        tx.cita.create({ data: { sedeId, pacienteId: p.id, profesionalId, inicio: new Date(Date.now() - 3_600_000), fin: new Date(Date.now() - 2_400_000), asignadaPorId: p.id } }),
      );
      const res = await http().post(`/citas/${pasada.id}/no-asistio`).set(clerk);
      expect(res.status).toBe(200);
      expect(res.body.estado).toBe('no_asistio');
    });
  });

  describe('arrival (S5)', () => {
    async function citaDeHoy(minutos = 60) {
      const p = await paciente();
      const inicio = new Date(Date.now() + minutos * 60_000);
      return ctx.prisma.withSede(sedeId, (tx) =>
        tx.cita.create({ data: { sedeId, pacienteId: p.id, profesionalId, inicio, fin: new Date(inicio.getTime() + 20 * 60_000), tipoAtencion: 'ruta_pym', asignadaPorId: p.id } }),
      );
    }

    it("opens the patient's admission and marks the appointment fulfilled, in one step", async () => {
      const c = await citaDeHoy();
      const res = await http().post(`/citas/${c.id}/llegada`).set(clerk);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ estado: 'cumplida', admisionId: expect.any(String) });
      const adm = await http().get(`/admisiones/${res.body.admisionId as string}`).set(clerk);
      expect(adm.body).toMatchObject({
        estado: 'registrada',
        pacienteId: c.pacienteId,
        cita: { id: c.id, profesionalId, fecha: hoyEnBogota(), tipoAtencion: 'ruta_pym' },
      });
      expect((await http().post(`/citas/${c.id}/llegada`).set(clerk)).status).toBe(409);
    });

    it("only for today's appointments", async () => {
      const { body: futura } = await asignar({ pacienteId: (await paciente()).id, profesionalId, inicio: slot('11:00') });
      const res = await http().post(`/citas/${futura.id as string}/llegada`).set(clerk);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Solo se registra la llegada de citas de hoy.');
    });
  });
});
