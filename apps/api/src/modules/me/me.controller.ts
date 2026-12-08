import { Controller, Delete, Get, HttpCode, Module, Param } from '@nestjs/common';
import { Auth, AuthContext, AuthenticatedOnly } from '../../common/decorators/auth.decorators';
import { AppError } from '../../common/errors/app-error';
import { ReqMeta, RequestMeta } from '../../common/http/request-meta';
import { UuidPipe } from '../../common/pipes/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Controller('me')
export class MeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Perfil, organização ativa, papel e permissões efetivas. Os frontends usam isto apenas
   * para decidir o que EXIBIR; a autorização real é sempre feita pela API.
   */
  @Get()
  @AuthenticatedOnly()
  async me(@Auth() auth: AuthContext) {
    const { user, organization } = await this.prisma.tenant(auth, async (tx) => ({
      user: await tx.user.findUniqueOrThrow({
        where: { id: auth.userId },
        select: { id: true, name: true, email: true, emailVerifiedAt: true, createdAt: true },
      }),
      organization: await tx.organization.findUniqueOrThrow({
        where: { id: auth.organizationId },
        select: { id: true, name: true, slug: true, timezone: true },
      }),
    }));
    // Lista de organizações para o seletor: consulta do próprio usuário, sem dados de terceiros.
    const memberships = await this.prisma.system((tx) =>
      tx.membership.findMany({
        where: { userId: auth.userId, status: 'ACTIVE', organization: { status: 'ACTIVE' } },
        select: { organization: { select: { id: true, name: true, slug: true } }, role: { select: { key: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return {
      user,
      organization,
      role: auth.role,
      permissions: Object.fromEntries(auth.permissions),
      organizations: memberships.map((m) => ({ ...m.organization, role: m.role.key })),
    };
  }

  @Get('sessions')
  @AuthenticatedOnly()
  async sessions(@Auth() auth: AuthContext) {
    const rows = await this.prisma.tenant(auth, (tx) =>
      tx.session.findMany({
        where: { userId: auth.userId, organizationId: auth.organizationId, revokedAt: null, absoluteExpiresAt: { gt: new Date() } },
        select: { id: true, clientType: true, userAgent: true, createdAt: true, lastUsedAt: true, expiresAt: true },
        orderBy: { lastUsedAt: 'desc' },
      }),
    );
    return { data: rows.map((s) => ({ ...s, current: s.id === auth.sessionId })) };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @AuthenticatedOnly()
  async revokeSession(@Auth() auth: AuthContext, @Param('id', UuidPipe) id: string, @ReqMeta() meta: RequestMeta) {
    await this.prisma.tenant(auth, async (tx) => {
      const result = await tx.session.updateMany({
        where: { id, userId: auth.userId, organizationId: auth.organizationId, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'REVOKED_BY_USER' },
      });
      if (result.count === 0) throw AppError.notFound();
      await this.audit.record(
        tx,
        { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'session.revoked', entityType: 'session', entityId: id },
        meta,
      );
    });
  }
}

@Module({ controllers: [MeController] })
export class MeModule {}
