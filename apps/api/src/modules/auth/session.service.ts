import { Inject, Injectable } from '@nestjs/common';
import type { RoleKey } from '@anota/domain';
import { ENV, Env } from '../../config/env';
import { hmacIp, randomToken, sha256 } from '../../common/crypto';
import { AppError } from '../../common/errors/app-error';
import type { RequestMeta } from '../../common/http/request-meta';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { TokenService } from './token.service';

const DAY_MS = 86_400_000;

export interface IssuedTokens {
  sessionId: string;
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export interface SessionSubject {
  userId: string;
  organizationId: string;
  membershipId: string;
  role: RoleKey;
  permissionVersion: number;
}

@Injectable()
export class SessionService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

  /** Cria uma sessão (família de refresh tokens) e emite o primeiro par de tokens. */
  async create(tx: Tx, subject: SessionSubject, meta: RequestMeta): Promise<IssuedTokens> {
    const now = Date.now();
    const absoluteExpiresAt = new Date(now + this.env.SESSION_ABSOLUTE_TTL_DAYS * DAY_MS);
    const expiresAt = new Date(Math.min(now + this.env.REFRESH_TOKEN_TTL_DAYS * DAY_MS, absoluteExpiresAt.getTime()));
    const refreshToken = randomToken();

    const session = await tx.session.create({
      data: {
        organizationId: subject.organizationId,
        userId: subject.userId,
        membershipId: subject.membershipId,
        clientType: meta.clientType,
        userAgent: meta.userAgent,
        ipHash: hmacIp(meta.ip, this.env.IP_HASH_SECRET),
        expiresAt,
        absoluteExpiresAt,
        refreshTokens: { create: { tokenHash: sha256(refreshToken) } },
      },
    });

    const access = await this.tokens.signAccess({
      sub: subject.userId,
      org: subject.organizationId,
      mid: subject.membershipId,
      sid: session.id,
      role: subject.role,
      ver: subject.permissionVersion,
    });

    return {
      sessionId: session.id,
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken,
      refreshTokenExpiresAt: expiresAt,
    };
  }

  /**
   * Rotaciona o refresh token. Reuso de um token já rotacionado revoga a sessão inteira
   * (indício de roubo do token) e gera alerta de segurança.
   */
  async rotate(rawRefreshToken: string, meta: RequestMeta): Promise<IssuedTokens & { userId: string; organizationId: string }> {
    const now = new Date();
    const outcome = await this.prisma.system(async (tx) => {
      const current = await tx.refreshToken.findUnique({
        where: { tokenHash: sha256(rawRefreshToken) },
        include: {
          session: {
            include: { membership: { include: { role: true, organization: true, user: true } } },
          },
        },
      });
      if (!current) return { kind: 'invalid' as const };

      const session = current.session;
      if (session.revokedAt) return { kind: 'revoked' as const };

      const claimed = await tx.refreshToken.updateMany({
        where: { id: current.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count === 0) {
        await this.revokeInTx(tx, session.id, 'REFRESH_TOKEN_REUSE');
        await this.audit.record(
          tx,
          {
            organizationId: session.organizationId,
            actorUserId: session.userId,
            action: 'auth.refresh_token_reuse_detected',
            entityType: 'session',
            entityId: session.id,
          },
          meta,
        );
        return { kind: 'reuse' as const, email: session.membership.user.email };
      }

      if (session.expiresAt <= now || session.absoluteExpiresAt <= now) {
        await this.revokeInTx(tx, session.id, 'EXPIRED');
        return { kind: 'expired' as const };
      }

      const { membership } = session;
      if (
        membership.status !== 'ACTIVE' ||
        membership.organization.status !== 'ACTIVE' ||
        membership.user.status !== 'ACTIVE'
      ) {
        await this.revokeInTx(tx, session.id, 'ACCESS_REVOKED');
        return { kind: 'revoked' as const };
      }

      const refreshToken = randomToken();
      const expiresAt = new Date(
        Math.min(now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * DAY_MS, session.absoluteExpiresAt.getTime()),
      );
      await tx.refreshToken.create({ data: { sessionId: session.id, tokenHash: sha256(refreshToken) } });
      await tx.session.update({
        where: { id: session.id },
        data: { expiresAt, lastUsedAt: now, ipHash: hmacIp(meta.ip, this.env.IP_HASH_SECRET) },
      });

      const access = await this.tokens.signAccess({
        sub: session.userId,
        org: session.organizationId,
        mid: membership.id,
        sid: session.id,
        role: membership.role.key,
        ver: membership.permissionVersion,
      });

      return {
        kind: 'ok' as const,
        tokens: {
          sessionId: session.id,
          userId: session.userId,
          organizationId: session.organizationId,
          accessToken: access.token,
          accessTokenExpiresAt: access.expiresAt,
          refreshToken,
          refreshTokenExpiresAt: expiresAt,
        },
      };
    });

    switch (outcome.kind) {
      case 'ok':
        return outcome.tokens;
      case 'reuse':
        void this.email.securityAlert(
          outcome.email,
          'Detectamos o reuso de uma credencial de sessão já utilizada, o que pode indicar acesso indevido.',
        );
        throw AppError.unauthenticated('TOKEN_REUSE_DETECTED');
      case 'expired':
        throw AppError.unauthenticated('SESSION_EXPIRED');
      case 'revoked':
        throw AppError.unauthenticated('SESSION_REVOKED');
      default:
        throw AppError.unauthenticated('SESSION_EXPIRED');
    }
  }

  async revokeInTx(tx: Tx, sessionId: string, reason: string): Promise<void> {
    await tx.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
  }

  /** Revoga todas as sessões do usuário em todas as organizações (usa o papel de sistema). */
  async revokeAllForUser(tx: Tx, userId: string, reason: string, exceptSessionId?: string): Promise<number> {
    const result = await tx.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    return result.count;
  }
}
