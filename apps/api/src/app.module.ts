import { Module, RequestMethod } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { ConfigModule } from './config/config.module';
import { ENV, Env } from './config/env';
import { ProblemDetailsFilter } from './common/errors/problem-details.filter';
import { AccessGuard } from './guards/access.guard';
import { GlobalRateLimitGuard } from './guards/global-rate-limit.guard';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { CommercialTermsModule } from './modules/commercial-terms/commercial-terms.controller';
import { EmailModule } from './modules/email/email.module';
import { HealthModule } from './modules/health/health.controller';
import { InvitationsModule } from './modules/invitations/invitations.module';
import { MeModule } from './modules/me/me.controller';
import { OrganizationsModule } from './modules/organizations/organizations.controller';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module';
import { UsersModule } from './modules/users/users.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({
        // Sintaxe de curinga do Express 5 / path-to-regexp v8.
        forRoutes: [{ path: '{*splat}', method: RequestMethod.ALL }],
        pinoHttp: {
          level: env.LOG_LEVEL,
          genReqId: (req, res) => {
            const incoming = req.headers['x-request-id'];
            const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
            res.setHeader('x-request-id', id);
            return id;
          },
          // Nunca registrar credenciais, tokens ou cookies.
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
              'req.body.password',
              'req.body.newPassword',
              'req.body.refreshToken',
              'req.body.token',
            ],
            censor: '[REDACTED]',
          },
          // Não registrar o token de convite presente na URL.
          serializers: {
            req: (req: { method: string; url: string; id: unknown }) => ({
              id: req.id,
              method: req.method,
              url: req.url.replace(/(invitations\/)[^/?]+/, '$1[REDACTED]'),
            }),
          },
          transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined,
          autoLogging: { ignore: (req) => req.url?.startsWith('/v1/health') ?? false },
        },
      }),
    }),
    PrismaModule,
    RedisModule,
    RateLimitModule,
    AuditModule,
    EmailModule,
    AuthModule,
    InvitationsModule,
    UsersModule,
    OrganizationsModule,
    CommercialTermsModule,
    MeModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_GUARD, useClass: GlobalRateLimitGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AppModule {}
