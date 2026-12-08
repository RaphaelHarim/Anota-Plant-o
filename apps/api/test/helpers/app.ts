import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DEFAULT_COMMERCIAL_TERMS, type RoleKey } from '@anota/domain';
import { hash } from '@node-rs/argon2';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureHttpApp } from '../../src/http-app';
import { insertTermsVersion } from '../../src/modules/commercial-terms/commercial-terms.controller';
import { EMAIL_TRANSPORT, MemoryEmailTransport } from '../../src/modules/email/email.transport';

export const DEFAULT_PASSWORD = 'Plantao#Seguro2027';

export interface TestContext {
  app: NestExpressApplication;
  http: ReturnType<NestExpressApplication['getHttpServer']>;
  emails: MemoryEmailTransport;
  /** Papel dono (DDL/TRUNCATE) — apenas para preparar e limpar o banco. */
  owner: PrismaClient;
  /** Papel de sistema (BYPASSRLS) — para montar cenários. */
  system: PrismaClient;
  redis: Redis;
  close(): Promise<void>;
}

export async function createTestContext(): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false, bufferLogs: true });
  configureHttpApp(app);
  await app.init();
  const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_OWNER_URL });
  const system = new PrismaClient({ datasourceUrl: process.env.SYSTEM_DATABASE_URL });
  const redis = new Redis(process.env.REDIS_URL!);
  return {
    app,
    http: app.getHttpServer(),
    emails: app.get(EMAIL_TRANSPORT),
    owner,
    system,
    redis,
    async close() {
      await app.close();
      await Promise.all([owner.$disconnect(), system.$disconnect(), redis.quit()]);
    },
  };
}

export async function resetState(ctx: TestContext): Promise<void> {
  const dbName = new URL(process.env.DATABASE_OWNER_URL!).pathname.slice(1);
  if (!dbName.endsWith('_test')) throw new Error(`Recusado: resetState só limpa bancos "*_test" (recebido: ${dbName})`);
  await ctx.owner.$executeRawUnsafe(
    'TRUNCATE organizations, users, memberships, sessions, refresh_tokens, invitations, password_resets, commercial_terms, consents, audit_logs CASCADE',
  );
  await ctx.redis.flushdb();
  ctx.emails.clear();
}

export interface Member {
  userId: string;
  membershipId: string;
  email: string;
  password: string;
  role: RoleKey;
}

export interface OrgFixture {
  id: string;
  slug: string;
  members: Record<string, Member>;
}

let passwordHashCache: Promise<string> | null = null;

/** Cria organização, termos iniciais e membros diretamente no banco (papel de sistema). */
export async function createOrg(
  ctx: TestContext,
  slug: string,
  members: Array<{ key: string; role: RoleKey; email?: string; status?: 'ACTIVE' | 'SUSPENDED' }>,
): Promise<OrgFixture> {
  passwordHashCache ??= hash(DEFAULT_PASSWORD);
  const passwordHash = await passwordHashCache;
  return ctx.system.$transaction(async (tx) => {
    const org = await tx.organization.create({ data: { name: `Org ${slug}`, slug } });
    await insertTermsVersion(tx, org.id, { ...DEFAULT_COMMERCIAL_TERMS, effectiveFrom: '2026-01-01', projectStartMonth: '2026-01-01' }, null);
    const result: Record<string, Member> = {};
    for (const m of members) {
      const email = (m.email ?? `${m.key}@${slug}.test`).toLowerCase();
      const role = await tx.role.findUniqueOrThrow({ where: { key: m.role } });
      const user = await tx.user.upsert({
        where: { email },
        update: {},
        create: { email, name: `Usuário ${m.key}`, passwordHash, emailVerifiedAt: new Date() },
      });
      const membership = await tx.membership.create({
        data: { organizationId: org.id, userId: user.id, roleId: role.id, status: m.status ?? 'ACTIVE' },
      });
      result[m.key] = { userId: user.id, membershipId: membership.id, email, password: DEFAULT_PASSWORD, role: m.role };
    }
    return { id: org.id, slug, members: result };
  });
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  body: Record<string, unknown>;
}

/** Login como cliente mobile (refresh token no corpo). */
export async function login(ctx: TestContext, member: Pick<Member, 'email' | 'password'>): Promise<LoginResult> {
  const res = await request(ctx.http)
    .post('/v1/auth/login')
    .set('X-Client-Type', 'mobile')
    .send({ email: member.email, password: member.password });
  if (res.status !== 200 || !res.body.accessToken) {
    throw new Error(`Login falhou (${res.status}): ${JSON.stringify(res.body)}`);
  }
  return { accessToken: res.body.accessToken, refreshToken: res.body.refreshToken, body: res.body };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
