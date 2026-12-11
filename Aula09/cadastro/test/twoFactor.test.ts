import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { RegisterUser } from '../src/application/commands/RegisterUser.js';
import { RequestLogin } from '../src/application/commands/RequestLogin.js';
import { VerifyTwoFactor } from '../src/application/commands/VerifyTwoFactor.js';
import { VerifyUser } from '../src/application/commands/VerifyUser.js';
import type { Clock } from '../src/application/ports/Clock.js';
import type { EmailSender } from '../src/application/ports/EmailSender.js';
import type { PasswordHasher } from '../src/application/ports/PasswordHasher.js';
import type { TokenGenerator } from '../src/application/ports/TokenGenerator.js';
import { GetSessionUser } from '../src/application/queries/GetSessionUser.js';
import { ListLoginAttempts } from '../src/application/queries/ListLoginAttempts.js';
import { ListUsers } from '../src/application/queries/ListUsers.js';
import { InMemoryDatabase } from '../src/adapters/memory/InMemoryDatabase.js';
import { InMemoryLoginAttemptQueries } from '../src/adapters/memory/InMemoryLoginAttemptQueries.js';
import { InMemoryLoginAttemptRepository } from '../src/adapters/memory/InMemoryLoginAttemptRepository.js';
import { InMemorySessionStore } from '../src/adapters/memory/InMemorySessionStore.js';
import { InMemoryTwoFactorChallengeStore } from '../src/adapters/memory/InMemoryTwoFactorChallengeStore.js';
import { InMemoryUserQueries } from '../src/adapters/memory/InMemoryUserQueries.js';
import { InMemoryUserRepository } from '../src/adapters/memory/InMemoryUserRepository.js';
import { BcryptPasswordHasher } from '../src/adapters/password/BcryptPasswordHasher.js';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';
import {
  InvalidCredentialsError,
  InvalidTwoFactorChallengeError,
  TooManyTwoFactorAttemptsError,
} from '../src/domain/errors.js';

class FakeClock implements Clock {
  private currentMs = new Date('2026-12-11T12:00:00.000Z').getTime();

  now(): Date {
    return new Date(this.currentMs);
  }

  advanceBySeconds(seconds: number): void {
    this.currentMs += seconds * 1000;
  }
}

class SpyEmailSender implements EmailSender {
  verificationSent: { email: string; code: string }[] = [];
  loginSent: { email: string; code: string }[] = [];

  async sendVerificationCode(to: { email: string }, code: string): Promise<void> {
    this.verificationSent.push({ email: to.email, code });
  }

  async sendLoginCode(to: { email: string }, code: string): Promise<void> {
    this.loginSent.push({ email: to.email, code });
  }
}

const fakeHasher: PasswordHasher = {
  hash: async (plain) => `hash:${plain}`,
  compare: async (plain, hash) => hash === `hash:${plain}`,
};

function createTestContext(useBcrypt = false) {
  const clock = new FakeClock();
  const db = new InMemoryDatabase();
  const userRepository = new InMemoryUserRepository(db);
  const userQueries = new InMemoryUserQueries(db);
  const attemptRepository = new InMemoryLoginAttemptRepository(db);
  const attemptQueries = new InMemoryLoginAttemptQueries(db);
  const challengeStore = new InMemoryTwoFactorChallengeStore(clock);
  const sessionStore = new InMemorySessionStore(clock);
  const emailSender = new SpyEmailSender();
  const passwordHasher = useBcrypt ? new BcryptPasswordHasher(4) : fakeHasher;

  let codeCounter = 0;
  const codeGenerator = {
    generate: () => {
      codeCounter += 1;
      return String(100000 + codeCounter);
    },
  };

  let tokenCounter = 0;
  const tokenGenerator: TokenGenerator = {
    generate: () => {
      tokenCounter += 1;
      return `tok-${tokenCounter}`;
    },
  };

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
    attemptRepository,
    clock,
    60,
  );
  const verifyTwoFactor = new VerifyTwoFactor(
    userRepository,
    challengeStore,
    sessionStore,
    tokenGenerator,
    attemptRepository,
    clock,
    60,
    1800,
    5,
  );
  const listLoginAttempts = new ListLoginAttempts(attemptQueries);
  const getSessionUser = new GetSessionUser(sessionStore);

  return {
    clock,
    emailSender,
    registerUser,
    verifyUser,
    listUsers,
    requestLogin,
    verifyTwoFactor,
    listLoginAttempts,
    getSessionUser,
  };
}

