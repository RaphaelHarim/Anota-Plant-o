import { DEFAULT_COMMERCIAL_TERMS, emailSchema, type RoleKey } from '@anota/domain';
import { z } from 'zod';
import { randomToken, sha256 } from '../../common/crypto';
import type { Tx } from '../../prisma/prisma.service';
import { insertTermsVersion } from '../commercial-terms/commercial-terms.controller';

export const bootstrapInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'slug deve conter apenas letras minúsculas, números e hífens'),
  adminEmail: emailSchema,
  /** Primeiro dia do mês de início do projeto (YYYY-MM-01). */
  projectStartMonth: z.iso.date(),
  invitationTtlDays: z.number().int().min(1).max(30).default(7),
});
export type BootstrapInput = z.input<typeof bootstrapInputSchema>;

/**
 * Cria uma organização (tenant), seus termos comerciais iniciais (valores aprovados na Fase 0)
 * e o convite do primeiro administrador. Executar com o papel de sistema.
 */
export async function bootstrapOrganization(tx: Tx, rawInput: BootstrapInput) {
  const input = bootstrapInputSchema.parse(rawInput);
  const exists = await tx.organization.findUnique({ where: { slug: input.slug } });
  if (exists) throw new Error(`Organização com slug "${input.slug}" já existe`);

  const organization = await tx.organization.create({ data: { name: input.name, slug: input.slug } });
  const terms = await insertTermsVersion(
    tx,
    organization.id,
    { ...DEFAULT_COMMERCIAL_TERMS, effectiveFrom: input.projectStartMonth, projectStartMonth: input.projectStartMonth },
    null,
  );

  const adminRole = await tx.role.findUniqueOrThrow({ where: { key: 'ADMIN' satisfies RoleKey } });
  const token = randomToken();
  const invitation = await tx.invitation.create({
    data: {
      organizationId: organization.id,
      email: input.adminEmail,
      roleId: adminRole.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + input.invitationTtlDays * 86_400_000),
    },
  });
  await tx.auditLog.create({
    data: {
      organizationId: organization.id,
      action: 'organization.bootstrapped',
      entityType: 'organization',
      entityId: organization.id,
      after: { name: organization.name, slug: organization.slug, termsVersion: terms.version, adminInvitationId: invitation.id },
    },
  });
  return { organization, terms, invitation, invitationToken: token };
}
