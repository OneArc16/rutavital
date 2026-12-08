import request from 'supertest';
import type { App } from 'supertest/types.js';
import { seedAccess } from '../src/access/seed-access.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, type TestContext } from './support/app.js';

describe('role assignments and role permissions (T9, S2)', () => {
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
    // Other test files expect the default grants.
    await seedAccess(ctx.prisma);
    await ctx.app.close();
  });

  async function loggedIn(rol: string, sede = sedeId) {
    const user = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, user.id, rol, sede);
    const { body } = await http().post('/auth/login').send({ usuario: user.usuario, password: user.password });
    return { user, auth: `Bearer ${body.accessToken as string}` };
  }

  const me = (auth: string) => http().get('/auth/me').set('Authorization', auth);

  describe('assignments', () => {
    it('adds a role in a managed sede and closes the user sessions', async () => {
      const { user, auth } = await loggedIn('admisionista');
      const res = await http().post(`/usuarios/${user.id}/asignaciones`).set(headers).send({ rol: 'auditor_medico', sedeId });

      expect(res.status).toBe(201);
      expect(res.body.asignaciones.map((a: { rol: string }) => a.rol).sort()).toEqual(['admisionista', 'auditor_medico']);
      expect((await me(auth)).status).toBe(401);
    });

    it('rejects a duplicate assignment and a sede the administrator does not manage', async () => {
      const { user } = await loggedIn('admisionista');
      expect(
        (await http().post(`/usuarios/${user.id}/asignaciones`).set(headers).send({ rol: 'admisionista', sedeId })).status,
      ).toBe(409);
      const otra = await createSede(ctx.prisma);
      const res = await http().post(`/usuarios/${user.id}/asignaciones`).set(headers).send({ rol: 'admisionista', sedeId: otra });
      expect(res.status).toBe(403);
    });

    it('removes a role and closes the user sessions', async () => {
      const { user, auth } = await loggedIn('admisionista');
      const res = await http()
        .post(`/usuarios/${user.id}/asignaciones/retirar`)
        .set(headers)
        .send({ rol: 'admisionista', sedeId });
      expect(res.status).toBe(200);
      expect(res.body.asignaciones).toEqual([]);
      expect((await me(auth)).status).toBe(401);
      const audit = await ctx.prisma.auditoria.findMany({ where: { entidadId: user.id, accion: 'revocacion' } });
      expect(audit.map((a) => (a.detalle as { motivo: string }).motivo)).toContain('cambio_rol_sede');
    });

    it('never leaves the institution without an active administrator', async () => {
      const others = await ctx.prisma.usuario.findMany({
        where: { asignaciones: { some: { rol: { codigo: 'administrador' } } }, activo: true },
        select: { id: true },
      });
      const self = await me(headers.Authorization);
      // Leave the current administrator as the only active one.
      await ctx.prisma.usuario.updateMany({
        where: { id: { in: others.map((o) => o.id).filter((id) => id !== self.body.id) } },
        data: { activo: false },
      });
      try {
        const res = await http()
          .post(`/usuarios/${self.body.id as string}/asignaciones/retirar`)
          .set(headers)
          .send({ rol: 'administrador', sedeId });
        expect(res.status).toBe(409);
        expect(res.body.message).toBe('Debe quedar al menos un administrador activo.');
      } finally {
        await ctx.prisma.usuario.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { activo: true } });
      }
    });

    it('does not deactivate the last active administrator', async () => {
      const target = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, target.id, 'administrador', sedeId);
      const admins = await ctx.prisma.usuario.findMany({
        where: { asignaciones: { some: { rol: { codigo: 'administrador' } } }, activo: true },
        select: { id: true },
      });
      // A non-admin with usuario.desactivar (custom grant) tries to remove the last admin.
      const { user: operator, auth } = await loggedIn('admisionista');
      const rol = await ctx.prisma.rol.findUniqueOrThrow({ where: { codigo: 'admisionista' } });
      const permiso = await ctx.prisma.permiso.findUniqueOrThrow({ where: { codigo: 'usuario.desactivar' } });
      await ctx.prisma.rolPermiso.create({ data: { rolId: rol.id, permisoId: permiso.id } });
      await ctx.prisma.usuario.updateMany({
        where: { id: { in: admins.map((a) => a.id).filter((id) => id !== target.id) } },
        data: { activo: false },
      });
      try {
        const res = await http()
          .post(`/usuarios/${target.id}/desactivar`)
          .set({ Authorization: auth, 'x-sede-id': sedeId });
        expect(res.status).toBe(409);
      } finally {
        await ctx.prisma.usuario.updateMany({ where: { id: { in: admins.map((a) => a.id) } }, data: { activo: true } });
        await ctx.prisma.rolPermiso.delete({ where: { rolId_permisoId: { rolId: rol.id, permisoId: permiso.id } } });
        void operator;
      }
    });
  });

  describe('role permissions', () => {
    it('lists roles with their permissions', async () => {
      const res = await http().get('/roles').set(headers);
      expect(res.status).toBe(200);
      const auditor = res.body.find((r: { codigo: string }) => r.codigo === 'auditor_medico');
      expect(auditor.permisos).toEqual(expect.arrayContaining(['hc.leer', 'auditoria.leer']));
    });

    it('replaces the permissions of a role and closes the sessions of its users', async () => {
      const { auth } = await loggedIn('auditor_medico');
      const res = await http()
        .put('/roles/auditor_medico/permisos')
        .set(headers)
        .send({ permisos: ['hc.leer', 'auditoria.leer', 'paciente.leer'] });

      expect(res.status).toBe(200);
      expect(res.body.permisos.sort()).toEqual(['auditoria.leer', 'hc.leer', 'paciente.leer']);
      expect((await me(auth)).status).toBe(401);
    });

    it('never gives clinical permissions to administrador or admisionista', async () => {
      for (const rol of ['administrador', 'admisionista']) {
        const res = await http().put(`/roles/${rol}/permisos`).set(headers).send({ permisos: ['paciente.leer', 'hc.leer'] });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe(`El rol ${rol} no puede recibir permisos clínicos.`);
      }
      const admin = await ctx.prisma.rolPermiso.count({
        where: { rol: { codigo: 'administrador' }, permiso: { codigo: { startsWith: 'hc.' }, NOT: { codigo: 'hc.acceso_excepcional' } } },
      });
      expect(admin).toBe(0);
    });

    it('rejects unknown permissions and roles', async () => {
      expect((await http().put('/roles/auditor_medico/permisos').set(headers).send({ permisos: ['todo.poder'] })).status).toBe(400);
      expect((await http().put('/roles/inventado/permisos').set(headers).send({ permisos: [] })).status).toBe(404);
    });
  });
});
