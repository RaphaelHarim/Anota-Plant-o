import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { AppError } from '../../common/errors/app-error';
import { REDIS } from '../../redis/redis.module';

const SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {current, redis.call('PTTL', KEYS[1])}
`;

export interface RateLimitRule {
  /** Identificador da regra (ex.: "login"). */
  name: string;
  limit: number;
  windowSeconds: number;
}

/** Limitador de janela fixa em Redis (atômico via Lua). */
@Injectable()
export class RateLimitService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async consume(rule: RateLimitRule, key: string): Promise<{ remaining: number; resetMs: number }> {
    const redisKey = `rl:${rule.name}:${key}`;
    const [count, ttl] = (await this.redis.eval(SCRIPT, 1, redisKey, String(rule.windowSeconds * 1000))) as [
      number,
      number,
    ];
    const resetMs = ttl > 0 ? ttl : rule.windowSeconds * 1000;
    if (count > rule.limit) {
      throw new AppError(429, 'RATE_LIMITED', 'Tente novamente mais tarde', undefined, {
        'Retry-After': String(Math.ceil(resetMs / 1000)),
      });
    }
    return { remaining: rule.limit - count, resetMs };
  }

  async reset(rule: RateLimitRule, key: string): Promise<void> {
    await this.redis.del(`rl:${rule.name}:${key}`);
  }
}

export const RATE_LIMITS = {
  loginPerAccount: { name: 'login-account', limit: 5, windowSeconds: 15 * 60 },
  loginPerIp: { name: 'login-ip', limit: 30, windowSeconds: 15 * 60 },
  passwordForgot: { name: 'pwd-forgot', limit: 5, windowSeconds: 15 * 60 },
  tokenRedeem: { name: 'token-redeem', limit: 20, windowSeconds: 15 * 60 },
  refresh: { name: 'refresh', limit: 60, windowSeconds: 60 },
} satisfies Record<string, RateLimitRule>;
