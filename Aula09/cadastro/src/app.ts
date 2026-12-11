import express, { type Express } from 'express';
import { z } from 'zod';
import type { RegisterUser } from './application/commands/RegisterUser.js';
import type { RequestLogin } from './application/commands/RequestLogin.js';
import type { VerifyTwoFactor } from './application/commands/VerifyTwoFactor.js';
import type { VerifyUser } from './application/commands/VerifyUser.js';
import type { GetSessionUser } from './application/queries/GetSessionUser.js';
import type { ListLoginAttempts } from './application/queries/ListLoginAttempts.js';
import type { ListUsers } from './application/queries/ListUsers.js';
import { createAuthRoutes, createMeRoutes } from './adapters/http/authRoutes.js';
import { errorHandler } from './adapters/http/errorHandler.js';
import { createUserRoutes } from './adapters/http/userRoutes.js';

export interface AppUseCases {
  registerUser: RegisterUser;
  verifyUser: VerifyUser;
  listUsers: ListUsers;
  requestLogin: RequestLogin;
  verifyTwoFactor: VerifyTwoFactor;
  listLoginAttempts: ListLoginAttempts;
  getSessionUser: GetSessionUser;
}

export function createApp(useCases: AppUseCases): Express {
  // Mensagens de validação do Zod em português (vale para toda a aplicação).
  z.config(z.locales.pt());

  const app = express();
  app.use(express.json());
  app.use('/users', createUserRoutes({
    registerUser: useCases.registerUser,
    verifyUser: useCases.verifyUser,
    listUsers: useCases.listUsers,
  }));
  app.use('/auth', createAuthRoutes({
    requestLogin: useCases.requestLogin,
    verifyTwoFactor: useCases.verifyTwoFactor,
    listLoginAttempts: useCases.listLoginAttempts,
  }));
  app.use('/me', createMeRoutes(useCases.getSessionUser));
  app.use(errorHandler);

  return app;
}
