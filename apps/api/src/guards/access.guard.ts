import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey, PermissionScope } from '@anota/domain';
import type { Request } from 'express';
import {
  AUTHENTICATED_ONLY,
  AuthContext,
  IS_PUBLIC,
  REQUIRED_PERMISSION,
} from '../common/decorators/auth.decorators';
import { AppError } from '../common/errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { TokenService } from '../modules/auth/token.service';

/**
 * Guard global. Ordem: rota pública? → token válido → sessão/membership ativos e versão de
 * permissões atual (consulta ao banco, com RLS) → permissão exigida pela rota.
 * Rotas sem @Public, @AuthenticatedOnly ou @RequirePermission são NEGADAS (deny-by-default).
 */
@Injectable()
export class AccessGuard implements CanActivate {
  private readonly logger = new Logger(AccessGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw AppError.unauthenticated();
    const claims = await this.tokens.verifyAccess(header.slice(7).trim());

    const auth = await this.prisma.tenant({ organizationId: claims.org, userId: claims.sub }, async (tx) => {
      const session = await tx.session.findUnique({
        where: { id: claims.sid },
        include: {
          organization: { select: { status: true } },
          user: { select: { status: true } },
          membership: {
            include: { role: { include: { permissions: { include: { permission: true } } } } },
          },
        },
      });
      if (!session || session.userId !== claims.sub || session.organizationId !== claims.org) {
        throw AppError.unauthenticated();
      }
      if (session.revokedAt) throw AppError.unauthenticated('SESSION_REVOKED');
      if (session.absoluteExpiresAt <= new Date()) throw AppError.unauthenticated('SESSION_EXPIRED');

      const { membership } = session;
      if (membership.id !== claims.mid || membership.status !== 'ACTIVE') throw AppError.unauthenticated('SESSION_REVOKED');
      if (session.user.status !== 'ACTIVE') throw AppError.unauthenticated('SESSION_REVOKED');
      if (session.organization.status !== 'ACTIVE') throw new AppError(403, 'ORGANIZATION_INACTIVE');
      // Papel ou status mudou após a emissão do token: força refresh para obter o papel atual.
      if (membership.permissionVersion !== claims.ver) throw AppError.unauthenticated('SESSION_EXPIRED');

      const permissions = new Map<PermissionKey, PermissionScope>(
        membership.role.permissions.map((rp) => [rp.permission.key as PermissionKey, rp.scope]),
      );
      const ctx: AuthContext = {
        userId: claims.sub,
        organizationId: claims.org,
        membershipId: membership.id,
        sessionId: session.id,
        role: membership.role.key,
        permissions,
      };
      return ctx;
    });
    req.auth = auth;

    const required = this.reflector.getAllAndOverride<PermissionKey | undefined>(REQUIRED_PERMISSION, targets);
    if (required) {
      if (!auth.permissions.has(required)) throw AppError.forbidden();
      return true;
    }
    if (this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY, targets)) return true;

    this.logger.error(`Rota sem política de acesso declarada: ${req.method} ${req.route?.path ?? req.path}`);
    throw AppError.forbidden();
  }
}
