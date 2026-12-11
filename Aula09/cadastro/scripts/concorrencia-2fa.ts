import 'dotenv/config';
import assert from 'node:assert/strict';
import { VerifyTwoFactor } from '../src/application/commands/VerifyTwoFactor.js';
import { SystemClock } from '../src/adapters/clock/SystemClock.js';
import { CryptoTokenGenerator } from '../src/adapters/code/CryptoTokenGenerator.js';
import { InMemoryDatabase } from '../src/adapters/memory/InMemoryDatabase.js';
import { InMemoryLoginAttemptRepository } from '../src/adapters/memory/InMemoryLoginAttemptRepository.js';
import { InMemoryUserRepository } from '../src/adapters/memory/InMemoryUserRepository.js';
import { RedisSessionStore } from '../src/adapters/redis/RedisSessionStore.js';
import { RedisTwoFactorChallengeStore } from '../src/adapters/redis/RedisTwoFactorChallengeStore.js';
import { connectRedis } from '../src/adapters/redis/redisClient.js';
import { User } from '../src/domain/User.js';
import { InvalidTwoFactorChallengeError } from '../src/domain/errors.js';

/**
 * Demonstração de concorrência contra o Redis real (`GETDEL`):
 * dispara duas verificações simultâneas (`Promise.all`) para o mesmo
 * `challengeId` e código válido, provando que apenas UMA gera token.
 *
 * Pré-requisito: `docker compose up -d`
 * Execução:      `npm run concorrencia`
 */
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = await connectRedis(redisUrl);

try {
  const db = new InMemoryDatabase();
  const userRepo = new InMemoryUserRepository(db);
  const attemptRepo = new InMemoryLoginAttemptRepository(db);
  const challengeStore = new RedisTwoFactorChallengeStore(redis);
  const sessionStore = new RedisSessionStore(redis);
  const tokenGenerator = new CryptoTokenGenerator();
  const clock = new SystemClock();

  const user = User.create('Ana Teste', 'ana.concorrencia@ifrs.edu.br', 'hash-simulado', '111111');
  user.verify('111111');
  await userRepo.save(user);

  const challengeId = tokenGenerator.generate();
  const code = '654321';
  await challengeStore.create({ id: challengeId, email: user.email, code }, 60);

  const verifyTwoFactor = new VerifyTwoFactor(
    userRepo,
    challengeStore,
    sessionStore,
    tokenGenerator,
    attemptRepo,
    clock,
    60,
    1800,
    5,
  );

  const attempts = await Promise.allSettled([
    verifyTwoFactor.execute({ challengeId, code }),
    verifyTwoFactor.execute({ challengeId, code }),
  ]);

  const summary = attempts.map((result, index) =>
    result.status === 'fulfilled'
      ? { requisicao: index + 1, resultado: 'ACEITA', token: `${result.value.token.slice(0, 12)}...` }
      : { requisicao: index + 1, resultado: 'REJEITADA', erro: result.reason?.constructor?.name },
  );

  console.table(summary);

  const fulfilled = attempts.filter((r) => r.status === 'fulfilled');
  const rejected = attempts.filter((r) => r.status === 'rejected');

  assert.equal(fulfilled.length, 1, 'Exatamente uma requisição deve vencer e gerar token');
  assert.equal(rejected.length, 1, 'A outra requisição simultânea deve ser rejeitada');
  assert.ok(rejected[0].reason instanceof InvalidTwoFactorChallengeError);

  console.log('Sucesso: GETDEL garantiu consumo atômico de uso único contra corrida.');
} finally {
  await redis.quit();
}
