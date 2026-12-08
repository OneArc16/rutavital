import { Controller, Get } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { RequireAnyPermission, RequirePermissions } from '../src/access/permissions.guard.js';
import { CurrentAuth, type AuthContext } from '../src/auth/decorators.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { assertLeastPrivilege, createPrismaAdapter } from '../src/prisma/prisma.service.js';
import { asOwner, createSede, createTestApp, createUser, grantRole, type TestContext } from './support/app.js';

@Controller('test-access')
class ProbeController {
  @RequirePermissions('hc.leer')
  @Get('clinico')
  clinical(@CurrentAuth() auth: AuthContext) {
    return { sedeId: auth.sedeId };
  }

  @RequirePermissions('usuario.crear', 'rol.gestionar')
  @Get('admin')
  admin() {
    return { ok: true };
  }

  @RequireAnyPermission('hc.leer', 'paciente.crear')
  @Get('cualquiera')
  cualquiera() {
    return { ok: true };
  }

  @RequireAnyPermission('usuario.crear', 'rol.gestionar')
  @Get('cualquiera-admin')
  cualquieraAdmin() {
    return { ok: true };
  }
}

/** Misconfiguration: both forms on one route must fail closed. */
@RequirePermissions('hc.leer')
@Controller('test-access-ambos')
class AmbosController {
  @RequireAnyPermission('hc.leer')
  @Get()
  ambos() {
    return { ok: true };
  }
}

