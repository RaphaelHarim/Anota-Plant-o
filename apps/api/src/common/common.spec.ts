import { loginSchema } from '@anota/domain';
import { hmacIp, randomToken, sha256 } from './crypto';
import { AppError } from './errors/app-error';
import { ZodPipe } from './pipes/zod.pipe';
import { maskSensitive } from '../modules/audit/audit.service';

describe('crypto', () => {
  it('gera tokens de 256 bits únicos e hashes determinísticos', () => {
    const a = randomToken();
    expect(a).toHaveLength(43);
    expect(randomToken()).not.toBe(a);
    expect(sha256('x')).toBe(sha256('x'));
    expect(sha256('x')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('pseudonimiza IPs com HMAC', () => {
    expect(hmacIp(undefined, 's')).toBeNull();
    expect(hmacIp('10.0.0.1', 'segredo')).not.toContain('10.0.0.1');
    expect(hmacIp('10.0.0.1', 'segredo')).not.toBe(hmacIp('10.0.0.1', 'outro'));
  });
});

describe('maskSensitive', () => {
  it('remove senhas, tokens e documentos de snapshots de auditoria', () => {
    const masked = maskSensitive({
      name: 'Ana',
      passwordHash: 'x',
      nested: { pixKey: 'y', refreshToken: 'z', ok: 1 },
      list: [{ document: '123' }],
      at: new Date('2027-01-01T00:00:00Z'),
    });
    expect(masked).toEqual({
      name: 'Ana',
      passwordHash: '[REDACTED]',
      nested: { pixKey: '[REDACTED]', refreshToken: '[REDACTED]', ok: 1 },
      list: [{ document: '[REDACTED]' }],
      at: '2027-01-01T00:00:00.000Z',
    });
  });
});

describe('ZodPipe', () => {
  it('transforma entradas válidas e converte erros em AppError 422', () => {
    const pipe = new ZodPipe(loginSchema);
    expect(pipe.transform({ email: ' A@B.COM ', password: 'p' })).toEqual({ email: 'a@b.com', password: 'p' });
    try {
      pipe.transform({ email: 'x' });
      fail('deveria lançar');
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).status).toBe(422);
      expect((err as AppError).errors?.map((e) => e.path).sort()).toEqual(['email', 'password']);
    }
  });
});
