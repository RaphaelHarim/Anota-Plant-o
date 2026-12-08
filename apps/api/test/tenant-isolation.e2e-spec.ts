import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { bearer, createOrg, createTestContext, login, OrgFixture, resetState, TestContext } from './helpers/app';

/**
 * Isolamento multi-tenant em duas camadas:
 *  1. HTTP: usuário da organização A nunca lê, altera ou referencia dados da organização B.
 *  2. Banco: o papel da aplicação (anota_app) é contido pelo Row Level Security mesmo
 *     que o código esqueça um filtro.
 * Esta suíte bloqueia o merge (ver docs/07-plano-de-testes.md).
 */
describe('Isolamento entre organizações', () => {
  let ctx: TestContext;
  let a: OrgFixture;
  let b: OrgFixture;
  let tokenA: string;
  let tokenB: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(async () => ctx.close());

  beforeEach(async () => {
    await resetState(ctx);
    a = await createOrg(ctx, 'org-a', [
      { key: 'admin', role: 'ADMIN' },
      { key: 'client', role: 'CLIENT' },
    ]);
    b = await createOrg(ctx, 'org-b', [
      { key: 'admin', role: 'ADMIN' },
      { key: 'manager', role: 'MANAGER' },
    ]);
    tokenA = (await login(ctx, a.members.admin!)).accessToken;
    tokenB = (await login(ctx, b.members.admin!)).accessToken;
  });

  describe('camada HTTP', () => {
    it('GET /organization retorna apenas a organização do token', async () => {
      const res = await request(ctx.http).get('/v1/organization').set(bearer(tokenA)).expect(200);
      expect(res.body.id).toBe(a.id);
    });

    it('PATCH /organization altera apenas a própria organização', async () => {
      await request(ctx.http).patch('/v1/organization').set(bearer(tokenA)).send({ name: 'A renomeada' }).expect(200);
      const orgB = await ctx.system.organization.findUniqueOrThrow({ where: { id: b.id } });
      expect(orgB.name).toBe('Org org-b');
    });

    it('GET /users lista somente membros da própria organização', async () => {
      const res = await request(ctx.http).get('/v1/users').set(bearer(tokenA)).expect(200);
      const emails = res.body.data.map((m: { user: { email: string } }) => m.user.email).sort();
      expect(emails).toEqual(['admin@org-a.test', 'client@org-a.test']);
    });

    it('PATCH /users/:id de membro de outra organização → 404 e nada muda', async () => {
      await request(ctx.http)
        .patch(`/v1/users/${b.members.manager!.membershipId}`)
        .set(bearer(tokenA))
        .send({ status: 'SUSPENDED' })
        .expect(404);
      const m = await ctx.system.membership.findUniqueOrThrow({ where: { id: b.members.manager!.membershipId } });
      expect(m.status).toBe('ACTIVE');
    });

    it('revogar sessões de membro de outra organização → 404', async () => {
      await login(ctx, b.members.manager!);
      await request(ctx.http).post(`/v1/users/${b.members.manager!.membershipId}/sessions/revoke`).set(bearer(tokenA)).expect(404);
      const active = await ctx.system.session.count({ where: { userId: b.members.manager!.userId, revokedAt: null } });
      expect(active).toBe(1);
    });

    it('convites: listar e revogar respeitam a organização', async () => {
      const inv = await request(ctx.http).post('/v1/invitations').set(bearer(tokenB)).send({ email: 'x@ex.com', role: 'CLIENT' }).expect(201);
      const listA = await request(ctx.http).get('/v1/invitations').set(bearer(tokenA)).expect(200);
      expect(listA.body.data).toHaveLength(0);
      await request(ctx.http).delete(`/v1/invitations/${inv.body.id}`).set(bearer(tokenA)).expect(404);
      const stored = await ctx.system.invitation.findUniqueOrThrow({ where: { id: inv.body.id } });
      expect(stored.status).toBe('PENDING');
    });

    it('convite de outra organização para e-mail já membro em A é permitido e isolado', async () => {
      await request(ctx.http).post('/v1/invitations').set(bearer(tokenB)).send({ email: 'client@org-a.test', role: 'CLIENT' }).expect(201);
    });

    it('termos comerciais: cada organização vê só os seus', async () => {
      const resA = await request(ctx.http).get('/v1/commercial-terms').set(bearer(tokenA)).expect(200);
      const idsB = (await ctx.system.commercialTerms.findMany({ where: { organizationId: b.id } })).map((t) => t.id);
      expect(resA.body.versions).toHaveLength(1);
      expect(idsB).not.toContain(resA.body.versions[0].id);
    });

    it('auditoria: cada organização vê só os seus eventos', async () => {
      await request(ctx.http).patch('/v1/organization').set(bearer(tokenB)).send({ name: 'B alterada' }).expect(200);
      const res = await request(ctx.http).get('/v1/audit-logs').set(bearer(tokenA)).expect(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      const bEvents = await ctx.system.auditLog.findMany({ where: { organizationId: b.id }, select: { id: true } });
      const bIds = new Set(bEvents.map((e) => e.id));
      expect(res.body.data.some((e: { id: string }) => bIds.has(e.id))).toBe(false);
    });

    it('sessões: não revoga sessão de outra organização', async () => {
      const sessionB = await ctx.system.session.findFirstOrThrow({ where: { organizationId: b.id } });
      await request(ctx.http).delete(`/v1/me/sessions/${sessionB.id}`).set(bearer(tokenA)).expect(404);
    });

    it('token adulterado com outra organização é rejeitado (assinatura)', async () => {
      const [h, p, s] = tokenA.split('.');
      const payload = JSON.parse(Buffer.from(p!, 'base64url').toString());
      payload.org = b.id;
      const forged = `${h}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${s}`;
      await request(ctx.http).get('/v1/organization').set(bearer(forged)).expect(401);
    });
  });

  describe('camada de banco (Row Level Security)', () => {
    let app: PrismaClient;

    beforeAll(() => {
      app = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    });
    afterAll(async () => app.$disconnect());

    const asTenant = <T>(orgId: string, userId: string, fn: (tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]) => Promise<T>) =>
      app.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.org_id', ${orgId}, true), set_config('app.user_id', ${userId}, true)`;
        return fn(tx);
      });

    it('sem contexto de tenant, o papel da aplicação não enxerga nada', async () => {
      expect(await app.organization.count()).toBe(0);
      expect(await app.membership.count()).toBe(0);
      expect(await app.user.count()).toBe(0);
      expect(await app.commercialTerms.count()).toBe(0);
      expect(await app.auditLog.count()).toBe(0);
    });

    it('com contexto da organização A, consultas sem filtro retornam só dados de A', async () => {
      await asTenant(a.id, a.members.admin!.userId, async (tx) => {
        const orgs = await tx.organization.findMany();
        expect(orgs.map((o) => o.id)).toEqual([a.id]);
        const memberships = await tx.membership.findMany();
        expect(memberships.every((m) => m.organizationId === a.id)).toBe(true);
        const users = await tx.user.findMany({ select: { email: true } });
        expect(users.map((u) => u.email).sort()).toEqual(['admin@org-a.test', 'client@org-a.test']);
      });
    });

    it('não permite inserir registro em outra organização', async () => {
      const role = await ctx.system.role.findUniqueOrThrow({ where: { key: 'CLIENT' } });
      await expect(
        asTenant(a.id, a.members.admin!.userId, (tx) =>
          tx.invitation.create({
            data: { organizationId: b.id, email: 'intruso@ex.com', roleId: role.id, tokenHash: 'f'.repeat(64), expiresAt: new Date(Date.now() + 1e6) },
          }),
        ),
      ).rejects.toThrow();
    });

    it('não permite mover registro para outra organização', async () => {
      await expect(
        asTenant(a.id, a.members.admin!.userId, (tx) =>
          tx.membership.update({ where: { id: a.members.client!.membershipId }, data: { organizationId: b.id } }),
        ),
      ).rejects.toThrow();
    });

    it('papel da aplicação não acessa refresh tokens nem pedidos de redefinição de senha', async () => {
      await expect(asTenant(a.id, a.members.admin!.userId, (tx) => tx.refreshToken.findMany())).rejects.toThrow(/permission denied/i);
      await expect(asTenant(a.id, a.members.admin!.userId, (tx) => tx.passwordReset.findMany())).rejects.toThrow(/permission denied/i);
    });

    it('papel da aplicação não altera papéis nem permissões', async () => {
      await expect(
        asTenant(a.id, a.members.admin!.userId, (tx) => tx.role.update({ where: { key: 'CLIENT' }, data: { name: 'hack' } })),
      ).rejects.toThrow(/permission denied/i);
    });

    it('auditoria e termos comerciais são imutáveis (inclusive para o papel de sistema)', async () => {
      await expect(ctx.system.auditLog.updateMany({ data: { action: 'adulterado' } })).rejects.toThrow();
      await expect(ctx.system.auditLog.deleteMany({})).rejects.toThrow();
      await expect(ctx.system.commercialTerms.updateMany({ data: { commissionRateBps: 5000 } })).rejects.toThrow();
      await expect(ctx.system.commercialTerms.deleteMany({})).rejects.toThrow(/permission denied/i);
      // FORCE ROW LEVEL SECURITY: nem o dono das tabelas enxerga linhas de tenant sem política.
      expect(await ctx.owner.commercialTerms.deleteMany({})).toEqual({ count: 0 });
      expect(await ctx.system.commercialTerms.count()).toBe(2);
    });

    it('constraints de domínio rejeitam valores inválidos', async () => {
      await expect(
        ctx.system.user.create({ data: { email: 'MAIUSCULO@ex.com', name: 'x', passwordHash: 'x' } }),
      ).rejects.toThrow();
    });
  });
});
