import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ENV, Env } from '../config/env';
import { hmacIp } from '../common/crypto';
import { RateLimitService } from '../modules/rate-limit/rate-limit.service';

/** Limite grosso por IP para todas as rotas (proteção contra abuso). Limites finos ficam nos fluxos sensíveis. */
@Injectable()
export class GlobalRateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimit: RateLimitService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const key = hmacIp(req.ip, this.env.IP_HASH_SECRET) ?? 'unknown';
    await this.rateLimit.consume({ name: 'global', limit: this.env.RATE_LIMIT_GLOBAL_PER_MINUTE, windowSeconds: 60 }, key);
    return true;
  }
}
