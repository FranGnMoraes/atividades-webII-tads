import { z } from 'zod';
import type { RegisterUserInput } from '../../application/commands/RegisterUser.js';
import type { RequestLoginInput } from '../../application/commands/RequestLogin.js';
import type { VerifyTwoFactorInput } from '../../application/commands/VerifyTwoFactor.js';
import type { VerifyUserInput } from '../../application/commands/VerifyUser.js';
import { LOGIN_ATTEMPT_STATUSES } from '../../application/ports/LoginAttemptQueries.js';
import type { ListLoginAttemptsInput } from '../../application/queries/ListLoginAttempts.js';
import type { ListUsersInput } from '../../application/queries/ListUsers.js';

/**
 * HEXAGONAL: schemas de REQUISIÇÃO do adaptador primário HTTP.
 *
 * O Zod mora aqui, na borda do hexágono, validando FORMATO (tipo, campos
 * obrigatórios, tamanhos mínimo/máximo de senha compatíveis com bcrypt,
 * formato de e-mail, 6 dígitos). Regras de NEGÓCIO continuam no domínio e
 * nos casos de uso.
 */
export const registerUserSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  // Mínimo de 8 caracteres para evitar senhas triviais; máximo de 72 bytes por limite do bcrypt.
  password: z.string().min(8).max(72),
}) satisfies z.ZodType<RegisterUserInput>;

export const verifyUserSchema = z.object({
  email: z.email(),
  code: z.string().regex(/^\d{6}$/, 'O código deve ter 6 dígitos'),
}) satisfies z.ZodType<VerifyUserInput>;

export const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(72),
}) satisfies z.ZodType<RequestLoginInput>;

export const verifyTwoFactorSchema = z.object({
  challengeId: z.string().trim().min(1),
  code: z.string().regex(/^\d{6}$/, 'O código deve ter 6 dígitos'),
}) satisfies z.ZodType<VerifyTwoFactorInput>;

export const listUsersQuerySchema = z.object({
  verified: z.stringbool().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
}) satisfies z.ZodType<ListUsersInput>;

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export const listLoginAttemptsQuerySchema = z.object({
  email: z.preprocess(emptyToUndefined, z.email().max(254).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(LOGIN_ATTEMPT_STATUSES).optional()),
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(50).default(10)),
}) satisfies z.ZodType<ListLoginAttemptsInput>;
