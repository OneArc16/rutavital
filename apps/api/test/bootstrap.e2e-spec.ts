import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AuditService } from '../src/audit/audit.service.js';
import { BootstrapError, bootstrapAdmin } from '../src/usuarios/bootstrap.js';
import { createTestApp, TEST_MUNICIPIO, type TestContext } from './support/app.js';

describe('first administrator bootstrap (T9)', () => {
  let ctx: TestContext;
  let audit: AuditService;
  let activeAdmins: string[];

  const input = (extra: object = {}) => ({
    institucionNit: '900999999-1',
    institucionNombre: 'IPS RutaVital Demo',
    prestadorReps: 'REPS-DEMO-1',
    sedeNombre: 'Sede principal',
    sedeReps: `REPS-SEDE-${Date.now()}`,
    municipio: TEST_MUNICIPIO,
    usuario: `admin${Date.now().toString(36)}`,
    email: `admin${Date.now().toString(36)}@ips.test`,
    nombres: 'Primer',
    apellidos: 'Administrador',
    ...extra,
  });

  beforeAll(async () => {
    ctx = await createTestApp();
    audit = ctx.app.get(AuditService);
    // Other test files create administrators; hide them for this file.
    const admins = await ctx.prisma.usuario.findMany({
      where: { activo: true, asignaciones: { some: { rol: { codigo: 'administrador' } } } },
      select: { id: true },
    });
    activeAdmins = admins.map((a) => a.id);
    await ctx.prisma.usuario.updateMany({ where: { id: { in: activeAdmins } }, data: { activo: false } });
  });

  afterAll(async () => {
    await ctx.prisma.usuario.updateMany({ where: { id: { in: activeAdmins } }, data: { activo: true } });
    await ctx.app.close();
  });

  it('refuses a municipality that is not in DIVIPOLA yet', async () => {
    await expect(bootstrapAdmin(ctx.prisma, audit, input({ municipio: '00000' }))).rejects.toThrow(
      'El municipio 00000 no está en DIVIPOLA. Cargue el catálogo primero: pnpm catalog:import divipola <archivo>.',
    );
  });

  it('creates institution, sede and an administrador who must change the password and enroll 2FA', async () => {
    const data = input();
    const result = await bootstrapAdmin(ctx.prisma, audit, data);
    expect(result.contrasenaTemporal).toMatch(/^.{16,}$/);

    const http = request(ctx.app.getHttpServer() as App);
    const login = await http.post('/auth/login').send({ usuario: data.usuario, password: result.contrasenaTemporal });
    expect(login.status).toBe(200);
    expect(login.body).toMatchObject({ debeCambiarContrasena: true, configurar2fa: true });

    const sedes = await http.get('/auth/sedes').set('Authorization', `Bearer ${login.body.accessToken as string}`);
    expect(sedes.status).toBe(403); // must change the password first
    const row = await ctx.prisma.usuario.findUniqueOrThrow({
      where: { usuario: data.usuario },
      include: { asignaciones: { include: { rol: true, sede: { include: { institucion: true } } } } },
    });
    expect(row.asignaciones[0].rol.codigo).toBe('administrador');
    expect(row.asignaciones[0].sede.institucion.nit).toBe(data.institucionNit);

    const audited = await ctx.prisma.auditoria.findFirstOrThrow({ where: { entidad: 'usuario', entidadId: row.id } });
    expect(audited.detalle).toMatchObject({ origen: 'bootstrap' });
    expect(JSON.stringify(audited)).not.toContain(result.contrasenaTemporal);
  });

  it('refuses to run once an active administrador exists', async () => {
    await expect(bootstrapAdmin(ctx.prisma, audit, input())).rejects.toBeInstanceOf(BootstrapError);
    await expect(bootstrapAdmin(ctx.prisma, audit, input())).rejects.toThrow('Ya existe un administrador activo.');
  });
});
