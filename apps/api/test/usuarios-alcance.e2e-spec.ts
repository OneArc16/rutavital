import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AuditService } from '../src/audit/audit.service.js';
import { bootstrapAdmin } from '../src/usuarios/bootstrap.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, TEST_MUNICIPIO, type TestContext } from './support/app.js';

/** Regressions from the T9 verifier: privilege boundaries of user administration. */
describe('user administration boundaries (T9 verifier findings)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;
  let sedeId: string;
  let adminId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    const session = await adminSession(ctx);
    ({ headers, sedeId } = session);
    adminId = session.admin.id;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  describe('B1: an administrator only manages accounts of the sedes they administer', () => {
    it('refuses account actions on a user of another sede', async () => {
      const otraSede = await createSede(ctx.prisma);
      const ajeno = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, ajeno.id, 'administrador', otraSede);

      for (const accion of ['restablecer-contrasena', 'restablecer-2fa', 'desactivar', 'activar']) {
        const res = await http().post(`/usuarios/${ajeno.id}/${accion}`).set(headers);
        expect(res.status).toBe(403);
        expect(res.body.message).toBe('No puede administrar usuarios de una sede que no administra.');
      }
      expect((await http().patch(`/usuarios/${ajeno.id}`).set(headers).send({ nombres: 'X' })).status).toBe(403);
      const row = await ctx.prisma.usuario.findUniqueOrThrow({ where: { id: ajeno.id } });
      expect(row).toMatchObject({ activo: true, debeCambiarContrasena: false, nombres: 'Test' });
    });

    it('refuses when the user also works in a sede the administrator does not manage', async () => {
      const otraSede = await createSede(ctx.prisma);
      const mixto = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, mixto.id, 'admisionista', sedeId);
      await grantRole(ctx.prisma, mixto.id, 'admisionista', otraSede);
      expect((await http().post(`/usuarios/${mixto.id}/restablecer-contrasena`).set(headers)).status).toBe(403);
    });

    it('still manages users of its own sede and users without any sede yet', async () => {
      const propio = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, propio.id, 'admisionista', sedeId);
      expect((await http().post(`/usuarios/${propio.id}/restablecer-contrasena`).set(headers)).status).toBe(200);
      const sinSede = await createUser(ctx.prisma);
      expect((await http().post(`/usuarios/${sinSede.id}/restablecer-contrasena`).set(headers)).status).toBe(200);
    });

    it('lists only users of managed sedes and users without a sede', async () => {
      const otraSede = await createSede(ctx.prisma);
      const ajeno = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, ajeno.id, 'admisionista', otraSede);
      const propio = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, propio.id, 'admisionista', sedeId);

      const ids = ((await http().get('/usuarios').set(headers)).body as { id: string }[]).map((u) => u.id);
      expect(ids).toContain(propio.id);
      expect(ids).not.toContain(ajeno.id);
    });
  });

  describe('B2: an administrator cannot assign roles to themselves', () => {
    it('refuses a self-assignment, so no clinical role can be self-granted', async () => {
      const res = await http().post(`/usuarios/${adminId}/asignaciones`).set(headers).send({ rol: 'medico', sedeId });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('No puede aplicar esta acción a su propio usuario.');
      expect(await ctx.prisma.usuarioRolSede.count({ where: { usuarioId: adminId, rol: { codigo: 'medico' } } })).toBe(0);
    });
  });

  describe('administrador keeps the permissions needed to administer', () => {
    it('refuses to strip core permissions from the administrador role', async () => {
      const res = await http().put('/roles/administrador/permisos').set(headers).send({ permisos: [] });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(
        'El rol administrador debe conservar: usuario.crear, usuario.editar, usuario.desactivar, rol.gestionar, hc.acceso_excepcional.',
      );
    });
  });

  describe('2FA follows sensitive permissions, not role names', () => {
    it('requires 2FA for any role that can manage users', async () => {
      const rol = await ctx.prisma.rol.findUniqueOrThrow({ where: { codigo: 'auditor_medico' } });
      const permiso = await ctx.prisma.permiso.findUniqueOrThrow({ where: { codigo: 'usuario.editar' } });
      await ctx.prisma.rolPermiso.create({ data: { rolId: rol.id, permisoId: permiso.id } });
      try {
        const user = await createUser(ctx.prisma);
        await grantRole(ctx.prisma, user.id, 'auditor_medico', sedeId);
        const login = await http().post('/auth/login').send({ usuario: user.usuario, password: user.password });
        expect(login.body.configurar2fa).toBe(true);
      } finally {
        await ctx.prisma.rolPermiso.delete({ where: { rolId_permisoId: { rolId: rol.id, permisoId: permiso.id } } });
      }
    });
  });

  describe('a refused bootstrap changes nothing', () => {
    it('does not restore grants an administrator removed', async () => {
      const rol = await ctx.prisma.rol.findUniqueOrThrow({ where: { codigo: 'admisionista' } });
      const permiso = await ctx.prisma.permiso.findUniqueOrThrow({ where: { codigo: 'caja.recaudar' } });
      await ctx.prisma.rolPermiso.delete({ where: { rolId_permisoId: { rolId: rol.id, permisoId: permiso.id } } });
      try {
        await expect(
          bootstrapAdmin(ctx.prisma, ctx.app.get(AuditService), {
            institucionNit: '900999999-1',
            institucionNombre: 'IPS',
            prestadorReps: 'R',
            sedeNombre: 'S',
            sedeReps: `R-${Date.now()}`,
            municipio: TEST_MUNICIPIO,
            usuario: `boot${Date.now().toString(36)}`,
            email: `boot${Date.now().toString(36)}@ips.test`,
            nombres: 'A',
            apellidos: 'B',
          }),
        ).rejects.toThrow('Ya existe un administrador activo.');
        expect(await ctx.prisma.rolPermiso.count({ where: { rolId: rol.id, permisoId: permiso.id } })).toBe(0);
      } finally {
        await ctx.prisma.rolPermiso.createMany({ data: [{ rolId: rol.id, permisoId: permiso.id }], skipDuplicates: true });
      }
    });
  });
});
