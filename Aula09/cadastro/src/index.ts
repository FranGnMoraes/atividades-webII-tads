import 'dotenv/config';
import type { EmailSender } from './application/ports/EmailSender.js';
import { RegisterUser } from './application/commands/RegisterUser.js';
import { RequestLogin } from './application/commands/RequestLogin.js';
import { VerifyTwoFactor } from './application/commands/VerifyTwoFactor.js';
import { VerifyUser } from './application/commands/VerifyUser.js';
import { GetSessionUser } from './application/queries/GetSessionUser.js';
import { ListLoginAttempts } from './application/queries/ListLoginAttempts.js';
import { ListUsers } from './application/queries/ListUsers.js';
import { SystemClock } from './adapters/clock/SystemClock.js';
import { CryptoTokenGenerator } from './adapters/code/CryptoTokenGenerator.js';
import { RandomCodeGenerator } from './adapters/code/RandomCodeGenerator.js';
import { ConsoleEmailSender } from './adapters/email/ConsoleEmailSender.js';
import { NodemailerEmailSender } from './adapters/email/NodemailerEmailSender.js';
import { InMemoryDatabase } from './adapters/memory/InMemoryDatabase.js';
import { InMemoryLoginAttemptQueries } from './adapters/memory/InMemoryLoginAttemptQueries.js';
import { InMemoryLoginAttemptRepository } from './adapters/memory/InMemoryLoginAttemptRepository.js';
import { InMemoryUserQueries } from './adapters/memory/InMemoryUserQueries.js';
import { InMemoryUserRepository } from './adapters/memory/InMemoryUserRepository.js';
import { BcryptPasswordHasher } from './adapters/password/BcryptPasswordHasher.js';
import { RedisSessionStore } from './adapters/redis/RedisSessionStore.js';
import { RedisTwoFactorChallengeStore } from './adapters/redis/RedisTwoFactorChallengeStore.js';
import { connectRedis } from './adapters/redis/redisClient.js';
import { createApp } from './app.js';
import { loadConfig, type AppConfig } from './config.js';

/**
 * HEXAGONAL: COMPOSITION ROOT. É o único arquivo que:
 *   1. lê `process.env` (validado pelo Zod em `config.ts`);
 *   2. conhece os adaptadores concretos (incluindo cliente Redis);
 *   3. conecta adaptadores -> portas -> casos de uso -> HTTP.
 */
const config = loadConfig(process.env);

function createEmailSender(email: AppConfig['email']): EmailSender {
  if (email.strategy === 'nodemailer') {
    return new NodemailerEmailSender(email.smtp);
  }
  return new ConsoleEmailSender();
}

const redis = await connectRedis(config.redisUrl);

// --- adaptadores secundários ---
const db = new InMemoryDatabase();
const userRepository = new InMemoryUserRepository(db);
const userQueries = new InMemoryUserQueries(db);
const loginAttemptRepository = new InMemoryLoginAttemptRepository(db);
const loginAttemptQueries = new InMemoryLoginAttemptQueries(db);

const emailSender = createEmailSender(config.email);
const codeGenerator = new RandomCodeGenerator();
const tokenGenerator = new CryptoTokenGenerator();
const passwordHasher = new BcryptPasswordHasher();
const clock = new SystemClock();

const challengeStore = new RedisTwoFactorChallengeStore(redis);
const sessionStore = new RedisSessionStore(redis);

// --- commands (escrita) e queries (leitura): recebem só interfaces ---
const registerUser = new RegisterUser(userRepository, emailSender, codeGenerator, passwordHasher);
const verifyUser = new VerifyUser(userRepository);
const listUsers = new ListUsers(userQueries);

const requestLogin = new RequestLogin(
  userRepository,
  passwordHasher,
  codeGenerator,
  tokenGenerator,
  emailSender,
  challengeStore,
  loginAttemptRepository,
  clock,
  config.twoFactorTtlSeconds,
);

const verifyTwoFactor = new VerifyTwoFactor(
  userRepository,
  challengeStore,
  sessionStore,
  tokenGenerator,
  loginAttemptRepository,
  clock,
  config.twoFactorTtlSeconds,
  config.sessionTtlSeconds,
  config.maxCodeAttempts,
);

const listLoginAttempts = new ListLoginAttempts(loginAttemptQueries);
const getSessionUser = new GetSessionUser(sessionStore);

const app = createApp({
  registerUser,
  verifyUser,
  listUsers,
  requestLogin,
  verifyTwoFactor,
  listLoginAttempts,
  getSessionUser,
});

app.listen(config.port, () => {
  console.log(`Cadastro + 2FA rodando em http://localhost:${config.port} (e-mail: ${emailSender.constructor.name})`);
});
