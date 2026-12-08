/**
 * Schemas de entrada compartilhados entre API, web e mobile.
 */
import { z } from 'zod';
import { ROLE_KEYS } from './rbac';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'E-mail inválido' }));

export const PASSWORD_MIN_LENGTH = 10;
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, { message: `A senha deve ter ao menos ${PASSWORD_MIN_LENGTH} caracteres` })
  .max(128, { message: 'A senha deve ter no máximo 128 caracteres' });

export const personNameSchema = z.string().trim().min(2).max(120);
export const uuidSchema = z.uuid();
export const opaqueTokenSchema = z.string().min(20).max(200);

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const selectOrganizationSchema = z.object({
  selectionToken: z.string().min(20).max(4096),
  organizationId: uuidSchema,
});
export type SelectOrganizationInput = z.infer<typeof selectOrganizationSchema>;

export const switchOrganizationSchema = z.object({ organizationId: uuidSchema });

export const refreshSchema = z.object({
  /** Enviado no corpo apenas pelo app mobile; a web usa cookie HttpOnly. */
  refreshToken: opaqueTokenSchema.optional(),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: opaqueTokenSchema,
  newPassword: passwordSchema,
});

export const acceptInvitationSchema = z.object({
  /** Obrigatório para quem ainda não tem conta. */
  name: personNameSchema.optional(),
  password: z.string().min(1).max(128),
  acceptTerms: z.literal(true, { message: 'É necessário aceitar os termos de uso e a política de privacidade' }),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const roleKeySchema = z.enum(ROLE_KEYS);

export const createInvitationSchema = z.object({
  email: emailSchema,
  role: roleKeySchema,
});
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const membershipStatusSchema = z.enum(['ACTIVE', 'SUSPENDED']);

export const updateMembershipSchema = z
  .object({
    role: roleKeySchema.optional(),
    status: membershipStatusSchema.optional(),
  })
  .refine((v) => v.role !== undefined || v.status !== undefined, {
    message: 'Informe role ou status',
  });
export type UpdateMembershipInput = z.infer<typeof updateMembershipSchema>;

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    timezone: z.string().trim().min(3).max(64).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nada para atualizar' });

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});
