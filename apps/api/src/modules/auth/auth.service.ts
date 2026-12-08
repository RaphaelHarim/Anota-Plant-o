import { Inject, Injectable } from '@nestjs/common';
import type { LoginInput, RoleKey } from '@anota/domain';
import { ENV, Env } from '../../config/env';
import { hmacIp, randomToken, sha256 } from '../../common/crypto';
import { AppError } from '../../common/errors/app-error';
import type { AuthContext } from '../../common/decorators/auth.decorators';
import type { RequestMeta } from '../../common/http/request-meta';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { RATE_LIMITS, RateLimitService } from '../rate-limit/rate-limit.service';
import { PasswordService } from './password.service';
import { IssuedTokens, SessionService } from './session.service';
import { TokenService } from './token.service';

export interface AuthenticatedResult {
  status: 'AUTHENTICATED';
  tokens: IssuedTokens;
  user: { id: string; name: string; email: string };
  organization: { id: string; name: string; slug: string };
  role: RoleKey;
}

export interface SelectionRequiredResult {
  status: 'ORGANIZATION_SELECTION_REQUIRED';
  selectionToken: string;
  organizations: Array<{ id: string; name: string; slug: string; role: RoleKey }>;
}

const activeMembershipInclude = {
  organization: true,
  role: true,
} as const;

