import { createHash, createHmac, randomBytes } from 'node:crypto';

/** Token opaco de alta entropia (256 bits), seguro para URL. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Hash usado para armazenar tokens opacos (refresh, convite, reset). */
export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Pseudonimiza IPs (LGPD): nunca armazenamos o IP bruto. */
export function hmacIp(ip: string | undefined, secret: string): string | null {
  if (!ip) return null;
  return createHmac('sha256', secret).update(ip).digest('hex').slice(0, 32);
}
