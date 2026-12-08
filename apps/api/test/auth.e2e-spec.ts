import request from 'supertest';
import { bearer, createOrg, createTestContext, DEFAULT_PASSWORD, login, resetState, TestContext } from './helpers/app';

describe('Autenticação e sessões', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(async () => ctx.close());
  beforeEach(async () => resetState(ctx));

  describe('login', () => {
    it('autentica e retorna perfil, organização e papel', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
      const res = await request(ctx.http)
        .post('/v1/auth/login')
        .set('X-Client-Type', 'mobile')
        .send({ email: '  ADMIN@alpha.test ', password: DEFAULT_PASSWORD })
        .expect(200);

      expect(res.body).toMatchObject({
        status: 'AUTHENTICATED',
        role: 'ADMIN',
        organization: { id: org.id, slug: 'alpha' },
        user: { email: 'admin@alpha.test' },
      });
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.refreshToken).toEqual(expect.any(String));
      expect(res.body.user).not.toHaveProperty('passwordHash');

      const audit = await ctx.system.auditLog.findFirst({ where: { action: 'auth.login', organizationId: org.id } });
      expect(audit).not.toBeNull();
    });

    it('responde de forma idêntica para senha errada e e-mail inexistente', async () => {
      await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
      const wrongPassword = await request(ctx.http).post('/v1/auth/login').send({ email: 'admin@alpha.test', password: 'errada-123456' });
      const unknownEmail = await request(ctx.http).post('/v1/auth/login').send({ email: 'ninguem@alpha.test', password: 'errada-123456' });
      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(wrongPassword.body.code).toBe('INVALID_CREDENTIALS');
      expect(unknownEmail.body).toEqual(wrongPassword.body);
      expect(wrongPassword.headers['content-type']).toContain('application/problem+json');
    });

    it('valida a entrada', async () => {
      const res = await request(ctx.http).post('/v1/auth/login').send({ email: 'nao-e-email', password: '' }).expect(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(['email', 'password']);
    });

    it('limita tentativas por conta (5 em 15 min)', async () => {
      await createOrg(ctx, 'alpha', [{ key: 'admin', role: 'ADMIN' }]);
      for (let i = 0; i < 5; i++) {
        await request(ctx.http).post('/v1/auth/login').send({ email: 'admin@alpha.test', password: 'errada-123456' }).expect(401);
      }
      const blocked = await request(ctx.http).post('/v1/auth/login').send({ email: 'admin@alpha.test', password: DEFAULT_PASSWORD });
      expect(blocked.status).toBe(429);
      expect(blocked.body.code).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('nega acesso a membro suspenso', async () => {
      await createOrg(ctx, 'alpha', [{ key: 'm', role: 'MANAGER', status: 'SUSPENDED' }]);
      const res = await request(ctx.http).post('/v1/auth/login').send({ email: 'm@alpha.test', password: DEFAULT_PASSWORD }).expect(403);
      expect(res.body.code).toBe('NO_ACTIVE_MEMBERSHIP');
    });

    it('exige escolha de organização quando o usuário pertence a várias', async () => {
      const a = await createOrg(ctx, 'alpha', [{ key: 'x', role: 'MANAGER', email: 'multi@test.dev' }]);
      const b = await createOrg(ctx, 'beta', [{ key: 'x', role: 'CLIENT', email: 'multi@test.dev' }]);

      const first = await request(ctx.http).post('/v1/auth/login').send({ email: 'multi@test.dev', password: DEFAULT_PASSWORD }).expect(200);
      expect(first.body.status).toBe('ORGANIZATION_SELECTION_REQUIRED');
      expect(first.body).not.toHaveProperty('accessToken');
      expect(first.body.organizations.map((o: { id: string }) => o.id).sort()).toEqual([a.id, b.id].sort());

      const selected = await request(ctx.http)
        .post('/v1/auth/select-organization')
        .set('X-Client-Type', 'mobile')
        .send({ selectionToken: first.body.selectionToken, organizationId: b.id })
        .expect(200);
      expect(selected.body).toMatchObject({ role: 'CLIENT', organization: { id: b.id } });

      // Não pode escolher organização da qual não participa.
      const other = await createOrg(ctx, 'gamma', [{ key: 'y', role: 'ADMIN' }]);
      await request(ctx.http)
        .post('/v1/auth/select-organization')
        .send({ selectionToken: first.body.selectionToken, organizationId: other.id })
        .expect(403);

      // Troca de organização com sessão ativa encerra a sessão anterior.
      const switched = await request(ctx.http)
        .post('/v1/auth/switch-organization')
        .set(bearer(selected.body.accessToken))
        .set('X-Client-Type', 'mobile')
        .send({ organizationId: a.id })
        .expect(200);
      expect(switched.body).toMatchObject({ role: 'MANAGER', organization: { id: a.id } });
      const old = await request(ctx.http).get('/v1/me').set(bearer(selected.body.accessToken));
      expect(old.status).toBe(401);
      expect(old.body.code).toBe('SESSION_REVOKED');
    });

    it('rejeita token de seleção adulterado', async () => {
      const a = await createOrg(ctx, 'alpha', [{ key: 'x', role: 'ADMIN' }]);
      await request(ctx.http)
        .post('/v1/auth/select-organization')
        .send({ selectionToken: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.assinatura-falsa', organizationId: a.id })
        .expect(401);
    });
  });

  describe('access token', () => {
    it('é obrigatório e precisa ser válido', async () => {
      await request(ctx.http).get('/v1/me').expect(401);
      const res = await request(ctx.http).get('/v1/me').set(bearer('token.invalido.aqui')).expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });

    it('/me retorna permissões efetivas do papel', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'c', role: 'CLIENT' }]);
      const { accessToken } = await login(ctx, org.members.c!);
      const res = await request(ctx.http).get('/v1/me').set(bearer(accessToken)).expect(200);
      expect(res.body.role).toBe('CLIENT');
      expect(res.body.permissions['content.approve']).toBe('ALL');
      expect(res.body.permissions['user.read']).toBe('OWN');
      expect(res.body.permissions).not.toHaveProperty('payment.approve');
      expect(res.body.organizations).toHaveLength(1);
    });

    it('fica inválido quando o papel do membro muda (versão de permissões)', async () => {
      const org = await createOrg(ctx, 'alpha', [
        { key: 'admin', role: 'ADMIN' },
        { key: 'm', role: 'MANAGER' },
      ]);
      const admin = await login(ctx, org.members.admin!);
      const manager = await login(ctx, org.members.m!);

      await request(ctx.http)
        .patch(`/v1/users/${org.members.m!.membershipId}`)
        .set(bearer(admin.accessToken))
        .send({ role: 'CLIENT' })
        .expect(200);

      const stale = await request(ctx.http).get('/v1/me').set(bearer(manager.accessToken)).expect(401);
      expect(stale.body.code).toBe('SESSION_EXPIRED');

      // O refresh emite token com o novo papel.
      const refreshed = await request(ctx.http)
        .post('/v1/auth/refresh')
        .set('X-Client-Type', 'mobile')
        .send({ refreshToken: manager.refreshToken })
        .expect(200);
      const me = await request(ctx.http).get('/v1/me').set(bearer(refreshed.body.accessToken)).expect(200);
      expect(me.body.role).toBe('CLIENT');
    });
  });

  describe('refresh token', () => {
    it('rotaciona a cada uso', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'a', role: 'ADMIN' }]);
      const first = await login(ctx, org.members.a!);
      const r1 = await request(ctx.http)
        .post('/v1/auth/refresh')
        .set('X-Client-Type', 'mobile')
        .send({ refreshToken: first.refreshToken })
        .expect(200);
      expect(r1.body.refreshToken).not.toBe(first.refreshToken);
      await request(ctx.http).get('/v1/me').set(bearer(r1.body.accessToken)).expect(200);

      const stored = await ctx.system.refreshToken.findMany();
      expect(stored.every((t) => !t.tokenHash.includes(first.refreshToken))).toBe(true);
    });

    it('reuso de refresh token já rotacionado revoga a sessão inteira e alerta o usuário', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'a', role: 'ADMIN' }]);
      const first = await login(ctx, org.members.a!);
      const r1 = await request(ctx.http)
        .post('/v1/auth/refresh')
        .set('X-Client-Type', 'mobile')
        .send({ refreshToken: first.refreshToken })
        .expect(200);

      const reuse = await request(ctx.http)
        .post('/v1/auth/refresh')
        .set('X-Client-Type', 'mobile')
        .send({ refreshToken: first.refreshToken })
        .expect(401);
      expect(reuse.body.code).toBe('TOKEN_REUSE_DETECTED');

      // O token legítimo mais recente também deixa de funcionar.
      const legit = await request(ctx.http)
        .post('/v1/auth/refresh')
        .set('X-Client-Type', 'mobile')
        .send({ refreshToken: r1.body.refreshToken })
        .expect(401);
      expect(legit.body.code).toBe('SESSION_REVOKED');
      await request(ctx.http).get('/v1/me').set(bearer(r1.body.accessToken)).expect(401);

      const session = await ctx.system.session.findFirstOrThrow();
      expect(session.revokeReason).toBe('REFRESH_TOKEN_REUSE');
      await new Promise((r) => setTimeout(r, 50));
      expect(ctx.emails.lastTo('a@alpha.test')?.subject).toContain('Alerta de segurança');
    });

    it('web: usa cookie HttpOnly/Secure/SameSite=Strict e exige header anti-CSRF', async () => {
      await createOrg(ctx, 'alpha', [{ key: 'a', role: 'ADMIN' }]);
      const res = await request(ctx.http).post('/v1/auth/login').send({ email: 'a@alpha.test', password: DEFAULT_PASSWORD }).expect(200);
      expect(res.body).not.toHaveProperty('refreshToken');
      const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('ap_rt='));
      expect(setCookie).toBeDefined();
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/Secure/i);
      expect(setCookie).toMatch(/SameSite=Strict/i);
      expect(setCookie).toMatch(/Path=\/v1\/auth/i);
      const cookie = setCookie!.split(';')[0]!;

      const noCsrf = await request(ctx.http).post('/v1/auth/refresh').set('Cookie', cookie).expect(403);
      expect(noCsrf.body.code).toBe('CSRF_FAILED');

      await request(ctx.http)
        .post('/v1/auth/refresh')
        .set('Cookie', cookie)
        .set('X-Requested-With', 'fetch')
        .set('Origin', 'https://site-malicioso.example')
        .expect(403);

      const ok = await request(ctx.http)
        .post('/v1/auth/refresh')
        .set('Cookie', cookie)
        .set('X-Requested-With', 'fetch')
        .set('Origin', 'https://app.anotaplantao.test')
        .expect(200);
      expect(ok.body.accessToken).toEqual(expect.any(String));
    });
  });

  describe('logout', () => {
    it('encerra apenas a sessão atual', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'a', role: 'ADMIN' }]);
      const phone = await login(ctx, org.members.a!);
      const laptop = await login(ctx, org.members.a!);

      const sessions = await request(ctx.http).get('/v1/me/sessions').set(bearer(phone.accessToken)).expect(200);
      expect(sessions.body.data).toHaveLength(2);
      expect(sessions.body.data.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

      await request(ctx.http).post('/v1/auth/logout').set(bearer(phone.accessToken)).expect(204);
      await request(ctx.http).get('/v1/me').set(bearer(phone.accessToken)).expect(401);
      await request(ctx.http).post('/v1/auth/refresh').set('X-Client-Type', 'mobile').send({ refreshToken: phone.refreshToken }).expect(401);
      await request(ctx.http).get('/v1/me').set(bearer(laptop.accessToken)).expect(200);
    });

    it('logout-all encerra todas as sessões do usuário', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'a', role: 'ADMIN' }]);
      const s1 = await login(ctx, org.members.a!);
      const s2 = await login(ctx, org.members.a!);
      const res = await request(ctx.http).post('/v1/auth/logout-all').set(bearer(s1.accessToken)).expect(200);
      expect(res.body.revoked).toBe(2);
      await request(ctx.http).get('/v1/me').set(bearer(s2.accessToken)).expect(401);
    });

    it('usuário revoga outra sessão própria, mas não sessão alheia', async () => {
      const org = await createOrg(ctx, 'alpha', [
        { key: 'a', role: 'ADMIN' },
        { key: 'b', role: 'MANAGER' },
      ]);
      const a1 = await login(ctx, org.members.a!);
      const a2 = await login(ctx, org.members.a!);
      await login(ctx, org.members.b!);
      const bSession = await ctx.system.session.findFirstOrThrow({ where: { userId: org.members.b!.userId } });
      const a2Session = await ctx.system.session.findFirstOrThrow({ where: { userId: org.members.a!.userId, id: { not: undefined } }, orderBy: { createdAt: 'desc' } });

      await request(ctx.http).delete(`/v1/me/sessions/${bSession.id}`).set(bearer(a1.accessToken)).expect(404);
      await request(ctx.http).delete(`/v1/me/sessions/${a2Session.id}`).set(bearer(a1.accessToken)).expect(204);
      await request(ctx.http).get('/v1/me').set(bearer(a2.accessToken)).expect(401);
    });
  });

  describe('recuperação de senha', () => {
    const tokenFrom = (text: string) => decodeURIComponent(/token=([^\s]+)/.exec(text)![1]!);

    it('fluxo completo: e-mail, redefinição, revogação de sessões e token de uso único', async () => {
      const org = await createOrg(ctx, 'alpha', [{ key: 'a', role: 'ADMIN' }]);
      const session = await login(ctx, org.members.a!);

      await request(ctx.http).post('/v1/auth/password/forgot').send({ email: 'a@alpha.test' }).expect(202);
      await new Promise((r) => setTimeout(r, 50));
      const mail = ctx.emails.lastTo('a@alpha.test');
      expect(mail?.subject).toContain('Redefinição de senha');
      const token = tokenFrom(mail!.text);

      const weak = await request(ctx.http).post('/v1/auth/password/reset').send({ token, newPassword: '1234567890' }).expect(422);
      expect(weak.body.code).toBe('VALIDATION_FAILED');

      await request(ctx.http).post('/v1/auth/password/reset').send({ token, newPassword: 'NovaSenha#Forte2027' }).expect(204);
      await request(ctx.http).get('/v1/me').set(bearer(session.accessToken)).expect(401);
      await request(ctx.http).post('/v1/auth/password/reset').send({ token, newPassword: 'OutraSenha#Forte2027' }).expect(400);

      await request(ctx.http).post('/v1/auth/login').send({ email: 'a@alpha.test', password: DEFAULT_PASSWORD }).expect(401);
      await request(ctx.http).post('/v1/auth/login').send({ email: 'a@alpha.test', password: 'NovaSenha#Forte2027' }).expect(200);
    });

    it('não revela se o e-mail existe', async () => {
      const res = await request(ctx.http).post('/v1/auth/password/forgot').send({ email: 'inexistente@alpha.test' }).expect(202);
      expect(res.body.message).toContain('Se o e-mail estiver cadastrado');
      await new Promise((r) => setTimeout(r, 50));
      expect(ctx.emails.sent).toHaveLength(0);
    });

    it('rejeita token inválido', async () => {
      const res = await request(ctx.http)
        .post('/v1/auth/password/reset')
        .send({ token: 'x'.repeat(43), newPassword: 'NovaSenha#Forte2027' })
        .expect(400);
      expect(res.body.code).toBe('TOKEN_INVALID');
    });
  });

  describe('infraestrutura HTTP', () => {
    it('health check', async () => {
      await request(ctx.http).get('/v1/health/live').expect(200);
      const ready = await request(ctx.http).get('/v1/health/ready').expect(200);
      expect(ready.body.checks).toEqual({ database: 'ok', redis: 'ok' });
    });

    it('rota inexistente retorna problem+json 404 e headers de segurança', async () => {
      const res = await request(ctx.http).get('/v1/nao-existe').expect(404);
      expect(res.body.code).toBe('NOT_FOUND');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-request-id']).toEqual(expect.any(String));
    });

    it('JSON malformado retorna 400', async () => {
      const res = await request(ctx.http).post('/v1/auth/login').set('Content-Type', 'application/json').send('{"email":').expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
  });
});
