import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface RequestMeta {
  ip: string | undefined;
  userAgent: string | undefined;
  requestId: string | undefined;
  clientType: 'WEB' | 'MOBILE';
}

export function requestMetaFrom(req: Request): RequestMeta {
  const clientHeader = String(req.headers['x-client-type'] ?? '').toLowerCase();
  const ua = req.headers['user-agent'];
  return {
    ip: req.ip,
    userAgent: typeof ua === 'string' ? ua.slice(0, 300) : undefined,
    requestId: typeof req.id === 'string' ? req.id : req.id !== undefined ? String(req.id) : undefined,
    clientType: clientHeader === 'mobile' ? 'MOBILE' : 'WEB',
  };
}

export const ReqMeta = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestMeta =>
  requestMetaFrom(ctx.switchToHttp().getRequest<Request>()),
);
