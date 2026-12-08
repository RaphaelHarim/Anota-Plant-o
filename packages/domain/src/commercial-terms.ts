/**
 * Termos comerciais versionados por organização. Valores iniciais aprovados na Fase 0
 * (propostas padrão D1–D7 em docs/09-decisoes-pendentes.md).
 */
import { z } from 'zod';

const cents = z.number().int().min(0).max(1_000_000_000);
const bps = z.number().int().min(0).max(10_000);
const positiveInt = (max: number) => z.number().int().min(1).max(max);

export const commercialTermsSchema = z.object({
  /** Data (YYYY-MM-DD) a partir da qual os termos valem. Nunca anterior à última versão. */
  effectiveFrom: z.iso.date(),
  projectStartMonth: z.iso.date(),
  projectDurationMonths: positiveInt(120),
  creatorsPerMonth: positiveInt(1000),
  actionsPerCreatorPerMonth: positiveInt(100),
  subscriptionGoal: positiveInt(10_000_000),
  managementFeeCents: cents,
  feePerActionCents: cents,
  commissionRateBps: bps,
  /** D1: comissão também sobre renovações dentro deste número de meses (0 = só primeira cobrança). */
  commissionRenewalMonths: z.number().int().min(0).max(120),
  /** D2: descontar taxas de meio de pagamento/loja da base da comissão. */
  commissionDeductsPlatformFees: z.boolean(),
  /** D3: janela de atribuição por clique. */
  attributionWindowDays: positiveInt(365),
  /** D4: carência até a comissão ficar disponível. */
  commissionHoldDays: z.number().int().min(0).max(365),
  /** Investimento elegível do CAC inclui comissões? */
  cacIncludesCommissions: z.boolean(),
  notes: z.string().trim().max(2000).optional(),
});
export type CommercialTermsInput = z.infer<typeof commercialTermsSchema>;

export const DEFAULT_COMMERCIAL_TERMS: Omit<CommercialTermsInput, 'effectiveFrom' | 'projectStartMonth'> = {
  projectDurationMonths: 12,
  creatorsPerMonth: 10,
  actionsPerCreatorPerMonth: 1,
  subscriptionGoal: 1000,
  managementFeeCents: 50_000,
  feePerActionCents: 10_000,
  commissionRateBps: 2_000,
  commissionRenewalMonths: 12,
  commissionDeductsPlatformFees: true,
  attributionWindowDays: 30,
  commissionHoldDays: 30,
  cacIncludesCommissions: true,
};

/** Projeção de investimento fixo (gestão + cachês) para o período do projeto. */
export function projectedFixedInvestmentCents(t: Pick<
  CommercialTermsInput,
  'projectDurationMonths' | 'creatorsPerMonth' | 'actionsPerCreatorPerMonth' | 'managementFeeCents' | 'feePerActionCents'
>): { managementCents: number; feesCents: number; totalCents: number; plannedActions: number } {
  const plannedActions = t.projectDurationMonths * t.creatorsPerMonth * t.actionsPerCreatorPerMonth;
  const managementCents = t.projectDurationMonths * t.managementFeeCents;
  const feesCents = plannedActions * t.feePerActionCents;
  return { managementCents, feesCents, totalCents: managementCents + feesCents, plannedActions };
}