async function registerAndVerify(
  ctx: ReturnType<typeof createTestContext>,
  name = 'Ana',
  email = 'ana@ifrs.edu.br',
  password = 'password123',
) {
  await ctx.registerUser.execute({ name, email, password });
  const verification = ctx.emailSender.verificationSent.at(-1)!;
  await ctx.verifyUser.execute({ email, code: verification.code });
}

test('login com credenciais corretas envia o código e devolve challengeId', async () => {
  const ctx = createTestContext();
  await registerAndVerify(ctx);

  const result = await ctx.requestLogin.execute({ email: 'ana@ifrs.edu.br', password: 'password123' });
  assert.equal(result.challengeId, 'tok-1');
  assert.equal(result.expiresIn, 60);
  assert.equal(ctx.emailSender.loginSent.length, 1);
  assert.equal(ctx.emailSender.loginSent[0]?.email, 'ana@ifrs.edu.br');
});

test('credenciais erradas, e-mail inexistente e usuário não verificado devolvem o mesmo erro', async () => {
  const ctx = createTestContext();
  await ctx.registerUser.execute({ name: 'Bia', email: 'bia@ifrs.edu.br', password: 'password123' });
  await registerAndVerify(ctx, 'Ana', 'ana@ifrs.edu.br', 'password123');

  const errors: Error[] = [];
  for (const attempt of [
    { email: 'naoexiste@ifrs.edu.br', password: 'password123' },
    { email: 'ana@ifrs.edu.br', password: 'errada' },
    { email: 'bia@ifrs.edu.br', password: 'password123' },
  ]) {
    try {
      await ctx.requestLogin.execute(attempt);
      assert.fail('Era esperado InvalidCredentialsError');
    } catch (err) {
      errors.push(err as Error);
    }
  }

  for (const err of errors) {
    assert.ok(err instanceof InvalidCredentialsError);
    assert.equal(err.message, errors[0]?.message);
  }
});

test('código correto dentro do prazo devolve token e GET /me funciona com ele', async () => {
  const ctx = createTestContext();
  await registerAndVerify(ctx);

  const { challengeId } = await ctx.requestLogin.execute({
    email: 'ana@ifrs.edu.br',
    password: 'password123',
  });
  const code = ctx.emailSender.loginSent[0]!.code;

  const { token, expiresIn } = await ctx.verifyTwoFactor.execute({ challengeId, code });
  assert.equal(token, 'tok-2');
  assert.equal(expiresIn, 1800);

  const me = await ctx.getSessionUser.execute({ token });
  assert.deepEqual(me, { name: 'Ana', email: 'ana@ifrs.edu.br' });
});

test('código usado depois de 60 segundos é rejeitado usando relógio falso', async () => {
  const ctx = createTestContext();
  await registerAndVerify(ctx);

  const { challengeId } = await ctx.requestLogin.execute({
    email: 'ana@ifrs.edu.br',
    password: 'password123',
  });
  const code = ctx.emailSender.loginSent[0]!.code;

  ctx.clock.advanceBySeconds(61);

  await assert.rejects(
    ctx.verifyTwoFactor.execute({ challengeId, code }),
    InvalidTwoFactorChallengeError,
  );
});

test('sessão expira após 1800 segundos usando relógio falso', async () => {
  const ctx = createTestContext();
  await registerAndVerify(ctx);

  const { challengeId } = await ctx.requestLogin.execute({
    email: 'ana@ifrs.edu.br',
    password: 'password123',
  });
  const code = ctx.emailSender.loginSent[0]!.code;
  const { token } = await ctx.verifyTwoFactor.execute({ challengeId, code });

  assert.deepEqual(await ctx.getSessionUser.execute({ token }), {
    name: 'Ana',
    email: 'ana@ifrs.edu.br',
  });

  ctx.clock.advanceBySeconds(1801);
  assert.equal(await ctx.getSessionUser.execute({ token }), null);
});

test('o mesmo código não funciona duas vezes', async () => {
  const ctx = createTestContext();
  await registerAndVerify(ctx);

  const { challengeId } = await ctx.requestLogin.execute({
    email: 'ana@ifrs.edu.br',
    password: 'password123',
  });
  const code = ctx.emailSender.loginSent[0]!.code;

  await ctx.verifyTwoFactor.execute({ challengeId, code });
  await assert.rejects(
    ctx.verifyTwoFactor.execute({ challengeId, code }),
    InvalidTwoFactorChallengeError,
  );
});

