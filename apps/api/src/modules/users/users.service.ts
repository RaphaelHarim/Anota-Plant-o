import { Injectable } from '@nestjs/common';
import type { UpdateMembershipInput } from '@anota/domain';
import type { AuthContext } from '../../common/decorators/auth.decorators';
import { AppError } from '../../common/errors/app-error';
import type { RequestMeta } from '../../common/http/request-meta';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const memberSelect = {
  id: true,
  status: true,
  createdAt: true,
  role: { select: { key: true } },
  user: { select: { id: true, name: true, email: true, status: true, lastLoginAt: true } },
} as const;

type MemberRow = {
  id: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: Date;
  role: { key: string };
  user: { id: string; name: string; email: string; status: string; lastLoginAt: Date | null };
};

const serialize = (m: MemberRow) => ({
  membershipId: m.id,
  status: m.status,
  role: m.role.key,
  joinedAt: m.createdAt.toISOString(),
  user: { ...m.user, lastLoginAt: m.user.lastLoginAt?.toISOString() ?? null },
});

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext) {
    // Escopo OWN (perfil Cliente): apenas membros do próprio grupo.
    const scope = auth.permissions.get('user.read');
    const rows = await this.prisma.tenant(auth, (tx) =>
      tx.membership.findMany({
        where: {
          organizationId: auth.organizationId,
          ...(scope === 'OWN' ? { role: { key: auth.role } } : {}),
        },
        select: memberSelect,
        orderBy: { createdAt: 'asc' },
      }),
    );
    return { data: rows.map(serialize) };
  }

  async update(auth: AuthContext, membershipId: string, input: UpdateMembershipInput, meta: RequestMeta) {
    if (membershipId === auth.membershipId) throw new AppError(403, 'CANNOT_MODIFY_SELF');
    const canManageAdmins = auth.permissions.has('user.manage_admins');

    return this.prisma.tenant(auth, async (tx) => {
      const target = await tx.membership.findFirst({
        where: { id: membershipId, organizationId: auth.organizationId },
        select: memberSelect,
      });
      if (!target) throw AppError.notFound();

      const touchesAdmin = target.role.key === 'ADMIN' || input.role === 'ADMIN';
      if (touchesAdmin && !canManageAdmins) throw AppError.forbidden('Somente administradores gerenciam administradores');

      const removesAdmin =
        target.role.key === 'ADMIN' &&
        target.status === 'ACTIVE' &&
        ((input.role !== undefined && input.role !== 'ADMIN') || input.status === 'SUSPENDED');
      if (removesAdmin) {
        const activeAdmins = await tx.membership.count({
          where: { organizationId: auth.organizationId, status: 'ACTIVE', role: { key: 'ADMIN' } },
        });
        if (activeAdmins <= 1) throw new AppError(409, 'LAST_ADMIN');
      }

      const role = input.role ? await tx.role.findUniqueOrThrow({ where: { key: input.role } }) : null;
      const updated = await tx.membership.update({
        where: { id: membershipId },
        data: {
          ...(role ? { roleId: role.id } : {}),
          ...(input.status ? { status: input.status } : {}),
          permissionVersion: { increment: 1 },
        },
        select: memberSelect,
      });

      if (input.status === 'SUSPENDED') {
        await tx.session.updateMany({
          where: { membershipId, organizationId: auth.organizationId, revokedAt: null },
          data: { revokedAt: new Date(), revokeReason: 'MEMBERSHIP_SUSPENDED' },
        });
      }

      await this.audit.record(
        tx,
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'membership.updated',
          entityType: 'membership',
          entityId: membershipId,
          before: { role: target.role.key, status: target.status },
          after: { role: updated.role.key, status: updated.status },
        },
        meta,
      );
      return serialize(updated);
    });
  }

  async revokeSessions(auth: AuthContext, membershipId: string, meta: RequestMeta) {
    return this.prisma.tenant(auth, async (tx) => {
      const target = await tx.membership.findFirst({
        where: { id: membershipId, organizationId: auth.organizationId },
        select: { id: true },
      });
      if (!target) throw AppError.notFound();
      const result = await tx.session.updateMany({
        where: { membershipId, organizationId: auth.organizationId, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'REVOKED_BY_ADMIN' },
      });
      await this.audit.record(
        tx,
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'membership.sessions_revoked',
          entityType: 'membership',
          entityId: membershipId,
          metadata: { revoked: result.count },
        },
        meta,
      );
      return { revoked: result.count };
    });
  }
}
