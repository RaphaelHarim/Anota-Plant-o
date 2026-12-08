import { Injectable } from '@nestjs/common';
import { hash, verify, type Algorithm } from '@node-rs/argon2';
import { passwordSchema } from '@anota/domain';
import { AppError } from '../../common/errors/app-error';

// Parâmetros OWASP para argon2id (m=19 MiB, t=2, p=1).
// `Algorithm` é um const enum (incompatível com isolatedModules): 2 = Argon2id.
const ARGON2ID = 2 as Algorithm;
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

// Senhas extremamente comuns (lista curta; checagem completa contra vazamentos é item da Fase 10).
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '12345678910',
  '0123456789',
  'qwertyuiop',
  'senha12345',
  'senhasenha',
  'password123',
  'anotaplantao',
  'plantao1234',
  'aaaaaaaaaa',
]);

@Injectable()
export class PasswordService {
  /** Hash usado para igualar o tempo de resposta quando o e-mail não existe. */
  private dummyHash: Promise<string> | null = null;

  async hash(plain: string): Promise<string> {
    return hash(plain, OPTIONS);
  }

  async verify(hashValue: string, plain: string): Promise<boolean> {
    try {
      return await verify(hashValue, plain);
    } catch {
      return false;
    }
  }

  async verifyDummy(plain: string): Promise<void> {
    this.dummyHash ??= this.hash('dummy-password-for-timing');
    await this.verify(await this.dummyHash, plain);
  }

  /** Valida a política de senha para novas senhas. */
  assertPolicy(plain: string, context: { email?: string; name?: string } = {}): void {
    const parsed = passwordSchema.safeParse(plain);
    if (!parsed.success) {
      throw AppError.validation(parsed.error.issues.map((i) => ({ path: 'password', code: i.code, message: i.message })));
    }
    const lowered = plain.toLowerCase();
    const emailLocal = context.email?.split('@')[0]?.toLowerCase();
    if (
      COMMON_PASSWORDS.has(lowered) ||
      new Set(lowered).size < 4 ||
      (emailLocal && emailLocal.length >= 4 && lowered.includes(emailLocal))
    ) {
      throw AppError.validation([
        { path: 'password', code: 'weak_password', message: 'Senha muito fraca: evite sequências, repetições e partes do e-mail' },
      ]);
    }
  }
}
