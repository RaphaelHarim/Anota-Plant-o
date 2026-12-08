import { describe, expect, it } from 'vitest';
import {
  applyRateBps,
  cacCents,
  commissionCents,
  conversionRatePct,
  DEFAULT_COMMERCIAL_TERMS,
  divRoundHalfEven,
  emailSchema,
  goalProgressPct,
  PERMISSION_KEYS,
  projectedFixedInvestmentCents,
  roiPct,
  ROLE_GRANTS,
  roleHasPermission,
  sumCents,
  updateMembershipSchema,
  assignableRoles,
} from './index';

describe('money', () => {
  it('arredonda half-even', () => {
    expect(divRoundHalfEven(25n, 10n)).toBe(2n); // 2.5 → 2
    expect(divRoundHalfEven(35n, 10n)).toBe(4n); // 3.5 → 4
    expect(divRoundHalfEven(26n, 10n)).toBe(3n);
    expect(divRoundHalfEven(-25n, 10n)).toBe(-2n);
    expect(divRoundHalfEven(-35n, 10n)).toBe(-4n);
    expect(divRoundHalfEven(-26n, 10n)).toBe(-3n);
    expect(divRoundHalfEven(7n, -2n)).toBe(-4n); // -3.5 → -4
  });

  it('aplica taxa em bps', () => {
    expect(applyRateBps(2990, 2000)).toBe(598); // R$29,90 × 20% = R$5,98
    expect(applyRateBps(1, 5000)).toBe(0); // 0,5 → 0 (par)
    expect(applyRateBps(3, 5000)).toBe(2); // 1,5 → 2 (par)
    expect(applyRateBps(-2990, 2000)).toBe(-598);
  });

  it('rejeita valores não inteiros e taxas inválidas', () => {
    expect(() => applyRateBps(10.5, 2000)).toThrow(RangeError);
    expect(() => applyRateBps(100, 10_001)).toThrow(RangeError);
    expect(() => applyRateBps(100, -1)).toThrow(RangeError);
    expect(() => sumCents([0.1, 0.2])).toThrow(RangeError);
  });

  it('soma centavos', () => {
    expect(sumCents([50_000, 100_000, -598])).toBe(149_402);
  });
});

describe('métricas', () => {
  it('conversão', () => {
    expect(conversionRatePct(25, 1000)).toBe(2.5);
    expect(conversionRatePct(0, 0)).toBeNull();
  });

  it('CAC', () => {
    expect(cacCents(150_000, 30)).toBe(5000);
    expect(cacCents(150_000, 0)).toBeNull();
  });

  it('ROI', () => {
    expect(roiPct(300_000, 150_000)).toBe(100);
    expect(roiPct(0, 150_000)).toBe(-100);
    expect(roiPct(10, 0)).toBeNull();
  });

  it('comissão de 20% inclusive estornos', () => {
    expect(commissionCents(2990, 2000)).toBe(598);
    expect(commissionCents(-2990, 2000)).toBe(-598);
  });

  it('meta', () => {
    expect(goalProgressPct(250, 1000)).toBe(25);
    expect(goalProgressPct(1, 3)).toBe(33.33);
    expect(goalProgressPct(10, 0)).toBeNull();
  });
});

describe('termos comerciais padrão', () => {
  it('reproduzem o modelo comercial (R$ 18.000/ano, 120 ações)', () => {
    const p = projectedFixedInvestmentCents(DEFAULT_COMMERCIAL_TERMS);
    expect(p.plannedActions).toBe(120);
    expect(p.managementCents).toBe(600_000);
    expect(p.feesCents).toBe(1_200_000);
    expect(p.totalCents).toBe(1_800_000);
  });
});

describe('RBAC', () => {
  it('administrador tem todas as permissões', () => {
    for (const key of PERMISSION_KEYS) expect(roleHasPermission('ADMIN', key)).toBe('ALL');
  });

  it('gestor não gerencia administradores nem termos', () => {
    expect(roleHasPermission('MANAGER', 'invitation.invite_admin')).toBeNull();
    expect(roleHasPermission('MANAGER', 'user.manage_admins')).toBeNull();
    expect(roleHasPermission('MANAGER', 'terms.manage')).toBeNull();
    expect(roleHasPermission('MANAGER', 'payment.approve')).toBeNull();
  });

  it('cliente não vê dados sensíveis e influenciador só tem escopo próprio', () => {
    expect(roleHasPermission('CLIENT', 'influencer.sensitive.read')).toBeNull();
    expect(roleHasPermission('CLIENT', 'content.approve')).toBe('ALL');
    for (const scope of Object.values(ROLE_GRANTS.INFLUENCER)) expect(scope).toBe('OWN');
    expect(roleHasPermission('INFLUENCER', 'content.approve')).toBeNull();
  });

  it('somente quem pode convidar admins atribui o papel ADMIN', () => {
    expect(assignableRoles(new Set(['invitation.create']))).not.toContain('ADMIN');
    expect(assignableRoles(new Set(['invitation.invite_admin']))).toContain('ADMIN');
  });

  it('IA nunca recebe permissões de aprovação/pagamento por papel implícito', () => {
    // garante que o catálogo não contenha permissões automáticas de IA
    expect(PERMISSION_KEYS.filter((k) => k.startsWith('ai.'))).toEqual(['ai.use', 'ai.configure']);
  });
});

describe('schemas', () => {
  it('normaliza e-mail', () => {
    expect(emailSchema.parse('  Fulano@Exemplo.COM ')).toBe('fulano@exemplo.com');
    expect(emailSchema.safeParse('invalido').success).toBe(false);
  });

  it('exige ao menos um campo na alteração de membro', () => {
    expect(updateMembershipSchema.safeParse({}).success).toBe(false);
    expect(updateMembershipSchema.safeParse({ status: 'SUSPENDED' }).success).toBe(true);
  });
});
