import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { PermissionKey, PermissionScope, RoleKey } from '@anota/domain';
import type { Request } from 'express';
import { AppError } from '../errors/app-error';

export interface AuthContext {
  userId: string;
  organizationId: string;
  membershipId: string;
  sessionId: string;
  role: RoleKey;
  permissions: ReadonlyMap<PermissionKey, PermissionScope>;
}

declare module 'express' {
  interface Request {
    auth?: AuthContext;
  }
}

export const IS_PUBLIC = 'auth:public';
export const REQUIRED_PERMISSION = 'auth:permission';
export const AUTHENTICATED_ONLY = 'auth:authenticated-only';

/** Rota pública (sem token). Use apenas em autenticação, convites, webhooks e saúde. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Exige a permissão informada. Escopo (ALL/OWN) é verificado no service. */
export const RequirePermission = (permission: PermissionKey) => SetMetadata(REQUIRED_PERMISSION, permission);

/** Rota que exige apenas usuário autenticado (ex.: /me). Precisa ser explícito: o padrão é negar. */
export const AuthenticatedOnly = () => SetMetadata(AUTHENTICATED_ONLY, true);

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const req = ctx.switchToHttp().getRequest<Request>();
  if (!req.auth) throw AppError.unauthenticated();
  return req.auth;
});
