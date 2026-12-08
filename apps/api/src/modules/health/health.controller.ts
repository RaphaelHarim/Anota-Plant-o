import { Controller, Get, Inject, Module, ServiceUnavailableException } from '@nestjs/common';
import type Redis from 'ioredis';
import { Public } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS } from '../../redis/redis.module';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Public()
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  async ready() {
    const checks = await Promise.allSettled([this.prisma.ping(), this.redis.ping()]);
    const [db, cache] = checks.map((c) => (c.status === 'fulfilled' ? 'ok' : 'error'));
    if (db !== 'ok' || cache !== 'ok') {
      throw new ServiceUnavailableException({ status: 'error', checks: { database: db, redis: cache } });
    }
    return { status: 'ok', checks: { database: db, redis: cache } };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
