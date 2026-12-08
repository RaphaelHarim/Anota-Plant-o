import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../errors/app-error';

/** Valida e transforma a entrada com um schema Zod de `@anota/domain`. */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      throw AppError.validation(
        result.error.issues.map((i) => ({
          path: i.path.map(String).join('.') || '(root)',
          code: i.code,
          message: i.message,
        })),
      );
    }
    return result.data;
  }
}

export const UuidPipe = new ZodPipe(z.uuid({ message: 'Identificador inválido' }));
