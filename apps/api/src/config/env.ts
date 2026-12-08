import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const pem = z
  .string()
  .min(40)
  .transform((v) => (v.includes('-----BEGIN') ? v : Buffer.from(v, 'base64').toString('utf8')))
  .refine((v) => v.includes('-----BEGIN'), { message: 'Chave PEM inválida (use PEM ou PEM em base64)' });

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3333),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** Número de proxies reversos confiáveis à frente da API (para IP real do cliente). */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),

    /** Papel anota_app — sujeito a Row Level Security. */
    DATABASE_URL: z.url(),
    /** Papel anota_system — somente fluxos de plataforma sem tenant. */
    SYSTEM_DATABASE_URL: z.url(),
    REDIS_URL: z.url(),

    JWT_PRIVATE_KEY: pem,
    JWT_PUBLIC_KEY: pem,
    JWT_KEY_ID: z.string().min(1).default('k1'),
    JWT_ISSUER: z.string().min(1).default('anota-plantao-api'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    SESSION_ABSOLUTE_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(90),
    INVITATION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(30),

    /** Segredo para HMAC de IPs (nunca armazenamos IP bruto). */
    IP_HASH_SECRET: z.string().min(32),

    WEB_APP_URL: z.url(),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
    COOKIE_SECURE: bool.default(true),

    EMAIL_TRANSPORT: z.enum(['smtp', 'memory']).default('smtp'),
    SMTP_URL: z.string().optional(),
    EMAIL_FROM: z.string().min(3).default('Anota Plantão <nao-responda@anotaplantao.local>'),

    TERMS_VERSION: z.string().min(1).default('2026-12'),
    PRIVACY_POLICY_VERSION: z.string().min(1).default('2026-12'),

    RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().min(10).default(300),
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_TRANSPORT === 'smtp' && !env.SMTP_URL) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_URL'], message: 'Obrigatório quando EMAIL_TRANSPORT=smtp' });
    }
    if (env.NODE_ENV === 'production') {
      if (!env.COOKIE_SECURE) ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'Deve ser true em produção' });
      if (env.EMAIL_TRANSPORT !== 'smtp') ctx.addIssue({ code: 'custom', path: ['EMAIL_TRANSPORT'], message: 'Deve ser smtp em produção' });
      if (!env.WEB_APP_URL.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['WEB_APP_URL'], message: 'Deve usar HTTPS em produção' });
      if (env.DATABASE_URL === env.SYSTEM_DATABASE_URL) ctx.addIssue({ code: 'custom', path: ['SYSTEM_DATABASE_URL'], message: 'Deve usar papel de banco distinto de DATABASE_URL' });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuração de ambiente inválida:\n${issues}`);
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
