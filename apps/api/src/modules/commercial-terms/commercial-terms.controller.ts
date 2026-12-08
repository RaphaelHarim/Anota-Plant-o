import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { commercialTermsSchema, projectedFixedInvestmentCents, type CommercialTermsInput } from '@anota/domain';
import type { CommercialTerms } from '@prisma/client';
import { Auth, AuthContext, RequirePermission } from '../../common/decorators/auth.decorators';
import { AppError } from '../../common/errors/app-error';
import { ReqMeta, RequestMeta } from '../../common/http/request-meta';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export function serializeTerms(t: CommercialTerms) {
  const base = {
    id: t.id,
    version: t.version,
    effectiveFrom: isoDate(t.effectiveFrom),
    projectStartMonth: isoDate(t.projectStartMonth),
    projectDurationMonths: t.projectDurationMonths,
    creatorsPerMonth: t.creatorsPerMonth,
    actionsPerCreatorPerMonth: t.actionsPerCreatorPerMonth,
    subscriptionGoal: t.subscriptionGoal,
    managementFeeCents: t.managementFeeCents,
    feePerActionCents: t.feePerActionCents,
    commissionRateBps: t.commissionRateBps,
    commissionRenewalMonths: t.commissionRenewalMonths,
    commissionDeductsPlatformFees: t.commissionDeductsPlatformFees,
    attributionWindowDays: t.attributionWindowDays,
    commissionHoldDays: t.commissionHoldDays,
    cacIncludesCommissions: t.cacIncludesCommissions,
    currency: t.currency,
    notes: t.notes,
    createdById: t.createdById,
    createdAt: t.createdAt.toISOString(),
  };
  return { ...base, projection: projectedFixedInvestmentCents(base) };
}

/** Insere uma nova versão dos termos (usado pela API e pelo bootstrap). */
export async function insertTermsVersion(tx: Tx, organizationId: string, input: CommercialTermsInput, createdById: string | null) {
  const latest = await tx.commercialTerms.findFirst({ where: { organizationId }, orderBy: { version: 'desc' } });
  const effectiveFrom = new Date(`${input.effectiveFrom}T00:00:00Z`);
  const projectStart = new Date(`${input.projectStartMonth}T00:00:00Z`);
  if (projectStart.getUTCDate() !== 1) {
    throw AppError.validation([{ path: 'projectStartMonth', code: 'not_first_day', message: 'Use o primeiro dia do mês' }]);
  }
  if (latest && effectiveFrom <= latest.effectiveFrom) {
    throw new AppError(
      422,
      'TERMS_EFFECTIVE_DATE_INVALID',
      `A nova versão deve valer a partir de uma data posterior a ${isoDate(latest.effectiveFrom)} (o histórico não pode ser reescrito)`,
    );
  }
  return tx.commercialTerms.create({
    data: {
      organizationId,
      version: (latest?.version ?? 0) + 1,
      effectiveFrom,
      projectStartMonth: projectStart,
      projectDurationMonths: input.projectDurationMonths,
      creatorsPerMonth: input.creatorsPerMonth,
      actionsPerCreatorPerMonth: input.actionsPerCreatorPerMonth,
      subscriptionGoal: input.subscriptionGoal,
      managementFeeCents: input.managementFeeCents,
      feePerActionCents: input.feePerActionCents,
      commissionRateBps: input.commissionRateBps,
      commissionRenewalMonths: input.commissionRenewalMonths,
      commissionDeductsPlatformFees: input.commissionDeductsPlatformFees,
      attributionWindowDays: input.attributionWindowDays,
      commissionHoldDays: input.commissionHoldDays,
      cacIncludesCommissions: input.cacIncludesCommissions,
      notes: input.notes,
      createdById,
    },
  });
}

@Controller('commercial-terms')
export class CommercialTermsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Lista todas as versões e indica a vigente hoje. */
  @Get()
  @RequirePermission('terms.read')
  async list(@Auth() auth: AuthContext) {
    const rows = await this.prisma.tenant(auth, (tx) =>
      tx.commercialTerms.findMany({ where: { organizationId: auth.organizationId }, orderBy: { version: 'desc' } }),
    );
    const today = new Date();
    const current = rows.find((r) => r.effectiveFrom <= today) ?? null;
    return { current: current ? serializeTerms(current) : null, versions: rows.map(serializeTerms) };
  }

  @Post()
  @RequirePermission('terms.manage')
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(commercialTermsSchema)) body: CommercialTermsInput,
    @ReqMeta() meta: RequestMeta,
  ) {
    const today = new Date().toISOString().slice(0, 10);
    if (body.effectiveFrom < today) {
      throw new AppError(422, 'TERMS_EFFECTIVE_DATE_INVALID', 'A vigência não pode começar no passado');
    }
    return this.prisma.tenant(auth, async (tx) => {
      const created = await insertTermsVersion(tx, auth.organizationId, body, auth.userId);
      await this.audit.record(
        tx,
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'commercial_terms.version_created',
          entityType: 'commercial_terms',
          entityId: created.id,
          after: serializeTerms(created),
        },
        meta,
      );
      return serializeTerms(created);
    });
  }
}

@Module({ controllers: [CommercialTermsController] })
export class CommercialTermsModule {}
