import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { AppError } from './app-error';

/**
 * Converte qualquer erro em `application/problem+json` (RFC 9457) com `code` estável.
 * Erros inesperados nunca vazam detalhes internos.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    const error = this.normalize(exception);

    // Tokens de convite trafegam na URL: nunca ecoá-los em respostas ou logs.
    const instance = req.originalUrl.split('?')[0]!.replace(/(invitations\/)[^/]+/, '$1[REDACTED]');

    if (error.status >= 500) {
      this.logger.error({ err: exception, path: instance }, 'Erro não tratado');
    }

    if (error.headers) {
      for (const [k, v] of Object.entries(error.headers)) res.setHeader(k, v);
    }
    res
      .status(error.status)
      .type('application/problem+json')
      .json({
        type: `https://docs.anotaplantao.app/errors/${error.code.toLowerCase().replace(/_/g, '-')}`,
        title: error.title,
        status: error.status,
        code: error.code,
        ...(error.detail ? { detail: error.detail } : {}),
        ...(error.errors?.length ? { errors: error.errors } : {}),
        instance,
      });
  }

  private normalize(exception: unknown): AppError {
    if (exception instanceof AppError) return exception;

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') return AppError.conflict('Registro duplicado');
      if (exception.code === 'P2025') return AppError.notFound();
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === 404) return AppError.notFound();
      if (status === 413) return new AppError(413, 'VALIDATION_FAILED', 'Corpo da requisição muito grande');
      if (status === 400) return new AppError(400, 'VALIDATION_FAILED', 'Requisição malformada');
      if (status === 401) return AppError.unauthenticated();
      if (status === 403) return AppError.forbidden();
      if (status < 500) return new AppError(status, 'VALIDATION_FAILED');
      return new AppError(status, 'INTERNAL_ERROR');
    }

    // Erros de parsing de JSON do body-parser
    if (typeof exception === 'object' && exception !== null && (exception as { type?: string }).type === 'entity.parse.failed') {
      return new AppError(400, 'VALIDATION_FAILED', 'JSON inválido');
    }

    return new AppError(500, 'INTERNAL_ERROR');
  }
}