describe('access control (S1, S2)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;

  beforeAll(async () => {
    ctx = await createTestApp({ controllers: [ProbeController, AmbosController] });
    http = () => request(ctx.app.getHttpServer() as App);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  async function tokenFor(...grants: [rol: string, sedeId?: string][]) {
    const user = await createUser(ctx.prisma);
    const sedes: string[] = [];
    for (const [rol, sedeId] of grants) sedes.push(await grantRole(ctx.prisma, user.id, rol, sedeId));
    const { body } = await http().post('/auth/login').send({ usuario: user.usuario, password: user.password });
    return { user, sedes, auth: `Bearer ${body.accessToken as string}` };
  }

  describe('least-privilege database role', () => {
    it('the API is not connected as a superuser or as the table owner', async () => {
      const [row] = await ctx.prisma.$queryRaw<{ rolsuper: boolean; owner: boolean }[]>`
        SELECT r.rolsuper, (t.tableowner = current_user) AS owner
        FROM pg_roles r, pg_tables t
        WHERE r.rolname = current_user AND t.tablename = 'auditoria'`;
      expect(row).toEqual({ rolsuper: false, owner: false });
    });

    it('refuses to start when DATABASE_URL is the owner or a superuser', async () => {
      const owner = new PrismaClient({ adapter: createPrismaAdapter(process.env.TEST_DATABASE_MIGRATION_URL) });
      try {
        await expect(assertLeastPrivilege(owner)).rejects.toThrow(
          'DATABASE_URL must use the least-privilege API role (pnpm db:app-role), not the owner or a superuser',
        );
      } finally {
        await owner.$disconnect();
      }
      await expect(ctx.prisma.onModuleInit()).resolves.toBeUndefined();
    });

    it('cannot physically delete users', async () => {
      const user = await createUser(ctx.prisma);
      await expect(ctx.prisma.$executeRaw`DELETE FROM usuario WHERE id = ${user.id}::uuid`).rejects.toThrow(
        /permission denied/,
      );
    });

    it('cannot rewrite or switch off the audit trail', async () => {
      await expect(ctx.prisma.$executeRawUnsafe(`UPDATE auditoria SET entidad = 'x'`)).rejects.toThrow(
        /permission denied/,
      );
      await expect(ctx.prisma.$executeRawUnsafe('ALTER TABLE auditoria DISABLE TRIGGER ALL')).rejects.toThrow(
        /must be owner/,
      );
    });

    it('can remove a role assignment', async () => {
      const user = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, user.id, 'admisionista');
      await expect(ctx.prisma.usuarioRolSede.deleteMany({ where: { usuarioId: user.id } })).resolves.toEqual({
        count: 1,
      });
    });
  });

  describe('per-sede Row Level Security', () => {
    let sedeA: string;
    let sedeB: string;

    beforeAll(async () => {
      sedeA = await createSede(ctx.prisma);
      sedeB = await createSede(ctx.prisma);
      await asOwner(`
        DROP TABLE IF EXISTS rls_probe;
        CREATE TABLE rls_probe (id serial PRIMARY KEY, sede_id uuid NOT NULL, dato text);
        ALTER TABLE rls_probe ENABLE ROW LEVEL SECURITY;
        CREATE POLICY rls_probe_sede ON rls_probe
          USING (sede_id = app_sede_actual()) WITH CHECK (sede_id = app_sede_actual());
        GRANT SELECT, INSERT ON rls_probe TO rutavital_app;
        GRANT USAGE ON SEQUENCE rls_probe_id_seq TO rutavital_app;`);
      await asOwner('INSERT INTO rls_probe (sede_id, dato) VALUES ($1, $2), ($3, $4)', [sedeA, 'a', sedeB, 'b']);
    });

    afterAll(async () => {
      await asOwner('DROP TABLE IF EXISTS rls_probe');
    });

    it('only sees the rows of the active sede', async () => {
      const rows = await ctx.prisma.withSede(sedeA, (tx) => tx.$queryRaw<{ dato: string }[]>`SELECT dato FROM rls_probe`);
      expect(rows.map((r) => r.dato)).toEqual(['a']);
    });

    it('sees nothing without an active sede (fail closed)', async () => {
      const rows = await ctx.prisma.$queryRaw<unknown[]>`SELECT * FROM rls_probe`;
      expect(rows).toEqual([]);
    });

    it('cannot write rows for another sede', async () => {
      await expect(
        ctx.prisma.withSede(sedeA, (tx) => tx.$executeRaw`INSERT INTO rls_probe (sede_id, dato) VALUES (${sedeB}::uuid, 'x')`),
      ).rejects.toThrow(/row-level security/);
    });

    it('does not leak the sede to the next transaction on the same pool', async () => {
      await ctx.prisma.withSede(sedeA, (tx) => tx.$queryRaw`SELECT 1`);
      const [row] = await ctx.prisma.$queryRaw<{ sede: string | null }[]>`SELECT app_sede_actual()::text AS sede`;
      expect(row.sede).toBeNull();
    });
  });

  describe('permission guard', () => {
    it('requires authentication first', async () => {
      expect((await http().get('/test-access/clinico')).status).toBe(401);
    });

    it('requires an active sede header', async () => {
      const { auth } = await tokenFor(['auditor_medico']);
      const missing = await http().get('/test-access/clinico').set('Authorization', auth);
      expect(missing.status).toBe(400);
      expect(missing.body.message).toBe('Seleccione una sede.');
      const invalid = await http().get('/test-access/clinico').set('Authorization', auth).set('x-sede-id', 'nope');
      expect(invalid.status).toBe(400);
    });

    it('grants a permission the role has in that sede', async () => {
      const { auth, sedes } = await tokenFor(['auditor_medico']);
      const res = await http().get('/test-access/clinico').set('Authorization', auth).set('x-sede-id', sedes[0]);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ sedeId: sedes[0] });
    });

    it('evaluates permissions per sede, not globally', async () => {
      const { auth, sedes } = await tokenFor(['auditor_medico'], ['admisionista']);
      const [clinicalSede, adminSede] = sedes;

      expect((await http().get('/test-access/clinico').set('Authorization', auth).set('x-sede-id', clinicalSede)).status).toBe(200);
      const denied = await http().get('/test-access/clinico').set('Authorization', auth).set('x-sede-id', adminSede);
      expect(denied.status).toBe(403);
      expect(denied.body.message).toBe('No tiene permiso para realizar esta acción.');
    });

    it('admisionista never reaches clinical routes', async () => {
      const { auth, sedes } = await tokenFor(['admisionista']);
      expect((await http().get('/test-access/clinico').set('Authorization', auth).set('x-sede-id', sedes[0])).status).toBe(403);
    });

    it('rejects a sede where the user has no role', async () => {
      const { auth } = await tokenFor(['auditor_medico']);
      const other = await createSede(ctx.prisma);
      const res = await http().get('/test-access/clinico').set('Authorization', auth).set('x-sede-id', other);
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('No tiene acceso a esta sede.');
    });

    it('rejects an inactive sede', async () => {
      const inactive = await createSede(ctx.prisma, { activa: false });
      const { auth } = await tokenFor(['auditor_medico', inactive]);
      expect((await http().get('/test-access/clinico').set('Authorization', auth).set('x-sede-id', inactive)).status).toBe(403);
    });

    it('requires every listed permission', async () => {
      const { auth, sedes } = await tokenFor(['auditor_medico']);
      expect((await http().get('/test-access/admin').set('Authorization', auth).set('x-sede-id', sedes[0])).status).toBe(403);
    });

    it('accepts any one of the listed permissions when the route asks for any', async () => {
      const auditor = await tokenFor(['auditor_medico']);
      const admisionista = await tokenFor(['admisionista']);
      expect((await http().get('/test-access/cualquiera').set('Authorization', auditor.auth).set('x-sede-id', auditor.sedes[0])).status).toBe(200);
      expect(
        (await http().get('/test-access/cualquiera').set('Authorization', admisionista.auth).set('x-sede-id', admisionista.sedes[0])).status,
      ).toBe(200);
      const denied = await http().get('/test-access/cualquiera-admin').set('Authorization', auditor.auth).set('x-sede-id', auditor.sedes[0]);
      expect(denied.status).toBe(403);
    });

    it('fails closed when a route declares both forms', async () => {
      const auditor = await tokenFor(['auditor_medico']);
      expect((await http().get('/test-access-ambos').set('Authorization', auditor.auth).set('x-sede-id', auditor.sedes[0])).status).toBe(403);
    });

    it('lists the user sedes with roles and permissions', async () => {
      const shared = await createSede(ctx.prisma);
      const { auth } = await tokenFor(['auditor_medico', shared], ['admisionista', shared]);
      const res = await http().get('/auth/sedes').set('Authorization', auth);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].sedeId).toBe(shared);
      expect(res.body[0].roles.sort()).toEqual(['admisionista', 'auditor_medico']);
      expect(res.body[0].permisos).toEqual(expect.arrayContaining(['hc.leer', 'paciente.crear']));
    });
  });
});
