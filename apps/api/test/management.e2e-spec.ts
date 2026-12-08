import request from 'supertest';
import { bearer, createOrg, createTestContext, login, resetState, TestContext } from './helpers/app';

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

const termsBody = (effectiveFrom: string, overrides: Record<string, unknown> = {}) => ({
  effectiveFrom,
  projectStartMonth: '2026-01-01',
  projectDurationMonths: 12,
  creatorsPerMonth: 10,
  actionsPerCreatorPerMonth: 1,
  subscriptionGoal: 1000,
  managementFeeCents: 50_000,
  feePerActionCents: 10_000,
  commissionRateBps: 2_500,
  commissionRenewalMonths: 12,
  commissionDeductsPlatformFees: true,
  attributionWindowDays: 30,
  commissionHoldDays: 30,
  cacIncludesCommissions: true,
  ...overrides,
});

describe('Gestão: usuários, termos comerciais e organização', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(async () => ctx.close());
  beforeEach(async () => resetState(ctx));

  describe('membros', () => {
    it('suspender membro revoga suas sessões imediatamente e é auditado', async () => {
      const org = await createOrg(ctx, 'alpha', [
        { key: 'admin', role: 'ADMIN' },
        { key: 'creator', role: 'INFLUENCER' },
      ]);
      const admin = await login(ctx, org.members.admin!);
      const creator = await login(ctx, org.members.creator!);

      const res = await request(ctx.http)
        .patch(`/v1/users/${org.members.creator!.membershipId}`)
        .set(bearer(admin.accessToken))
        .send({ status: 'SUSPENDED' })
        .expect(200);
      expect(res.body.status).toBe('SUSPENDED');

      await request(ctx.http).get('/v1/me').set(bearer(creator.accessToken)).expect(401);
      await request(ctx.http).post('/v1/auth/refresh').set('X-Client-Type', 'mobile').send({ refreshToken: creator.refreshToken }).expect(401);

      const audit = await request(ctx.http).get('/v1/audit-logs?action=membership.updated').set(bearer(admin.accessToken)).expect(200);
      expect(audit.body.data[0]).toMatchObject({
        before: { status: 'ACTIVE', role: 'INFLUENCER' },
        after: { status: 'SUSPENDED', role: 'INFLUENCER' },
        actorUserId: org.members.admin!.userId,
      });
    });

    it('não altera o próprio acesso e preserva ao menos um administrador', async () => {
      const org = await createOrg(ctx, 'alpha', [
        { key: 'admin', role: 'ADMIN' },
        { key: 'admin2', role: 'ADMIN' },
      ]);
      const admin = await login(ctx, org.members.admin!);
      const self = await request(ctx.http)
        .patch(`/v1/users/${org.members.admin!.membershipId}`)
        .set(bearer(admin.accessToken))
        .send({ role: 'CLIENT' })
        .expect(403);
      expect(self.body.code).toBe('CANNOT_MODIFY_SELF');

      // Rebaixar o segundo admin é permitido (ainda resta um).
      await request(ctx.http).patch(`/v1/users/${org.members.admin2!.membershipId}`).set(bearer(admin.accessToken)).send({ role: 'MANAGER' }).expect(200);
    });

    it('gestor não altera nem suspende administradores', async () => {
      const org = await createOrg(ctx, 'alpha', [
        { key: 'manager', role: 'MANAGER' },
        { key: 'admin', role: 'ADMIN' },
      ]);
      const manager = await login(ctx, org.members.manager!);
      const res = await request(ctx.http)
        .patch(`/v1/users/${org.members.admin!.membershipId}`)
        .set(bearer(manager.accessToken))
        .send({ status: 'SUSPENDED' })
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
      const stored = await ctx.system.membership.findUniqueOrThrow({ where: { id: org.members.admin!.membershipId } });
      expect(stored.status).toBe('ACTIVE');
    });

    it('gestor não promove ninguém a administrador', async () => {
      const org = await createOrg(ctx, 'alpha', [
        { key: 'm', role: 'MANAGER' },
        { key: 'c', role: 'CLIENT' },
      ]);
      const manager = await login(ctx, org.members.m!);
      await request(ctx.http).patch(`/v1/users/${org.members.c!.membershipId}`).set(bearer(manager.accessToken)).send({ role: 'ADMIN' }).expect(403);
      await request(ctx.http).patch(`/v1/users/${org.members.c!.membershipId}`).set(bearer(manager.accessToken)).send({ role: 'INFLUENCER' }).expect(200);
    });
  });

  describe('termos comerciais versionados', () => {
    it('versão inicial reproduz o modelo comercial aprovado', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
      const admin = await login(ctx, org.members.admin!);
      const res = await request(ctx.http).get('/v1/commercial-terms').set(bearer(admin.accessToken)).expect(200);
      expect(res.body.current).toMatchObject({
        version: 1,
        managementFeeCents: 50_000,
        feePerActionCents: 10_000,
        commissionRateBps: 2_000,
        subscriptionGoal: 1000,
        projection: { plannedActions: 120, managementCents: 600_000, feesCents: 1_200_000, totalCents: 1_800_000 },
      });
    });

    it('nova versão não reescreve o histórico', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
      const admin = await login(ctx, org.members.admin!);

      const past = await request(ctx.http).post('/v1/commercial-terms').set(bearer(admin.accessToken)).send(termsBody('2026-01-02')).expect(422);
      expect(past.body.code).toBe('TERMS_EFFECTIVE_DATE_INVALID');

      const invalid = await request(ctx.http)
        .post('/v1/commercial-terms')
        .set(bearer(admin.accessToken))
        .send(termsBody(tomorrow(), { commissionRateBps: 15_000 }))
        .expect(422);
      expect(invalid.body.errors[0].path).toBe('commissionRateBps');

      const created = await request(ctx.http).post('/v1/commercial-terms').set(bearer(admin.accessToken)).send(termsBody(tomorrow())).expect(201);
      expect(created.body).toMatchObject({ version: 2, commissionRateBps: 2_500 });

      const dup = await request(ctx.http).post('/v1/commercial-terms').set(bearer(admin.accessToken)).send(termsBody(tomorrow())).expect(422);
      expect(dup.body.code).toBe('TERMS_EFFECTIVE_DATE_INVALID');

      const list = await request(ctx.http).get('/v1/commercial-terms').set(bearer(admin.accessToken)).expect(200);
      expect(list.body.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
      expect(list.body.current.version).toBe(1); // v2 só vale a partir de amanhã
      expect(list.body.versions[1].commissionRateBps).toBe(2_000);
    });
  });

  describe('organização', () => {
    it('atualiza dados básicos, valida fuso horário e audita', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
      const admin = await login(ctx, org.members.admin!);
      await request(ctx.http).patch('/v1/organization').set(bearer(admin.accessToken)).send({ timezone: 'Lua/Base' }).expect(422);
      await request(ctx.http).patch('/v1/organization').set(bearer(admin.accessToken)).send({}).expect(422);
      const res = await request(ctx.http)
        .patch('/v1/organization')
        .set(bearer(admin.accessToken))
        .send({ name: 'Anota Plantão', timezone: 'America/Recife' })
        .expect(200);
      expect(res.body).toMatchObject({ name: 'Anota Plantão', timezone: 'America/Recife' });

      const audit = await ctx.system.auditLog.findFirstOrThrow({ where: { action: 'organization.updated' } });
      expect(audit.before).toMatchObject({ name: 'Org alpha' });
      expect(audit.after).toMatchObject({ name: 'Anota Plantão' });
      expect(audit.ipHash).toMatch(/^[a-f0-9]{32}$/);
    });

    it('logs de auditoria paginam por cursor', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
      const admin = await login(ctx, org.members.admin!);
      for (let i = 0; i < 3; i++) {
        await request(ctx.http).patch('/v1/organization').set(bearer(admin.accessToken)).send({ name: `Nome ${i}` }).expect(200);
      }
      const page1 = await request(ctx.http).get('/v1/audit-logs?limit=2').set(bearer(admin.accessToken)).expect(200);
      expect(page1.body.data).toHaveLength(2);
      expect(page1.body.nextCursor).toEqual(expect.any(String));
      const page2 = await request(ctx.http).get(`/v1/audit-logs?limit=2&cursor=${page1.body.nextCursor}`).set(bearer(admin.accessToken)).expect(200);
      const ids1 = page1.body.data.map((e: { id: string }) => e.id);
      expect(page2.body.data.every((e: { id: string }) => !ids1.includes(e.id))).toBe(true);
    });
  });
});
