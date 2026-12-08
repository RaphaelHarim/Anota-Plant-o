import { Inject, Injectable } from '@nestjs/common';
import type { AcceptInvitationInput, CreateInvitationInput, RoleKey } from '@anota/domain';
import { ENV, Env } from '../../config/env';
import { hmacIp, randomToken, sha256 } from '../../common/crypto';
import type { AuthContext } from '../../common/decorators/auth.decorators';
import { AppError } from '../../common/errors/app-error';
import type { RequestMeta } from '../../common/http/request-meta';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedResult, AuthService } from '../auth/auth.service';
import { PasswordService } from '../auth/password.service';
import { EmailService } from '../email/email.service';
import { RATE_LIMITS, RateLimitService } from '../rate-limit/rate-limit.service';

const DAY_MS = 86_400_000;

type InvitationRow = {
  id: string;
  email: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
  expiresAt: Date;
  createdAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  invitedById: string | null;
  role: { key: RoleKey };
};

export function serializeInvitation(i: InvitationRow) {
  const expired = i.status === 'PENDING' && i.expiresAt <= new Date();
  return {
    id: i.id,
    email: i.email,
    role: i.role.key,
    status: expired ? ('EXPIRED' as const) : i.status,
    expiresAt: i.expiresAt.toISOString(),
    createdAt: i.createdAt.toISOString(),
    acceptedAt: i.acceptedAt?.toISOString() ?? null,
    revokedAt: i.revokedAt?.toISOString() ?? null,
    invitedById: i.invitedById,
  };
}

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly passwords: PasswordService,
    private readonly authService: AuthService,
    private readonly rateLimit: RateLimitService,
  ) {}

  async list(auth: AuthContext, status?: 'PENDING' | 'ACCEPTED' | 'REVOKED') {
    const rows = await this.prisma.tenant(auth, (tx) =>
      tx.invitation.findMany({
        where: { organizationId: auth.organizationId, status },
        include: { role: { select: { key: true } } },
        orderBy: { id: 'desc' },
        take: 200,
      }),
    );
    return { data: rows.map(serializeInvitation) };
  }

  async create(auth: AuthContext, input: CreateInvitationInput, meta: RequestMeta) {
    if (input.role === 'ADMIN' && !auth.permissions.has('invitation.invite_admin')) {
      throw AppError.forbidden('Somente administradores podem convidar administradores');
    }
    const token = randomToken();
    const expiresAt = new Date(Date.now() + this.env.INVITATION_TTL_DAYS * DAY_MS);

    const { invitation, organizationName, inviterName } = await this.prisma.tenant(auth, async (tx) => {
      const alreadyMember = await tx.membership.findFirst({
        where: { organizationId: auth.organizationId, user: { email: input.email } },
        select: { id: true },
      });
      if (alreadyMember) throw AppError.conflict('Este e-mail já faz parte da organização');

      // Um único convite pendente por e-mail: o reenvio substitui o anterior.
      await tx.invitation.updateMany({
        where: { organizationId: auth.organizationId, email: input.email, status: 'PENDING' },
        data: { status: 'REVOKED', revokedAt: new Date() },
      });

      const role = await tx.role.findUniqueOrThrow({ where: { key: input.role } });
      const created = await tx.invitation.create({
        data: {
          organizationId: auth.organizationId,
          email: input.email,
          roleId: role.id,
          tokenHash: sha256(token),
          expiresAt,
          invitedById: auth.userId,
        },
        include: { role: { select: { key: true } } },
      });
      const org = await tx.organization.findUniqueOrThrow({ where: { id: auth.organizationId }, select: { name: true } });
      const inviter = await tx.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { name: true } });

      await this.audit.record(
        tx,
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'invitation.created',
          entityType: 'invitation',
          entityId: created.id,
          after: { email: created.email, role: input.role, expiresAt },
        },
        meta,
      );
      return { invitation: created, organizationName: org.name, inviterName: inviter.name };
    });

    void this.email.invitation(invitation.email, {
      organizationName,
      inviterName,
      role: input.role,
      expiresAt,
      url: `${this.env.WEB_APP_URL}/convite/${encodeURIComponent(token)}`,
    });

    return serializeInvitation(invitation);
  }

  async revoke(auth: AuthContext, id: string, meta: RequestMeta) {
    return this.prisma.tenant(auth, async (tx) => {
      const invitation = await tx.invitation.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: { role: { select: { key: true } } },
      });
      if (!invitation) throw AppError.notFound();
      if (invitation.status !== 'PENDING') throw AppError.conflict('Somente convites pendentes podem ser revogados');
      if (invitation.role.key === 'ADMIN' && !auth.permissions.has('invitation.invite_admin')) throw AppError.forbidden();

      const updated = await tx.invitation.update({
        where: { id },
        data: { status: 'REVOKED', revokedAt: new Date() },
        include: { role: { select: { key: true } } },
      });
      await this.audit.record(
        tx,
        { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'invitation.revoked', entityType: 'invitation', entityId: id },
        meta,
      );
      return serializeInvitation(updated);
    });
  }

  /** Consulta pública (sem login) pelo token do convite. */
  async inspect(token: string, meta: RequestMeta) {
    await this.rateLimit.consume(RATE_LIMITS.tokenRedeem, hmacIp(meta.ip, this.env.IP_HASH_SECRET) ?? 'unknown');
    return this.prisma.system(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { tokenHash: sha256(token) },
        include: { organization: true, role: true },
      });
      if (!invitation || !this.isUsable(invitation)) throw new AppError(404, 'INVITATION_INVALID');
      const account = await tx.user.findUnique({ where: { email: invitation.email }, select: { id: true } });
      return {
        email: invitation.email,
        role: invitation.role.key,
        organization: { name: invitation.organization.name },
        expiresAt: invitation.expiresAt.toISOString(),
        accountExists: Boolean(account),
      };
    });
  }

  /**
   * Aceite do convite. Quem não tem conta define nome e senha; quem já tem conta confirma a
   * própria senha. Em ambos os casos o usuário entra já autenticado na organização.
   */
  async accept(token: string, input: AcceptInvitationInput, meta: RequestMeta): Promise<AuthenticatedResult> {
    await this.rateLimit.consume(RATE_LIMITS.tokenRedeem, hmacIp(meta.ip, this.env.IP_HASH_SECRET) ?? 'unknown');

    return this.prisma.system(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { tokenHash: sha256(token) },
        include: { organization: true, role: true },
      });
      if (!invitation || !this.isUsable(invitation)) throw new AppError(404, 'INVITATION_INVALID');

      const now = new Date();
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, status: 'PENDING' },
        data: { status: 'ACCEPTED', acceptedAt: now },
      });
      if (claimed.count === 0) throw new AppError(404, 'INVITATION_INVALID');

      let user = await tx.user.findUnique({ where: { email: invitation.email } });
      if (user) {
        const ok = user.status === 'ACTIVE' && (await this.passwords.verify(user.passwordHash, input.password));
        if (!ok) throw new AppError(401, 'INVALID_CREDENTIALS', 'Confirme a senha da sua conta existente');
        if (!user.emailVerifiedAt) {
          user = await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: now } });
        }
      } else {
        if (!input.name) {
          throw AppError.validation([{ path: 'name', code: 'required', message: 'Informe seu nome' }]);
        }
        this.passwords.assertPolicy(input.password, { email: invitation.email, name: input.name });
        user = await tx.user.create({
          data: {
            email: invitation.email,
            name: input.name,
            passwordHash: await this.passwords.hash(input.password),
            emailVerifiedAt: now,
          },
        });
      }

      const existing = await tx.membership.findUnique({
        where: { organizationId_userId: { organizationId: invitation.organizationId, userId: user.id } },
      });
      if (existing) throw AppError.conflict('Você já faz parte desta organização');

      const membership = await tx.membership.create({
        data: { organizationId: invitation.organizationId, userId: user.id, roleId: invitation.roleId },
      });
      await tx.invitation.update({ where: { id: invitation.id }, data: { acceptedById: user.id } });
      await tx.consent.createMany({
        data: [
          { userId: user.id, purpose: 'TERMS_OF_USE', version: this.env.TERMS_VERSION },
          { userId: user.id, purpose: 'PRIVACY_POLICY', version: this.env.PRIVACY_POLICY_VERSION },
        ],
      });
      await this.audit.record(
        tx,
        {
          organizationId: invitation.organizationId,
          actorUserId: user.id,
          action: 'invitation.accepted',
          entityType: 'membership',
          entityId: membership.id,
          after: { role: invitation.role.key, invitationId: invitation.id },
        },
        meta,
      );

      return this.authService.startSession(user.id, invitation.organizationId, meta, 'auth.login', tx);
    });
  }

  private isUsable(i: { status: string; expiresAt: Date; organization: { status: string } }): boolean {
    return i.status === 'PENDING' && i.expiresAt > new Date() && i.organization.status === 'ACTIVE';
  }
}
