import { roleHasPermission, ROLE_KEYS, type PermissionKey, type RoleKey } from '@anota/domain';
import request from 'supertest';
import { bearer, createOrg, createTestContext, login, OrgFixture, resetState, TestContext } from './helpers/app';

/**
 * Matriz de permissões gerada a partir do catálogo de @anota/domain:
 * cada endpoint protegido × cada papel. Garante que o backend aplique exatamente
 * a matriz documentada em docs/security/03-autenticacao-e-permissoes.md.
 */
interface Endpoint {
  name: string;
  permission: PermissionKey;
  call: (http: TestContext['http'], token: string, org: OrgFixture) => request.Test;
}

const ENDPOINTS: Endpoint[] = [
  { name: 'GET /organization', permission: 'organization.read', call: (h, t) => request(h).get('/v1/organization').set(bearer(t)) },
  {
    name: 'PATCH /organization',
    permission: 'organization.update',
    call: (h, t) => request(h).patch('/v1/organization').set(bearer(t)).send({ timezone: 'America/Sao_Paulo' }),
  },
  { name: 'GET /commercial-terms', permission: 'terms.read', call: (h, t) => request(h).get('/v1/commercial-terms').set(bearer(t)) },
  {
    name: 'POST /commercial-terms',
    permission: 'terms.manage',
    // corpo inválido: quem tem permissão recebe 422, quem não tem recebe 403 antes da validação
    call: (h, t) => request(h).post('/v1/commercial-terms').set(bearer(t)).send({}),
  },
  { name: 'GET /users', permission: 'user.read', call: (h, t) => request(h).get('/v1/users').set(bearer(t)) },
  {
    name: 'PATCH /users/:id',
    permission: 'user.manage',
    call: (h, t, o) => request(h).patch(`/v1/users/${o.members.target!.membershipId}`).set(bearer(t)).send({ status: 'ACTIVE' }),
  },
  {
    name: 'POST /users/:id/sessions/revoke',
    permission: 'session.manage_all',
    call: (h, t, o) => request(h).post(`/v1/users/${o.members.target!.membershipId}/sessions/revoke`).set(bearer(t)),
  },
  { name: 'GET /invitations', permission: 'invitation.read', call: (h, t) => request(h).get('/v1/invitations').set(bearer(t)) },
  {
    name: 'POST /invitations',
    permission: 'invitation.create',
    call: (h, t) => request(h).post('/v1/invitations').set(bearer(t)).send({ email: `novo-${Date.now()}@ex.com`, role: 'INFLUENCER' }),
  },
  {
    name: 'DELETE /invitations/:id',
    permission: 'invitation.revoke',
    call: (h, t) => request(h).delete('/v1/invitations/00000000-0000-7000-8000-000000000000').set(bearer(t)),
  },
  { name: 'GET /audit-logs', permission: 'audit.read', call: (h, t) => request(h).get('/v1/audit-logs').set(bearer(t)) },
];

describe('Matriz de permissões', () => {
  let ctx: TestContext;
  let org: OrgFixture;
  const tokens = new Map<RoleKey, string>();

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetState(ctx);
    org = await createOrg(ctx, 'matriz', [
      { key: 'ADMIN', role: 'ADMIN' },
      { key: 'MANAGER', role: 'MANAGER' },
      { key: 'CLIENT', role: 'CLIENT' },
      { key: 'INFLUENCER', role: 'INFLUENCER' },
      { key: 'target', role: 'INFLUENCER' },
    ]);
    for (const role of ROLE_KEYS) tokens.set(role, (await login(ctx, org.members[role]!)).accessToken);
  });
  afterAll(async () => ctx.close());

  const cases = ENDPOINTS.flatMap((e) => ROLE_KEYS.map((role) => [e.name, role, e] as const));

  it.each(cases)('%s como %s', async (_name, role, endpoint) => {
    const res = await endpoint.call(ctx.http, tokens.get(role)!, org);
    const allowed = roleHasPermission(role, endpoint.permission) !== null;
    if (allowed) {
      expect([200, 201, 204, 404, 422]).toContain(res.status);
    } else {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
  });

  it('rotas autenticadas sem permissão específica (/me) são acessíveis a todos os papéis', async () => {
    for (const role of ROLE_KEYS) {
      await request(ctx.http).get('/v1/me').set(bearer(tokens.get(role)!)).expect(200);
    }
  });

  it('cliente lista apenas usuários do perfil Cliente (escopo OWN)', async () => {
    const res = await request(ctx.http).get('/v1/users').set(bearer(tokens.get('CLIENT')!)).expect(200);
    expect(res.body.data.every((m: { role: string }) => m.role === 'CLIENT')).toBe(true);
    expect(res.body.data).toHaveLength(1);
  });
});
