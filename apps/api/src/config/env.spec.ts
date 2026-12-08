import { generateKeyPairSync } from 'node:crypto';
import { loadEnv } from './env';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const base = {
  DATABASE_URL: 'postgresql://anota_app:x@localhost:5432/anota',
  SYSTEM_DATABASE_URL: 'postgresql://anota_system:x@localhost:5432/anota',
  REDIS_URL: 'redis://localhost:6379',
  JWT_PRIVATE_KEY: Buffer.from(privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()).toString('base64'),
  JWT_PUBLIC_KEY: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  IP_HASH_SECRET: 'a'.repeat(32),
  WEB_APP_URL: 'https://app.exemplo.com',
  SMTP_URL: 'smtp://localhost:1025',
};

describe('loadEnv', () => {
  it('aceita PEM direto ou em base64', () => {
    const env = loadEnv(base);
    expect(env.JWT_PRIVATE_KEY).toContain('-----BEGIN PRIVATE KEY-----');
    expect(env.JWT_PUBLIC_KEY).toContain('-----BEGIN PUBLIC KEY-----');
    expect(env.COOKIE_SECURE).toBe(true);
  });

  it('exige segredo de IP forte e SMTP quando o transporte é smtp', () => {
    expect(() => loadEnv({ ...base, IP_HASH_SECRET: 'curto' })).toThrow(/IP_HASH_SECRET/);
    expect(() => loadEnv({ ...base, SMTP_URL: undefined })).toThrow(/SMTP_URL/);
  });

  it('impõe regras de produção', () => {
    const prod = { ...base, NODE_ENV: 'production' };
    expect(() => loadEnv({ ...prod, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    expect(() => loadEnv({ ...prod, EMAIL_TRANSPORT: 'memory' })).toThrow(/EMAIL_TRANSPORT/);
    expect(() => loadEnv({ ...prod, WEB_APP_URL: 'http://app.exemplo.com' })).toThrow(/WEB_APP_URL/);
    expect(() => loadEnv({ ...prod, SYSTEM_DATABASE_URL: base.DATABASE_URL })).toThrow(/SYSTEM_DATABASE_URL/);
    expect(() => loadEnv(prod)).not.toThrow();
  });
});