test('a 6ª tentativa errada é bloqueada (429) e invalida o desafio', async () => {
  const ctx = createTestContext();
  await registerAndVerify(ctx);

  const { challengeId } = await ctx.requestLogin.execute({
    email: 'ana@ifrs.edu.br',
    password: 'password123',
  });
  const validCode = ctx.emailSender.loginSent[0]!.code;

  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(
      ctx.verifyTwoFactor.execute({ challengeId, code: '000000' }),
      InvalidTwoFactorChallengeError,
    );
  }

  // 6ª tentativa: bloqueada e desafio invalidado
  await assert.rejects(
    ctx.verifyTwoFactor.execute({ challengeId, code: '000000' }),
    TooManyTwoFactorAttemptsError,
  );

  // Mesmo com o código correto depois do bloqueio, o desafio não existe mais
  await assert.rejects(
    ctx.verifyTwoFactor.execute({ challengeId, code: validCode }),
    InvalidTwoFactorChallengeError,
  );
});

test('CQRS: histórico registra tentativas e consulta filtra e pagina sem expor código ou senha', async () => {
  const ctx = createTestContext();
  await registerAndVerify(ctx, 'Ana', 'ana@ifrs.edu.br', 'password123');
  await registerAndVerify(ctx, 'Bruno', 'bruno@ifrs.edu.br', 'password123');

  await assert.rejects(
    ctx.requestLogin.execute({ email: 'ana@ifrs.edu.br', password: 'wrong' }),
    InvalidCredentialsError,
  );
  const { challengeId } = await ctx.requestLogin.execute({
    email: 'ana@ifrs.edu.br',
    password: 'password123',
  });
  const code = ctx.emailSender.loginSent.at(-1)!.code;
  await ctx.verifyTwoFactor.execute({ challengeId, code });

  await assert.rejects(
    ctx.requestLogin.execute({ email: 'bruno@ifrs.edu.br', password: 'wrong' }),
    InvalidCredentialsError,
  );

  const anaSuccess = await ctx.listLoginAttempts.execute({
    email: 'ana@ifrs.edu.br',
    status: 'SUCCESS',
    page: 1,
    pageSize: 10,
  });
  assert.equal(anaSuccess.total, 1);
  assert.deepEqual(Object.keys(anaSuccess.items[0]!).sort(), ['email', 'occurredAt', 'status']);

  const serialized = JSON.stringify(anaSuccess);
  assert.equal(serialized.includes(code), false);
  assert.equal(serialized.includes('password123'), false);

  const page2 = await ctx.listLoginAttempts.execute({ page: 2, pageSize: 2 });
  assert.equal(page2.total, 4);
  assert.equal(page2.items.length, 2);
});

