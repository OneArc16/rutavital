import { hoyEnBogota, MENSAJES_PACIENTE } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

/** Birth date that makes the patient `anios` old today in Bogotá. */
function nacidoHace(anios: number): string {
  const [y, m, d] = hoyEnBogota().split('-');
  return `${Number(y) - anios}-${m}-${d === '29' && m === '02' ? '28' : d}`;
}

let seq = 0;
const nuevoDoc = () => `7${Date.now().toString().slice(-8)}${(seq += 1)}`;

const adulto = () => ({
  tipoDoc: 'CC',
  numDoc: nuevoDoc(),
  primerApellido: 'Pérez',
  segundoApellido: 'Gómez',
  primerNombre: 'Ana',
  segundoNombre: 'María',
  fechaNacimiento: nacidoHace(30),
  sexoBiologico: 'M',
  regimen: 'contributivo',
  tipoAfiliado: 'cotizante',
  rangoIngreso: 'A',
  epsCodigo: TEST_EPS,
  etnia: 'ninguna',
  discapacidad: 'ninguna',
  municipioDivipola: TEST_MUNICIPIO,
  zona: 'U',
  telefono: '3001234567',
  autorizaTratamientoDatos: true,
});

const acompanante = { nombre: 'Luis Pérez', parentesco: 'padre', telefono: '3007654321' };

