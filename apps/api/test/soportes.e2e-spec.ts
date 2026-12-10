import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { hoyEnBogota } from '@rutavital/shared';
import { createTestApp, createUser, grantRole, loginWithMfa, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('admission supports (Fase 2 S9)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;
  let sedeId: string;
  let profesionalId: string;
  let medicoHeaders: Record<string, string>;

  async function login(usuario: string, password: string, sede: string) {
    const { body } = await http().post('/auth/login').send({ usuario, password });
    return { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede };
  }

  let seq = 0;
  async function admision(activar = false) {
    seq += 1;
    const p = await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `SP${Date.now().toString().slice(-8)}${seq}`,
        primerApellido: 'Ruiz',
        primerNombre: 'Sara',
        fechaNacimiento: new Date('1990-01-01T00:00:00Z'),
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
    const { body } = await http().post('/admisiones').set(headers).send({ pacienteId: p.id });
    if (activar) {
      await http()
        .post(`/admisiones/${body.id as string}/activar`)
        .set(headers)
        .send({ tipoAtencion: 'consulta_externa', profesionalId, fechaAtencion: hoyEnBogota() });
    }
    return body.id as string;
  }

  const subir = (admisionId: string, archivo: Buffer, nombre: string, tipo = 'autorizacion', h = headers) =>
    http().post(`/admisiones/${admisionId}/soportes`).set(h).field('tipo', tipo).attach('archivo', archivo, nombre);

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    const admisionista = await createUser(ctx.prisma);
    sedeId = await grantRole(ctx.prisma, admisionista.id, 'admisionista');
    headers = await login(admisionista.usuario, admisionista.password, sedeId);

    const medico = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, medico.id, 'medico', sedeId);
    profesionalId = (await ctx.prisma.profesional.create({ data: { usuarioId: medico.id, registroRethus: `SPM${medico.id.slice(-10)}`, profesion: 'medicina' } })).id;
    medicoHeaders = await loginWithMfa(ctx, medico, sedeId);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('stores a PDF with its SHA-256 and audits the upload', async () => {
    const id = await admision();
    const res = await subir(id, PDF, 'autorizacion.pdf');

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      tipo: 'autorizacion',
      nombreOriginal: 'autorizacion.pdf',
      contentType: 'application/pdf',
      tamanoBytes: PDF.length,
      hashSha256: sha256(PDF),
    });
    const audit = await ctx.prisma.auditoria.findFirstOrThrow({ where: { entidad: 'soporte_admision', entidadId: res.body.id } });
    expect(audit).toMatchObject({ accion: 'crear', sedeId });
  });

  it('lists and downloads the exact bytes, auditing the read', async () => {
    const id = await admision();
    const { body } = await subir(id, PNG, 'carne.png', 'carne');

    const lista = await http().get(`/admisiones/${id}/soportes`).set(headers);
    expect(lista.body.map((s: { id: string }) => s.id)).toEqual([body.id]);

    const archivo = await http()
      .get(`/admisiones/${id}/soportes/${body.id as string}/archivo`)
      .set(headers)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(archivo.status).toBe(200);
    expect(archivo.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(archivo.body as Buffer, PNG)).toBe(0);
    expect(await ctx.prisma.auditoria.count({ where: { accion: 'ver', entidad: 'soporte_admision', entidadId: body.id } })).toBe(1);
  });

  it('is visible to the professional inside the admission (hc.leer)', async () => {
    const id = await admision(true);
    const { body } = await subir(id, PDF, 'orden.pdf', 'orden');
    expect((await http().get(`/admisiones/${id}/soportes`).set(medicoHeaders)).status).toBe(200);
    expect((await http().get(`/admisiones/${id}/soportes/${body.id as string}/archivo`).set(medicoHeaders)).status).toBe(200);
    // Reading does not mean uploading: the professional has no admision.gestionar.
    expect((await subir(id, PDF, 'x.pdf', 'otro', medicoHeaders)).status).toBe(403);
  });

  it('checks the real file type, not the name or the declared type', async () => {
    const id = await admision();
    const res = await http()
      .post(`/admisiones/${id}/soportes`)
      .set(headers)
      .field('tipo', 'orden')
      .attach('archivo', Buffer.from('MZ not a pdf'), { filename: 'orden.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('El archivo debe ser PDF, JPG o PNG.');
  });

  it('validates the type, the presence of the file and the size limit', async () => {
    const id = await admision();
    expect((await subir(id, PDF, 'a.pdf', 'radiografia')).status).toBe(400);
    expect((await http().post(`/admisiones/${id}/soportes`).set(headers).field('tipo', 'orden')).status).toBe(400);
    const grande = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);
    expect((await subir(id, grande, 'grande.pdf')).status).toBe(413);
  });

  it('refuses supports on a cancelled admission', async () => {
    const id = await admision();
    await http().post(`/admisiones/${id}/anular`).set(headers).send({ motivo: 'Duplicada por error' });
    const res = await subir(id, PDF, 'a.pdf');
    expect(res.status).toBe(409);
  });

  it('detects a file altered in storage and refuses to serve it', async () => {
    const id = await admision();
    const { body } = await subir(id, PDF, 'a.pdf');
    const row = await ctx.prisma.withSede(sedeId, (tx) => tx.soporteAdmision.findUniqueOrThrow({ where: { id: body.id } }));
    const s3 = new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION,
      forcePathStyle: true,
      credentials: { accessKeyId: process.env.S3_ACCESS_KEY!, secretAccessKey: process.env.S3_SECRET_KEY! },
    });
    await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: row.claveObjeto, Body: Buffer.from('%PDF-alterado') }));

    const res = await http().get(`/admisiones/${id}/soportes/${body.id as string}/archivo`).set(headers);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('El archivo no coincide con su huella de integridad (SHA-256).');
  });

  it('another sede cannot see the supports', async () => {
    const id = await admision();
    await subir(id, PDF, 'a.pdf');
    const otro = await createUser(ctx.prisma);
    const otraSede = await grantRole(ctx.prisma, otro.id, 'admisionista');
    expect((await http().get(`/admisiones/${id}/soportes`).set(await login(otro.usuario, otro.password, otraSede))).status).toBe(404);
  });

  it('support records are immutable for the API role', async () => {
    const id = await admision();
    await subir(id, PDF, 'a.pdf');
    await expect(ctx.prisma.withSede(sedeId, (tx) => tx.$executeRawUnsafe(`UPDATE soporte_admision SET tipo = 'otro'`))).rejects.toThrow(
      /permission denied/,
    );
    await expect(ctx.prisma.withSede(sedeId, (tx) => tx.$executeRawUnsafe('DELETE FROM soporte_admision'))).rejects.toThrow(
      /permission denied/,
    );
  });
});
