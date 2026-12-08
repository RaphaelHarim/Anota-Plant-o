/**
 * Utilitários monetários. Todo valor monetário do sistema é um inteiro em centavos.
 * Nunca usar ponto flutuante para dinheiro.
 */

export type Currency = 'BRL';

export interface Money {
  amountCents: number;
  currency: Currency;
}

/** 10000 bps = 100%. 2000 bps = 20%. */
export const BPS_DENOMINATOR = 10_000;

export function assertCents(value: number, label = 'valor'): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} deve ser um inteiro em centavos (recebido: ${value})`);
  }
}

export function money(amountCents: number, currency: Currency = 'BRL'): Money {
  assertCents(amountCents);
  return { amountCents, currency };
}

/**
 * Divisão inteira com arredondamento bancário (half-even), feita em BigInt para
 * evitar perda de precisão em produtos grandes.
 */
export function divRoundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('Divisão por zero');
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const quotient = numerator / denominator; // trunca em direção a zero
  const remainder = numerator % denominator;
  const twiceAbsRemainder = (remainder < 0n ? -remainder : remainder) * 2n;
  const awayFromZero = numerator < 0n ? quotient - 1n : quotient + 1n;
  if (twiceAbsRemainder < denominator) return quotient;
  if (twiceAbsRemainder > denominator) return awayFromZero;
  return quotient % 2n === 0n ? quotient : awayFromZero;
}

/** Aplica uma taxa em bps a um valor em centavos (ex.: comissão de 20% = 2000 bps). */
export function applyRateBps(amountCents: number, rateBps: number): number {
  assertCents(amountCents);
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > BPS_DENOMINATOR) {
    throw new RangeError(`Taxa inválida em bps: ${rateBps}`);
  }
  const result = divRoundHalfEven(BigInt(amountCents) * BigInt(rateBps), BigInt(BPS_DENOMINATOR));
  return Number(result);
}

export function sumCents(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    assertCents(v);
    total += v;
  }
  assertCents(total, 'soma');
  return total;
}

const brlFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatBRL(amountCents: number): string {
  assertCents(amountCents);
  return brlFormatter.format(amountCents / 100);
}
