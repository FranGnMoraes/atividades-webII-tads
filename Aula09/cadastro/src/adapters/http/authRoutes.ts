import { Router } from 'express';
import type { RequestLogin } from '../../application/commands/RequestLogin.js';
import type { VerifyTwoFactor } from '../../application/commands/VerifyTwoFactor.js';
import type { GetSessionUser } from '../../application/queries/GetSessionUser.js';
import type { ListLoginAttempts } from '../../application/queries/ListLoginAttempts.js';
import { UnauthorizedError } from '../../domain/errors.js';
import {
  listLoginAttemptsQuerySchema,
  loginSchema,
  verifyTwoFactorSchema,
} from './schemas.js';

function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }
  return parts[1];
}

/**
 * HEXAGONAL: adaptador primário HTTP para autenticação 2FA e histórico.
 */
export function createAuthRoutes(useCases: {
  requestLogin: RequestLogin;
  verifyTwoFactor: VerifyTwoFactor;
  listLoginAttempts: ListLoginAttempts;
}): Router {
  const router = Router();

  router.post('/login', async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await useCases.requestLogin.execute(input);
    res.json(result);
  });

  router.post('/2fa/verify', async (req, res) => {
    const input = verifyTwoFactorSchema.parse(req.body);
    const result = await useCases.verifyTwoFactor.execute(input);
    res.json(result);
  });

  router.get('/attempts', async (req, res) => {
    const input = listLoginAttemptsQuerySchema.parse(req.query);
    res.json(await useCases.listLoginAttempts.execute(input));
  });

  return router;
}

/**
 * Rota protegida `GET /me`: lê `Authorization: Bearer <token>` e delega
 * diretamente para a query `GetSessionUser`, sem passar pelo domínio.
 */
export function createMeRoutes(getSessionUser: GetSessionUser): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      throw new UnauthorizedError();
    }

    const sessionUser = await getSessionUser.execute({ token });
    if (!sessionUser) {
      throw new UnauthorizedError();
    }

    res.json(sessionUser);
  });

  return router;
}
