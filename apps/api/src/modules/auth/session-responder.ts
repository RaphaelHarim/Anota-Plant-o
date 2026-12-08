import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ENV, Env } from '../../config/env';
import { AppError } from '../../common/errors/app-error';
import type { RequestMeta } from '../../common/http/request-meta';
import type { AuthenticatedResult } from './auth.service';
import type { IssuedTokens } from './session.service';

export const REFRESH_COOKIE = 'ap_rt';
const REFRESH_COOKIE_PATH = '/v1/auth';
/** Header obrigatório em requisições autenticadas por cookie (defesa CSRF junto com SameSite=Strict). */
export const CSRF_HEADER = 'x-requested-with';

/**
 * Entrega de tokens por tipo de cliente:
 * - Web: refresh token em cookie HttpOnly/Secure/SameSite=Strict restrito a /v1/auth; nunca no corpo.
 * - Mobile: refresh token no corpo, para armazenamento no SecureStore.
 * O access token vai sempre no corpo e deve ficar apenas em memória.
 */
@Injectable()
export class SessionResponder {
  constructor(@Inject(ENV) private readonly env: Env) {}

  session(result: AuthenticatedResult, meta: RequestMeta, res: Response) {
    return {
      status: result.status,
      user: result.user,
      organization: result.organization,
      role: result.role,
      ...this.tokens(result.tokens, meta, res),
    };
  }

  tokens(tokens: IssuedTokens, meta: RequestMeta, res: Response) {
    const base = { accessToken: tokens.accessToken, accessTokenExpiresAt: tokens.accessTokenExpiresAt.toISOString() };
    if (meta.clientType === 'MOBILE') {
      return { ...base, refreshToken: tokens.refreshToken, refreshTokenExpiresAt: tokens.refreshTokenExpiresAt.toISOString() };
    }
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'strict',
      path: REFRESH_COOKIE_PATH,
      expires: tokens.refreshTokenExpiresAt,
    });
    return base;
  }

  clearCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: this.env.COOKIE_SECURE, sameSite: 'strict', path: REFRESH_COOKIE_PATH });
  }

  readCookie(req: Request): string | undefined {
    this.assertCookieRequestIsSafe(req);
    const cookie = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
    return typeof cookie === 'string' ? cookie : undefined;
  }

  private assertCookieRequestIsSafe(req: Request) {
    if (!req.headers[CSRF_HEADER]) throw new AppError(403, 'CSRF_FAILED');
    const origin = req.headers.origin;
    if (origin) {
      const allowed = new Set([new URL(this.env.WEB_APP_URL).origin, ...this.env.CORS_ORIGINS]);
      if (!allowed.has(origin)) throw new AppError(403, 'CSRF_FAILED');
    }
  }
}
