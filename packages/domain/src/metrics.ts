/**
 * Fórmulas de métricas do negócio. Funções puras: recebem números já apurados
 * pelo backend e retornam `null` quando o cálculo não é definido (ex.: divisão por zero),
 * para que a interface exiba "—" em vez de 0 ou Infinity.
 */
import { applyRateBps, assertCents } from './money';

function assertCount(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} deve ser um inteiro não negativo (recebido: ${value})`);
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Conversão (%) = assinaturas pagas atribuídas / cliques válidos × 100 */
export function conversionRatePct(attributedPaidSubscriptions: number, validClicks: number): number | null {
  assertCount(attributedPaidSubscriptions, 'assinaturas');
  assertCount(validClicks, 'cliques válidos');
  if (validClicks === 0) return null;
  return round2((attributedPaidSubscriptions / validClicks) * 100);
}

/** CAC (centavos) = investimento elegível / novos clientes pagantes atribuídos */
export function cacCents(eligibleInvestmentCents: number, newPayingCustomers: number): number | null {
  assertCents(eligibleInvestmentCents, 'investimento elegível');
  assertCount(newPayingCustomers, 'novos clientes');
  if (newPayingCustomers === 0) return null;
  return Math.round(eligibleInvestmentCents / newPayingCustomers);
}

/** ROI (%) = (receita atribuída − investimento total) / investimento total × 100 */
export function roiPct(attributedRevenueCents: number, totalInvestmentCents: number): number | null {
  assertCents(attributedRevenueCents, 'receita atribuída');
  assertCents(totalInvestmentCents, 'investimento total');
  if (totalInvestmentCents <= 0) return null;
  return round2(((attributedRevenueCents - totalInvestmentCents) / totalInvestmentCents) * 100);
}

/** Comissão (centavos) = receita líquida elegível × taxa (bps). Valores negativos representam estornos. */
export function commissionCents(eligibleNetRevenueCents: number, commissionRateBps: number): number {
  return applyRateBps(eligibleNetRevenueCents, commissionRateBps);
}

/** Meta (%) = assinaturas acumuladas / meta × 100 */
export function goalProgressPct(accumulatedSubscriptions: number, goal: number): number | null {
  assertCount(accumulatedSubscriptions, 'assinaturas acumuladas');
  assertCount(goal, 'meta');
  if (goal === 0) return null;
  return round2((accumulatedSubscriptions / goal) * 100);
}