@Injectable()
export class AuthService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    private readonly rateLimit: RateLimitService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

  async login(input: LoginInput, meta: RequestMeta): Promise<AuthenticatedResult | SelectionRequiredResult> {
    const ipKey = hmacIp(meta.ip, this.env.IP_HASH_SECRET) ?? 'unknown';
    await this.rateLimit.consume(RATE_LIMITS.loginPerIp, ipKey);
    await this.rateLimit.consume(RATE_LIMITS.loginPerAccount, sha256(input.email));

    const user = await this.prisma.system((tx) =>
      tx.user.findUnique({
        where: { email: input.email },
        include: {
          memberships: {
            where: { status: 'ACTIVE', organization: { status: 'ACTIVE' } },
            include: activeMembershipInclude,
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
    );

    if (!user) {
      await this.passwords.verifyDummy(input.password);
      throw new AppError(401, 'INVALID_CREDENTIALS');
    }

    const valid = await this.passwords.verify(user.passwordHash, input.password);
    if (!valid || user.status !== 'ACTIVE') {
      await this.prisma.system((tx) =>
        this.audit.record(
          tx,
          { organizationId: null, actorUserId: user.id, action: 'auth.login_failed', entityType: 'user', entityId: user.id },
          meta,
        ),
      );
      throw new AppError(401, 'INVALID_CREDENTIALS');
    }

    await this.rateLimit.reset(RATE_LIMITS.loginPerAccount, sha256(input.email));

    if (user.memberships.length === 0) {
      throw new AppError(403, 'NO_ACTIVE_MEMBERSHIP', 'Seu acesso não está ativo em nenhuma organização');
    }

    if (user.memberships.length > 1) {
      return {
        status: 'ORGANIZATION_SELECTION_REQUIRED',
        selectionToken: await this.tokens.signSelection(user.id),
        organizations: user.memberships.map((m) => ({
          id: m.organization.id,
          name: m.organization.name,
          slug: m.organization.slug,
          role: m.role.key,
        })),
      };
    }

    return this.startSession(user.id, user.memberships[0]!.organizationId, meta, 'auth.login');
  }

  async selectOrganization(selectionToken: string, organizationId: string, meta: RequestMeta): Promise<AuthenticatedResult> {
    const userId = await this.tokens.verifySelection(selectionToken);
    return this.startSession(userId, organizationId, meta, 'auth.login');
  }

  async switchOrganization(auth: AuthContext, organizationId: string, meta: RequestMeta): Promise<AuthenticatedResult> {
    if (organizationId === auth.organizationId) throw AppError.conflict('Esta já é a organização ativa');
    const result = await this.startSession(auth.userId, organizationId, meta, 'auth.switch_organization');
    await this.prisma.system((tx) => this.sessions.revokeInTx(tx, auth.sessionId, 'SWITCHED_ORGANIZATION'));
    return result;
  }

  /** Cria sessão para um usuário em uma organização onde ele tem acesso ativo. */
  async startSession(userId: string, organizationId: string, meta: RequestMeta, action: string, tx?: Tx): Promise<AuthenticatedResult> {
    const run = async (t: Tx): Promise<AuthenticatedResult> => {
      const membership = await t.membership.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        include: { ...activeMembershipInclude, user: true },
      });
      if (!membership || membership.status !== 'ACTIVE' || membership.user.status !== 'ACTIVE') {
        throw new AppError(403, 'NO_ACTIVE_MEMBERSHIP', 'Sem acesso ativo a esta organização');
      }
      if (membership.organization.status !== 'ACTIVE') throw new AppError(403, 'ORGANIZATION_INACTIVE');

      const tokens = await this.sessions.create(
        t,
        {
          userId,
          organizationId,
          membershipId: membership.id,
          role: membership.role.key,
          permissionVersion: membership.permissionVersion,
        },
        meta,
      );
      await t.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
      await this.audit.record(
        t,
        { organizationId, actorUserId: userId, action, entityType: 'session', entityId: tokens.sessionId, metadata: { clientType: meta.clientType } },
        meta,
      );
      return {
        status: 'AUTHENTICATED',
        tokens,
        user: { id: membership.user.id, name: membership.user.name, email: membership.user.email },
        organization: { id: membership.organization.id, name: membership.organization.name, slug: membership.organization.slug },
        role: membership.role.key,
      };
    };
    return tx ? run(tx) : this.prisma.system(run);
  }

  async refresh(rawRefreshToken: string, meta: RequestMeta) {
    await this.rateLimit.consume(RATE_LIMITS.refresh, sha256(rawRefreshToken));
    return this.sessions.rotate(rawRefreshToken, meta);
  }

  async logout(auth: AuthContext, meta: RequestMeta): Promise<void> {
    await this.prisma.system(async (tx) => {
      await this.sessions.revokeInTx(tx, auth.sessionId, 'LOGOUT');
      await this.audit.record(
        tx,
        { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'auth.logout', entityType: 'session', entityId: auth.sessionId },
        meta,
      );
    });
  }

  async logoutAll(auth: AuthContext, meta: RequestMeta): Promise<{ revoked: number }> {
    return this.prisma.system(async (tx) => {
      const revoked = await this.sessions.revokeAllForUser(tx, auth.userId, 'LOGOUT_ALL');
      await this.audit.record(
        tx,
        { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'auth.logout_all', metadata: { revoked } },
        meta,
      );
      return { revoked };
    });
  }

  /** Sempre conclui sem revelar se o e-mail existe. */
  async forgotPassword(email: string, meta: RequestMeta): Promise<void> {
    await this.rateLimit.consume(RATE_LIMITS.passwordForgot, hmacIp(meta.ip, this.env.IP_HASH_SECRET) ?? 'unknown');
    await this.rateLimit.consume(RATE_LIMITS.passwordForgot, sha256(email));

    const token = randomToken();
    const user = await this.prisma.system(async (tx) => {
      const found = await tx.user.findUnique({ where: { email } });
      if (!found || found.status !== 'ACTIVE') return null;
      // Invalida pedidos anteriores ainda não usados.
      await tx.passwordReset.updateMany({ where: { userId: found.id, usedAt: null }, data: { usedAt: new Date() } });
      await tx.passwordReset.create({
        data: {
          userId: found.id,
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + this.env.PASSWORD_RESET_TTL_MINUTES * 60_000),
        },
      });
      await this.audit.record(tx, { organizationId: null, actorUserId: found.id, action: 'auth.password_reset_requested', entityType: 'user', entityId: found.id }, meta);
      return found;
    });

    if (user) {
      void this.email.passwordReset(user.email, {
        url: `${this.env.WEB_APP_URL}/redefinir-senha?token=${encodeURIComponent(token)}`,
        ttlMinutes: this.env.PASSWORD_RESET_TTL_MINUTES,
      });
    }
  }

  async resetPassword(token: string, newPassword: string, meta: RequestMeta): Promise<void> {
    await this.rateLimit.consume(RATE_LIMITS.tokenRedeem, hmacIp(meta.ip, this.env.IP_HASH_SECRET) ?? 'unknown');

    const email = await this.prisma.system(async (tx) => {
      const reset = await tx.passwordReset.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
      if (!reset || reset.usedAt || reset.expiresAt <= new Date() || reset.user.status !== 'ACTIVE') {
        throw new AppError(400, 'TOKEN_INVALID', 'Link de redefinição inválido ou expirado');
      }
      this.passwords.assertPolicy(newPassword, { email: reset.user.email, name: reset.user.name });

      const claimed = await tx.passwordReset.updateMany({ where: { id: reset.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count === 0) throw new AppError(400, 'TOKEN_INVALID', 'Link de redefinição inválido ou expirado');

      await tx.user.update({ where: { id: reset.userId }, data: { passwordHash: await this.passwords.hash(newPassword) } });
      const revoked = await this.sessions.revokeAllForUser(tx, reset.userId, 'PASSWORD_RESET');
      await this.audit.record(
        tx,
        { organizationId: null, actorUserId: reset.userId, action: 'auth.password_reset', entityType: 'user', entityId: reset.userId, metadata: { revokedSessions: revoked } },
        meta,
      );
      return reset.user.email;
    });

    void this.email.passwordChanged(email);
  }
}
