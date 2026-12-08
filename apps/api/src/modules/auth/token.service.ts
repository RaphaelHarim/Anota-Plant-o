import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { RoleKey } from '@anota/domain';
import { importPKCS8, importSPKI, jwtVerify, SignJWT, errors as joseErrors, type KeyLike } from 'jose';
import { randomUUID } from 'node:crypto';
import { ENV, Env } from '../../config/env';
import { AppError } from '../../common/errors/app-error';

const ALG = 'EdDSA';
const ACCESS_AUDIENCE = 'anota-plantao:access';
const SELECTION_AUDIENCE = 'anota-plantao:org-selection';
const SELECTION_TTL_SECONDS = 120;

export interface AccessClaims {
  sub: string;
  org: string;
  mid: string;
  sid: string;
  role: RoleKey;
  ver: number;
}

@Injectable()
export class TokenService implements OnModuleInit {
  private privateKey!: KeyLike;
  private publicKey!: KeyLike;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async onModuleInit(): Promise<void> {
    this.privateKey = await importPKCS8(this.env.JWT_PRIVATE_KEY, ALG);
    this.publicKey = await importSPKI(this.env.JWT_PUBLIC_KEY, ALG);
  }

  async signAccess(claims: AccessClaims): Promise<{ token: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + this.env.ACCESS_TOKEN_TTL_SECONDS * 1000);
    const token = await new SignJWT({ org: claims.org, mid: claims.mid, sid: claims.sid, role: claims.role, ver: claims.ver })
      .setProtectedHeader({ alg: ALG, kid: this.env.JWT_KEY_ID, typ: 'JWT' })
      .setSubject(claims.sub)
      .setIssuer(this.env.JWT_ISSUER)
      .setAudience(ACCESS_AUDIENCE)
      .setIssuedAt()
      .setJti(randomUUID())
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.privateKey);
    return { token, expiresAt };
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    try {
      const { payload } = await jwtVerify(token, this.publicKey, {
        algorithms: [ALG],
        issuer: this.env.JWT_ISSUER,
        audience: ACCESS_AUDIENCE,
      });
      const { sub, org, mid, sid, role, ver } = payload as Record<string, unknown>;
      if (
        typeof sub !== 'string' ||
        typeof org !== 'string' ||
        typeof mid !== 'string' ||
        typeof sid !== 'string' ||
        typeof role !== 'string' ||
        typeof ver !== 'number'
      ) {
        throw AppError.unauthenticated();
      }
      return { sub, org, mid, sid, role: role as RoleKey, ver };
    } catch (err) {
      if (err instanceof joseErrors.JWTExpired) throw AppError.unauthenticated('SESSION_EXPIRED');
      throw AppError.unauthenticated();
    }
  }

  /** Token curto usado entre o login e a escolha de organização (usuário com várias organizações). */
  async signSelection(userId: string): Promise<string> {
    return new SignJWT({ purpose: 'org-selection' })
      .setProtectedHeader({ alg: ALG, kid: this.env.JWT_KEY_ID, typ: 'JWT' })
      .setSubject(userId)
      .setIssuer(this.env.JWT_ISSUER)
      .setAudience(SELECTION_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${SELECTION_TTL_SECONDS}s`)
      .sign(this.privateKey);
  }

  async verifySelection(token: string): Promise<string> {
    try {
      const { payload } = await jwtVerify(token, this.publicKey, {
        algorithms: [ALG],
        issuer: this.env.JWT_ISSUER,
        audience: SELECTION_AUDIENCE,
      });
      if (payload.purpose !== 'org-selection' || typeof payload.sub !== 'string') throw new Error('invalid');
      return payload.sub;
    } catch {
      throw AppError.unauthenticated('SESSION_EXPIRED', 'Faça login novamente');
    }
  }
}
