/**
 * Ambiente dos testes e2e. Pode ser sobrescrito por variáveis TEST_* (ex.: no CI).
 * Usa o banco anota_test e o índice 15 do Redis — nunca o banco de desenvolvimento.
 */
const { generateKeyPairSync } = require('node:crypto');

const host = process.env.TEST_DB_HOST ?? 'localhost:5432';
const db = process.env.TEST_DB_NAME ?? 'anota_test';
const { privateKey, publicKey } = generateKeyPairSync('ed25519');

Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_OWNER_URL: `postgresql://anota_owner:${process.env.TEST_OWNER_PASSWORD ?? 'owner_dev_password'}@${host}/${db}`,
  SHADOW_DATABASE_URL: `postgresql://anota_owner:${process.env.TEST_OWNER_PASSWORD ?? 'owner_dev_password'}@${host}/${process.env.TEST_SHADOW_DB_NAME ?? 'anota_shadow'}`,
  DATABASE_URL: `postgresql://anota_app:${process.env.TEST_APP_PASSWORD ?? 'app_dev_password'}@${host}/${db}`,
  SYSTEM_DATABASE_URL: `postgresql://anota_system:${process.env.TEST_SYSTEM_PASSWORD ?? 'system_dev_password'}@${host}/${db}`,
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15',
  JWT_PRIVATE_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
  JWT_PUBLIC_KEY: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  IP_HASH_SECRET: 'test-ip-hash-secret-with-at-least-32-chars',
  WEB_APP_URL: 'https://app.anotaplantao.test',
  CORS_ORIGINS: 'https://app.anotaplantao.test',
  COOKIE_SECURE: 'true',
  EMAIL_TRANSPORT: 'memory',
  RATE_LIMIT_GLOBAL_PER_MINUTE: '100000',
});
