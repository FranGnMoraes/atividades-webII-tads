import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  EmailAlreadyRegisteredError,
  InvalidCredentialsError,
  InvalidTwoFactorChallengeError,
  InvalidUserDataError,
  InvalidVerificationCodeError,
  TooManyTwoFactorAttemptsError,
  UnauthorizedError,
  UserAlreadyVerifiedError,
  UserNotFoundError,
} from '../../domain/errors.js';

/**
 * HEXAGONAL: único lugar que traduz erro -> status HTTP.
 *
 * Erros desconhecidos (ex.: falha de SMTP ou Redis fora do ar) viram 500
 * com mensagem genérica, para que detalhes internos não vazem ao cliente.
 */
const STATUS_BY_ERROR = new Map<Function, number>([
  [InvalidUserDataError, 400],
  [InvalidVerificationCodeError, 400],
  [InvalidCredentialsError, 401],
  [InvalidTwoFactorChallengeError, 401],
  [UnauthorizedError, 401],
  [UserNotFoundError, 404],
  [EmailAlreadyRegisteredError, 409],
  [UserAlreadyVerifiedError, 409],
  [TooManyTwoFactorAttemptsError, 429],
]);

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Requisição inválida',
      details: err.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    });
    return;
  }

  // O `express.json()` lança este erro quando o corpo nem é um JSON válido.
  if ('type' in err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'O corpo da requisição não é um JSON válido' });
    return;
  }

  const status = STATUS_BY_ERROR.get(err.constructor);
  if (status) {
    res.status(status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Erro interno' });
}
