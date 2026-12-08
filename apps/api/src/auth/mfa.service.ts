import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { generateSecret, generateURI, verify } from 'otplib';
import { MFA_REQUIRED_PERMISSIONS } from '../access/role-permissions.js';
import { AuditService } from '../audit/audit.service.js';
import type { Usuario } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MESSAGES } from './auth.constants.js';
import { SecretBox } from './secret-box.js';
import type { RequestMeta } from './session.service.js';

const ISSUER = 'RutaVital';
/** Accept the previous and next 30-second step to absorb clock drift. */
const EPOCH_TOLERANCE_SECONDS = 30;

/** TOTP second factor (S5). */
@Injectable()
export class MfaService {
  private readonly box = new SecretBox(process.env.TOTP_ENCRYPTION_KEY);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Required for administrators, for anyone allowed to sign clinical records,
   * and for any role holding a sensitive permission (managing users or roles,
   * exceptional clinical access), in any sede.
   */
  async isRequired(usuarioId: string): Promise<boolean> {
    const count = await this.prisma.usuarioRolSede.count({
      where: {
        usuarioId,
        rol: {
          OR: [
            { codigo: 'administrador' },
            { permisos: { some: { permiso: { codigo: { in: [...MFA_REQUIRED_PERMISSIONS] } } } } },
          ],
        },
      },
    });
    return count > 0;
  }

  async startSetup(usuarioId: string, meta: RequestMeta): Promise<{ secret: string; otpauthUri: string }> {
    const user = await this.prisma.usuario.findUniqueOrThrow({ where: { id: usuarioId } });
    if (user.totpActivo) throw new ConflictException(MESSAGES.mfaAlreadyActive);

    const secret = generateSecret();
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { totpSecretCifrado: this.box.seal(secret), totpUltimoPaso: null },
    });
    await this.audit.record({
      accion: 'editar',
      entidad: 'usuario',
      entidadId: usuarioId,
      usuarioId,
      detalle: { cambio: '2fa_configuracion_iniciada' },
      ...meta,
    });
    return { secret, otpauthUri: generateURI({ issuer: ISSUER, label: user.usuario, secret }) };
  }

  /** Activates 2FA after the user proves the authenticator app works. */
  async confirmSetup(usuarioId: string, codigo: string, meta: RequestMeta): Promise<void> {
    const user = await this.prisma.usuario.findUniqueOrThrow({ where: { id: usuarioId } });
    if (user.totpActivo) throw new ConflictException(MESSAGES.mfaAlreadyActive);
    if (!user.totpSecretCifrado) throw new BadRequestException(MESSAGES.mfaSetupNotStarted);
    if (!(await this.consume(user, codigo))) throw new BadRequestException(MESSAGES.mfaInvalid);

    await this.prisma.usuario.update({ where: { id: usuarioId }, data: { totpActivo: true } });
    await this.audit.record({
      accion: 'editar',
      entidad: 'usuario',
      entidadId: usuarioId,
      usuarioId,
      detalle: { cambio: '2fa_activado' },
      ...meta,
    });
  }

  /** Verifies a login code for a user with 2FA active. Each code works once. */
  async verifyLogin(user: Usuario, codigo: string): Promise<boolean> {
    if (!user.totpActivo || !user.totpSecretCifrado) return false;
    return this.consume(user, codigo);
  }

  /**
   * Checks the code and atomically records its time step, so the same code
   * (or an older one) cannot be replayed, even by two concurrent requests.
   */
  private async consume(user: Usuario, codigo: string): Promise<boolean> {
    const secret = this.box.open(user.totpSecretCifrado!);
    const result = await verify({
      secret,
      token: codigo,
      epochTolerance: EPOCH_TOLERANCE_SECONDS,
      afterTimeStep: user.totpUltimoPaso ?? undefined,
    });
    if (!result.valid || !('timeStep' in result)) return false;

    const claimed = await this.prisma.usuario.updateMany({
      where: {
        id: user.id,
        OR: [{ totpUltimoPaso: null }, { totpUltimoPaso: { lt: result.timeStep } }],
      },
      data: { totpUltimoPaso: result.timeStep },
    });
    return claimed.count === 1;
  }
}