test('HTTP ponta a ponta com bcrypt real: validações Zod (400), 401 uniforme, 429 e GET /me', async () => {
  const ctx = createTestContext(true);
  const app = createApp(ctx);
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Zod barra formato inválido antes de chegar ao caso de uso
    const badRegister = await fetch(`${baseUrl}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ana', email: 'sem-arroba', password: '123' }),
    });
    assert.equal(badRegister.status, 400);

    const badVerify = await fetch(`${baseUrl}/auth/2fa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: 'ch-1', code: '12ab' }),
    });
    assert.equal(badVerify.status, 400);

    const badAttempts = await fetch(`${baseUrl}/auth/attempts?pageSize=999`);
    assert.equal(badAttempts.status, 400);

    // 2. Cadastro e verificação com bcrypt real
    const regRes = await fetch(`${baseUrl}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ana', email: 'ana@ifrs.edu.br', password: 'password123' }),
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal('password' in regBody, false);
    assert.equal('passwordHash' in regBody, false);

    const verCode = ctx.emailSender.verificationSent[0]!.code;
    const verRes = await fetch(`${baseUrl}/users/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@ifrs.edu.br', code: verCode }),
    });
    assert.equal(verRes.status, 200);

    // 3. Credenciais inválidas vs usuário inexistente: mesma resposta 401
    const wrongPassRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@ifrs.edu.br', password: 'wrong-password' }),
    });
    const missingUserRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'naoexiste@ifrs.edu.br', password: 'password123' }),
    });
    assert.equal(wrongPassRes.status, 401);
    assert.equal(missingUserRes.status, 401);
    assert.deepEqual(await wrongPassRes.json(), await missingUserRes.json());

    // 4. Fluxo completo de login 2FA -> GET /me
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@ifrs.edu.br', password: 'password123' }),
    });
    assert.equal(loginRes.status, 200);
    const { challengeId } = (await loginRes.json()) as { challengeId: string; expiresIn: number };
    const loginCode = ctx.emailSender.loginSent[0]!.code;

    const twoFactorRes = await fetch(`${baseUrl}/auth/2fa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId, code: loginCode }),
    });
    assert.equal(twoFactorRes.status, 200);
    const { token } = (await twoFactorRes.json()) as { token: string; expiresIn: number };

    const meUnauthorized = await fetch(`${baseUrl}/me`);
    assert.equal(meUnauthorized.status, 401);

    const meRes = await fetch(`${baseUrl}/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.status, 200);
    assert.deepEqual(await meRes.json(), { name: 'Ana', email: 'ana@ifrs.edu.br' });

    // 5. Bloqueio HTTP 429 na 6ª tentativa errada + consulta do histórico via HTTP
    const login2Res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@ifrs.edu.br', password: 'password123' }),
    });
    const { challengeId: ch2 } = (await login2Res.json()) as { challengeId: string };
    for (let i = 0; i < 5; i += 1) {
      const r = await fetch(`${baseUrl}/auth/2fa/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId: ch2, code: '000000' }),
      });
      assert.equal(r.status, 401);
    }
    const blockedRes = await fetch(`${baseUrl}/auth/2fa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: ch2, code: '000000' }),
    });
    assert.equal(blockedRes.status, 429);

    const attemptsRes = await fetch(`${baseUrl}/auth/attempts?email=ana@ifrs.edu.br&status=BLOCKED`);
    assert.equal(attemptsRes.status, 200);
    const attemptsPage = (await attemptsRes.json()) as { items: { status: string }[]; total: number };
    assert.equal(attemptsPage.total, 1);
    assert.equal(attemptsPage.items[0]?.status, 'BLOCKED');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('configuração: valida variáveis de 2FA e Redis com Zod e rejeita inválidas', () => {
  const valid = parseConfig({
    PORT: '3009',
    EMAIL_STRATEGY: 'console',
    REDIS_URL: 'redis://localhost:6379',
    TWO_FACTOR_TTL_SECONDS: '60',
    SESSION_TTL_SECONDS: '1800',
    MAX_CODE_ATTEMPTS: '5',
  });
  assert.equal(valid.twoFactorTtlSeconds, 60);
  assert.equal(valid.sessionTtlSeconds, 1800);
  assert.equal(valid.maxCodeAttempts, 5);

  assert.throws(
    () => parseConfig({}),
    (err: unknown) => {
      assert.ok(err instanceof z.ZodError);
      assert.deepEqual(
        err.issues.map((i) => i.path.join('.')),
        ['REDIS_URL'],
      );
      return true;
    },
  );

  assert.throws(
    () =>
      parseConfig({
        REDIS_URL: 'http://invalido',
        TWO_FACTOR_TTL_SECONDS: '0',
        MAX_CODE_ATTEMPTS: 'abc',
      }),
    (err: unknown) => {
      assert.ok(err instanceof z.ZodError);
      const fields = err.issues.map((i) => i.path.join('.'));
      assert.deepEqual(fields.sort(), ['MAX_CODE_ATTEMPTS', 'REDIS_URL', 'TWO_FACTOR_TTL_SECONDS']);
      return true;
    },
  );
});

test('arquitetura: domínio e aplicação não importam express, zod, redis nem bcryptjs', async () => {
  const forbidden = ['express', 'zod', 'redis', 'bcryptjs'];
  const baseDir = path.resolve(import.meta.dirname, '..', 'src');

  async function collectTsFiles(dir: string): Promise<string[]> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...(await collectTsFiles(fullPath)));
      } else if (entry.name.endsWith('.ts')) {
        files.push(fullPath);
      }
    }
    return files;
  }

  const coreFiles = [
    ...(await collectTsFiles(path.join(baseDir, 'domain'))),
    ...(await collectTsFiles(path.join(baseDir, 'application'))),
  ];

  for (const file of coreFiles) {
    const content = await fs.readFile(file, 'utf8');
    for (const pkg of forbidden) {
      assert.equal(
        new RegExp(`from\\s+['"]${pkg}(?:/|['"])`).test(content),
        false,
        `${path.relative(baseDir, file)} não deve importar "${pkg}"`,
      );
    }
  }
});
