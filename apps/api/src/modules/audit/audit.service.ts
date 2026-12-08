import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ENV, Env } from '../../config/env';
import { hmacIp } from '../../common/crypto';
import type { RequestMeta } from '../../common/http/request-meta';
import type { Tx } from '../../prisma/prisma.service';

export interface AuditEntry {
  organizationId: string | null;
  actorUserId: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEYS = /password|token|secret|hash|document|pix|cpf|cnpj/i;

/** Remove campos sensíveis antes de gravar snapshots de auditoria. */
export function maskSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSensitive);
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SENSITIVE_KEYS.test(k) ? '[REDACTED]' : maskSensitive(v),
      ]),
    );
  }
  if (typeof value === 'bigint') return value.toString();
  return value;
}

const toJson = (v: unknown): Prisma.InputJsonValue | undefined =>
  v === undefined ? undefined : (maskSensitive(v) as Prisma.InputJsonValue);

/**
 * Grava auditoria NA MESMA transação da operação auditada: se a operação falhar,
 * a auditoria também não é gravada, e vice-versa.
 */
@Injectable()
export class AuditService {
  constructor(@Inject(ENV) private readonly env: Env) {}

  async record(tx: Tx, entry: AuditEntry, meta?: RequestMeta): Promise<void> {
    await tx.auditLog.create({
      data: {
        organizationId: entry.organizationId,
        actorUserId: entry.actorUserId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: toJson(entry.before),
        after: toJson(entry.after),
        metadata: toJson(entry.metadata),
        ipHash: hmacIp(meta?.ip, this.env.IP_HASH_SECRET),
        requestId: meta?.requestId,
      },
    });
  }
}
