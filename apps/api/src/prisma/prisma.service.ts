import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { ENV, Env } from '../config/env';

export type Tx = Prisma.TransactionClient;

export interface TenantContext {
  organizationId: string;
  userId: string;
}

/**
 * Acesso ao banco com dois papéis distintos:
 *
 * - `tenant(ctx, fn)`: papel `anota_app`, sujeito a Row Level Security. Abre uma transação,
 *   define `app.org_id`/`app.user_id` com SET LOCAL e executa `fn`. É o caminho padrão
 *   de TODA operação de negócio.
 * - `system(fn)`: papel `anota_system` (BYPASSRLS). Uso restrito a fluxos de plataforma
 *   que ainda não têm tenant definido (login, refresh, convites, recuperação de senha,
 *   bootstrap) e a verificações de saúde. Não use em módulos de negócio.
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  private readonly appClient: PrismaClient;
  private readonly systemClient: PrismaClient;

  constructor(@Inject(ENV) env: Env) {
    const log: Prisma.LogLevel[] = env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'];
    this.appClient = new PrismaClient({ datasourceUrl: env.DATABASE_URL, log });
    this.systemClient = new PrismaClient({ datasourceUrl: env.SYSTEM_DATABASE_URL, log });
  }

  async tenant<T>(
    ctx: TenantContext,
    fn: (tx: Tx) => Promise<T>,
    options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    return this.appClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.org_id', ${ctx.organizationId}, true), set_config('app.user_id', ${ctx.userId}, true)`;
      return fn(tx);
    }, options);
  }

  async system<T>(
    fn: (tx: Tx) => Promise<T>,
    options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    return this.systemClient.$transaction(fn, options);
  }

  async ping(): Promise<void> {
    await this.systemClient.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.appClient.$disconnect(), this.systemClient.$disconnect()]);
  }
}
