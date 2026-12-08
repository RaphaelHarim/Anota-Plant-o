import type { ErrorCode } from '@anota/domain';

export interface FieldError {
  path: string;
  code: string;
  message: string;
}

const TITLES: Partial<Record<ErrorCode, string>> = {
  VALIDATION_FAILED: 'Dados inválidos',
  UNAUTHENTICATED: 'Autenticação necessária',
  INVALID_CREDENTIALS: 'E-mail ou senha inválidos',
  SESSION_EXPIRED: 'Sessão expirada',
  SESSION_REVOKED: 'Sessão encerrada',
  TOKEN_REUSE_DETECTED: 'Sessão encerrada por segurança',
  FORBIDDEN: 'Acesso negado',
  NOT_FOUND: 'Recurso não encontrado',
  CONFLICT: 'Conflito',
  RATE_LIMITED: 'Muitas tentativas',
  CSRF_FAILED: 'Requisição recusada',
  INVITATION_INVALID: 'Convite inválido ou expirado',
  TOKEN_INVALID: 'Link inválido ou expirado',
  INVITATION_EMAIL_MISMATCH: 'Convite destinado a outro e-mail',
  ORGANIZATION_INACTIVE: 'Organização inativa',
  NO_ACTIVE_MEMBERSHIP: 'Sem acesso ativo',
  TERMS_EFFECTIVE_DATE_INVALID: 'Data de vigência inválida',
  CANNOT_MODIFY_SELF: 'Operação não permitida no próprio usuário',
  LAST_ADMIN: 'A organização precisa de ao menos um administrador ativo',
  INTERNAL_ERROR: 'Erro interno',
};

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    readonly detail?: string,
    readonly errors?: FieldError[],
    readonly headers?: Record<string, string>,
  ) {
    super(detail ?? code);
  }

  get title(): string {
    return TITLES[this.code] ?? this.code;
  }

  static unauthenticated(code: ErrorCode = 'UNAUTHENTICATED', detail?: string): AppError {
    return new AppError(401, code, detail);
  }
  static forbidden(detail?: string): AppError {
    return new AppError(403, 'FORBIDDEN', detail);
  }
  static notFound(detail?: string): AppError {
    return new AppError(404, 'NOT_FOUND', detail);
  }
  static conflict(detail?: string): AppError {
    return new AppError(409, 'CONFLICT', detail);
  }
  static validation(errors: FieldError[], detail?: string): AppError {
    return new AppError(422, 'VALIDATION_FAILED', detail, errors);
  }
}
