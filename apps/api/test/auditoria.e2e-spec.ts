import { Test } from '@nestjs/testing';
import { AuditModule } from '../src/audit/audit.module.js';
import { AuditService } from '../src/audit/audit.service.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asOwner } from './support/app.js';

const APPEND_ONLY = /auditoria is append-only/;

describe('auditoria (S3)', () => {
  let prisma: PrismaService;
  let audit: AuditService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [PrismaModule, AuditModule] }).compile();
    prisma = moduleRef.get(PrismaService);
    audit = moduleRef.get(AuditService);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('records an entry with timestamp, ip and redacted before/after', async () => {
    const entidadId = crypto.randomUUID();
    await audit.record({
      accion: 'editar',
      entidad: 'usuario',
      entidadId,
      antes: { nombres: 'Ana', passwordHash: 'old' },
      despues: { nombres: 'Ana María', passwordHash: 'new' },
      ip: '10.0.0.7',
      userAgent: 'vitest',
    });

    const row = await prisma.auditoria.findFirstOrThrow({ where: { entidadId } });
    expect(row.accion).toBe('editar');
    expect(row.ip).toBe('10.0.0.7');
    expect(row.fecha).toBeInstanceOf(Date);
    expect(row.antes).toEqual({ nombres: 'Ana', passwordHash: '[REDACTED]' });
    expect(row.despues).toEqual({ nombres: 'Ana María', passwordHash: '[REDACTED]' });
  });

  it('records a failed login without a known user', async () => {
    const entidadId = crypto.randomUUID();
    await audit.record({ accion: 'login_fallido', entidad: 'sesion', entidadId, detalle: { usuario: 'nadie' } });

    const row = await prisma.auditoria.findFirstOrThrow({ where: { entidadId } });
    expect(row.usuarioId).toBeNull();
    expect(row.detalle).toEqual({ usuario: 'nadie' });
  });

  describe('append-only at the database level', () => {
    let id: string;

    beforeAll(async () => {
      const row = await prisma.auditoria.create({ data: { accion: 'ver', entidad: 'paciente' } });
      id = row.id;
    });

    it('the API role has no UPDATE, DELETE or TRUNCATE privilege', async () => {
      const denied = /permission denied/;
      await expect(prisma.$executeRaw`UPDATE auditoria SET entidad = 'x' WHERE id = ${id}::uuid`).rejects.toThrow(denied);
      await expect(prisma.$executeRaw`DELETE FROM auditoria WHERE id = ${id}::uuid`).rejects.toThrow(denied);
      await expect(prisma.$executeRawUnsafe('TRUNCATE auditoria')).rejects.toThrow(denied);
    });

    it('the trigger rejects UPDATE even for the table owner', async () => {
      await expect(asOwner(`UPDATE auditoria SET entidad = 'x' WHERE id = $1`, [id])).rejects.toThrow(APPEND_ONLY);
    });

    it('the trigger rejects DELETE even for the table owner', async () => {
      await expect(asOwner('DELETE FROM auditoria WHERE id = $1', [id])).rejects.toThrow(APPEND_ONLY);
    });

    it('the trigger rejects TRUNCATE even for the table owner', async () => {
      await expect(asOwner('TRUNCATE auditoria')).rejects.toThrow(APPEND_ONLY);
    });

    it('keeps the row intact after the rejected statements', async () => {
      const row = await prisma.auditoria.findUniqueOrThrow({ where: { id } });
      expect(row.entidad).toBe('paciente');
    });
  });
});
