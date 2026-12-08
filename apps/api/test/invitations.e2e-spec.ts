import request from 'supertest';
import { bearer, createOrg, createTestContext, DEFAULT_PASSWORD, login, resetState, TestContext } from './helpers/app';

const tokenFrom = (text: string) => decodeURIComponent(/\/convite\/([^\s]+)/.exec(text)![1]!);

describe('Convites e cadastro', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(async () => ctx.close());
  beforeEach(async () => resetState(ctx));

  async function invite(accessToken: string, email: string, role: string) {
    const res = await request(ctx.http).post('/v1/invitations').set(bearer(accessToken)).send({ email, role });
    await new Promise((r) => setTimeout(r, 30));
    return res;
  }

  it('novo usuário: convite → consulta pública → aceite com nome/senha → já autenticado', async () => {
    const org = await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
    const { accessToken } = await login(ctx, org.members.admin!);

    const created = await invite(accessToken, 'Creator.Novo@Exemplo.com', 'INFLUENCER');
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ email: 'creator.novo@exemplo.com', role: 'INFLUENCER', status: 'PENDING' });
    expect(created.body).not.toHaveProperty('tokenHash');

    const mail = ctx.emails.lastTo('creator.novo@exemplo.com');
    expect(mail?.subject).toContain('Convite para Org alpha');
    expect(mail?.html).not.toContain('<script');
    const token = tokenFrom(mail!.text);

    const inspect = await request(ctx.http).get(`/v1/auth/invitations/${token}`).expect(200);
    expect(inspect.body).toMatchObject({ email: 'creator.novo@exemplo.com', role: 'INFLUENCER', accountExists: false });

    const noTerms = await request(ctx.http).post(`/v1/auth/invitations/${token}/accept`).send({ name: 'Creator Novo', password: 'Senha#Forte2027' });
    expect(noTerms.status).toBe(422);

    const weak = await request(ctx.http)
      .post(`/v1/auth/invitations/${token}/accept`)
      .send({ name: 'Creator Novo', password: 'aaaaaaaaaa', acceptTerms: true });
    expect(weak.status).toBe(422);

    const accepted = await request(ctx.http)
      .post(`/v1/auth/invitations/${token}/accept`)
      .set('X-Client-Type', 'mobile')
      .send({ name: 'Creator Novo', password: 'Senha#Forte2027', acceptTerms: true })
      .expect(200);
    expect(accepted.body).toMatchObject({ status: 'AUTHENTICATED', role: 'INFLUENCER', organization: { id: org.id } });

    const me = await request(ctx.http).get('/v1/me').set(bearer(accepted.body.accessToken)).expect(200);
    expect(me.body.user.email).toBe('creator.novo@exemplo.com');
    expect(me.body.user.emailVerifiedAt).not.toBeNull();

    const consents = await ctx.system.consent.findMany({ where: { userId: me.body.user.id } });
    expect(consents.map((c) => c.purpose).sort()).toEqual(['PRIVACY_POLICY', 'TERMS_OF_USE']);

    // Uso único
    await request(ctx.http).get(`/v1/auth/invitations/${token}`).expect(404);
    const again = await request(ctx.http)
      .post(`/v1/auth/invitations/${token}/accept`)
      .send({ name: 'Outro', password: 'Senha#Forte2027', acceptTerms: true })
      .expect(404);
    expect(again.body.code).toBe('INVITATION_INVALID');
  });

  it('usuário existente confirma a própria senha para entrar em nova organização', async () => {
    await createOrg(ctx, 'alpha', [{ key: 'x', role: 'MANAGER', email: 'gestor@agencia.dev' }]);
    const beta = await createOrg(ctx, 'beta', [{ key: 'admin', role: 'ADMIN' }]);
    const { accessToken } = await login(ctx, beta.members.admin!);
    await invite(accessToken, 'gestor@agencia.dev', 'MANAGER');
    const token = tokenFrom(ctx.emails.lastTo('gestor@agencia.dev')!.text);

    const inspect = await request(ctx.http).get(`/v1/auth/invitations/${token}`).expect(200);
    expect(inspect.body.accountExists).toBe(true);

    await request(ctx.http).post(`/v1/auth/invitations/${token}/accept`).send({ password: 'senha-errada-123', acceptTerms: true }).expect(401);
    // Falha não consome o convite
    const ok = await request(ctx.http)
      .post(`/v1/auth/invitations/${token}/accept`)
      .send({ password: DEFAULT_PASSWORD, acceptTerms: true })
      .expect(200);
    expect(ok.body.organization.id).toBe(beta.id);

    const loginAgain = await request(ctx.http).post('/v1/auth/login').send({ email: 'gestor@agencia.dev', password: DEFAULT_PASSWORD }).expect(200);
    expect(loginAgain.body.status).toBe('ORGANIZATION_SELECTION_REQUIRED');
  });

  it('gestor convida creators e clientes, mas não administradores', async () => {
    const org = await createOrg(ctx, 'alpha', [{ key: 'm', role: 'MANAGER' }]);
    const { accessToken } = await login(ctx, org.members.m!);
    expect((await invite(accessToken, 'c1@ex.com', 'INFLUENCER')).status).toBe(201);
    expect((await invite(accessToken, 'cli@ex.com', 'CLIENT')).status).toBe(201);
    const admin = await invite(accessToken, 'adm@ex.com', 'ADMIN');
    expect(admin.status).toBe(403);
  });

  it('não convida quem já é membro e reenvio substitui o convite pendente', async () => {
    const org = await createOrg(ctx, 'alpha', [
      { key: 'admin', role: 'ADMIN' },
      { key: 'c', role: 'CLIENT' },
    ]);
    const { accessToken } = await login(ctx, org.members.admin!);
    expect((await invite(accessToken, 'c@alpha.test', 'CLIENT')).status).toBe(409);

    await invite(accessToken, 'novo@ex.com', 'CLIENT');
    const firstToken = tokenFrom(ctx.emails.lastTo('novo@ex.com')!.text);
    await invite(accessToken, 'novo@ex.com', 'INFLUENCER');
    await request(ctx.http).get(`/v1/auth/invitations/${firstToken}`).expect(404);

    const list = await request(ctx.http).get('/v1/invitations').set(bearer(accessToken)).expect(200);
    const forEmail = list.body.data.filter((i: { email: string }) => i.email === 'novo@ex.com');
    expect(forEmail.map((i: { status: string }) => i.status).sort()).toEqual(['PENDING', 'REVOKED']);
  });

  it('convite revogado ou expirado não pode ser usado', async () => {
    const org = await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
    const { accessToken } = await login(ctx, org.members.admin!);
    const created = await invite(accessToken, 'r@ex.com', 'CLIENT');
    const token = tokenFrom(ctx.emails.lastTo('r@ex.com')!.text);

    await request(ctx.http).delete(`/v1/invitations/${created.body.id}`).set(bearer(accessToken)).expect(200);
    await request(ctx.http).delete(`/v1/invitations/${created.body.id}`).set(bearer(accessToken)).expect(409);
    await request(ctx.http)
      .post(`/v1/auth/invitations/${token}/accept`)
      .send({ name: 'Rafa', password: 'Senha#Forte2027', acceptTerms: true })
      .expect(404);

    await invite(accessToken, 'e@ex.com', 'CLIENT');
    const expiredToken = tokenFrom(ctx.emails.lastTo('e@ex.com')!.text);
    await ctx.system.invitation.updateMany({ where: { email: 'e@ex.com' }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await request(ctx.http).get(`/v1/auth/invitations/${expiredToken}`).expect(404);
    const list = await request(ctx.http).get('/v1/invitations?status=PENDING').set(bearer(accessToken)).expect(200);
    expect(list.body.data.find((i: { email: string }) => i.email === 'e@ex.com').status).toBe('EXPIRED');
  });

  it('token de convite é armazenado apenas como hash', async () => {
    const org = await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
    const { accessToken } = await login(ctx, org.members.admin!);
    await invite(accessToken, 'h@ex.com', 'CLIENT');
    const token = tokenFrom(ctx.emails.lastTo('h@ex.com')!.text);
    const row = await ctx.system.invitation.findFirstOrThrow({ where: { email: 'h@ex.com' } });
    expect(row.tokenHash).not.toContain(token);
    expect(row.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