describe('patients API (S7)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;
  let sedeId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    const user = await createUser(ctx.prisma);
    sedeId = await grantRole(ctx.prisma, user.id, 'admisionista');
    const { body } = await http().post('/auth/login').send({ usuario: user.usuario, password: user.password });
    headers = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const crear = (data: object) => http().post('/pacientes').set(headers).send(data);

  describe('registration', () => {
    it('stores the four names of the Res. 866 annex, the second ones optional', async () => {
      const completo = await crear(adulto());
      expect(completo.status).toBe(201);
      expect(completo.body).toMatchObject({ primerApellido: 'Pérez', segundoApellido: 'Gómez', primerNombre: 'Ana', segundoNombre: 'María' });

      const sinSegundos = await crear({ ...adulto(), segundoApellido: undefined, segundoNombre: undefined });
      expect(sinSegundos.status).toBe(201);
      expect(sinSegundos.body).toMatchObject({ segundoApellido: null, segundoNombre: null });

      const corto = await crear({ ...adulto(), primerNombre: 'J' });
      expect(corto.status).toBe(400);
      expect(JSON.stringify(corto.body.message)).toContain(MENSAJES_PACIENTE.longitudNombre);

      const sinApellido = await http().patch(`/pacientes/${completo.body.id as string}`).set(headers).send({ segundoApellido: null });
      expect(sinApellido.body).toMatchObject({ primerApellido: 'Pérez', segundoApellido: null });
      expect((await http().patch(`/pacientes/${completo.body.id as string}`).set(headers).send({ primerApellido: null })).status).toBe(400);
    });

    it('registers an adult and audits it with the sede', async () => {
      const data = adulto();
      const res = await crear(data);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        tipoDoc: 'CC',
        numDoc: data.numDoc,
        fechaNacimiento: data.fechaNacimiento,
        edad: 30,
        esMenor: false,
        tipoAfiliado: 'cotizante',
        rangoIngreso: 'A',
        eps: { codigo: TEST_EPS, nombre: 'EPS de pruebas' },
        municipio: { codigo: TEST_MUNICIPIO, nombre: 'Leticia' },
        acompanantes: [],
      });
      const audit = await ctx.prisma.auditoria.findFirstOrThrow({ where: { entidad: 'paciente', entidadId: res.body.id } });
      expect(audit).toMatchObject({ accion: 'crear', sedeId });
    });

    it('rejects a second patient with the same document', async () => {
      const data = adulto();
      expect((await crear(data)).status).toBe(201);
      const dup = await crear({ ...data, primerNombre: 'Otra' });
      expect(dup.status).toBe(409);
      expect(dup.body.message).toBe('Ya existe un paciente con ese documento.');
    });

    it('requires a companion for minors and stores it', async () => {
      const menor = { ...adulto(), tipoDoc: 'TI', fechaNacimiento: nacidoHace(10) };
      const sin = await crear(menor);
      expect(sin.status).toBe(400);
      expect(JSON.stringify(sin.body)).toContain(MENSAJES_PACIENTE.acompananteObligatorio);

      const con = await crear({ ...menor, acompanantes: [acompanante] });
      expect(con.status).toBe(201);
      expect(con.body.esMenor).toBe(true);
      expect(con.body.acompanantes).toMatchObject([acompanante]);
    });

    it('requires the data-processing authorization', async () => {
      const res = await crear({ ...adulto(), autorizaTratamientoDatos: false });
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain(MENSAJES_PACIENTE.autorizacionObligatoria);
    });

    it('rejects codes missing from, or inactive in, the official catalogs', async () => {
      const municipio = await crear({ ...adulto(), municipioDivipola: '00000' });
      expect(municipio.status).toBe(400);
      expect(municipio.body.message).toContain('El municipio no existe en DIVIPOLA o no está vigente.');

      await ctx.prisma.catalogoEps.upsert({
        where: { codigo: 'EPSOFF' },
        update: { activo: false },
        create: { codigo: 'EPSOFF', nombre: 'EPS inactiva', activo: false, vigenteDesde: new Date('2020-01-01') },
      });
      const eps = await crear({ ...adulto(), epsCodigo: 'EPSOFF' });
      expect(eps.status).toBe(400);
      expect(eps.body.message).toContain('La EPS no existe o no está vigente.');
    });

    it('needs paciente.crear in the active sede', async () => {
      const auditor = await createUser(ctx.prisma);
      const sede = await grantRole(ctx.prisma, auditor.id, 'auditor_medico');
      const { body } = await http().post('/auth/login').send({ usuario: auditor.usuario, password: auditor.password });
      const res = await http()
        .post('/pacientes')
        .set({ Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede })
        .send(adulto());
      expect(res.status).toBe(403);
    });
  });

  describe('search', () => {
    it('finds a patient by document type and number, and audits the read', async () => {
      const data = adulto();
      const created = await crear(data);

      const res = await http().get('/pacientes').query({ tipoDoc: 'CC', numDoc: data.numDoc }).set(headers);
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(created.body.id);
      expect(await ctx.prisma.auditoria.count({ where: { accion: 'ver', entidadId: created.body.id } })).toBe(1);
    });

    it('answers 404 when the document is not registered', async () => {
      const res = await http().get('/pacientes').query({ tipoDoc: 'CC', numDoc: '000000001' }).set(headers);
      expect(res.status).toBe(404);
    });
  });

  describe('update', () => {
    it('updates contact, EPS and regime, auditing only the changed fields', async () => {
      const created = await crear(adulto());
      const res = await http()
        .patch(`/pacientes/${created.body.id as string}`)
        .set(headers)
        .send({ telefono: '3109998877', regimen: 'no_asegurado', epsCodigo: null });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ telefono: '3109998877', regimen: 'no_asegurado', eps: null });
      const audit = await ctx.prisma.auditoria.findFirstOrThrow({ where: { accion: 'editar', entidadId: created.body.id } });
      expect(audit.antes).toEqual({ telefono: '3001234567', regimen: 'contributivo', epsCodigo: TEST_EPS });
      expect(audit.despues).toEqual({ telefono: '3109998877', regimen: 'no_asegurado', epsCodigo: null });
    });

    it('keeps the EPS rule on update', async () => {
      const created = await crear({ ...adulto(), regimen: 'no_asegurado', epsCodigo: undefined });
      const res = await http().patch(`/pacientes/${created.body.id as string}`).set(headers).send({ regimen: 'subsidiado' });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(MENSAJES_PACIENTE.epsObligatoria);
    });

    it('does not let a correction leave a minor without a companion', async () => {
      const created = await crear(adulto());
      const res = await http()
        .patch(`/pacientes/${created.body.id as string}`)
        .set(headers)
        .send({ fechaNacimiento: nacidoHace(12) });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(MENSAJES_PACIENTE.acompananteObligatorio);
    });

    it('rejects a document already used by another patient', async () => {
      const a = adulto();
      await crear(a);
      const b = await crear(adulto());
      const res = await http().patch(`/pacientes/${b.body.id as string}`).set(headers).send({ numDoc: a.numDoc });
      expect(res.status).toBe(409);
    });
  });

  describe('companions', () => {
    it('adds a companion and deactivates one, but never the last one of a minor', async () => {
      const created = await crear({ ...adulto(), tipoDoc: 'TI', fechaNacimiento: nacidoHace(8), acompanantes: [acompanante] });
      const id = created.body.id as string;
      const [first] = created.body.acompanantes as { id: string }[];

      const lastOne = await http().patch(`/pacientes/${id}/acompanantes/${first.id}/desactivar`).set(headers);
      expect(lastOne.status).toBe(400);

      const added = await http()
        .post(`/pacientes/${id}/acompanantes`)
        .set(headers)
        .send({ nombre: 'Marta Gómez', parentesco: 'madre', telefono: '3011112233' });
      expect(added.status).toBe(201);

      const off = await http().patch(`/pacientes/${id}/acompanantes/${first.id}/desactivar`).set(headers);
      expect(off.status).toBe(200);
      expect(off.body.acompanantes.map((a: { nombre: string }) => a.nombre)).toEqual(['Marta Gómez']);
      expect(await ctx.prisma.acompanante.count({ where: { pacienteId: id } })).toBe(2);
    });
  });
});
