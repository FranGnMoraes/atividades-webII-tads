import { InvalidCredentialsError } from '../../domain/errors.js';
import type { Clock } from '../ports/Clock.js';
import type { CodeGenerator } from '../ports/CodeGenerator.js';
import type { EmailSender } from '../ports/EmailSender.js';
import type { LoginAttemptRepository } from '../ports/LoginAttemptQueries.js';
import type { PasswordHasher } from '../ports/PasswordHasher.js';
import type { TokenGenerator } from '../ports/TokenGenerator.js';
import type { TwoFactorChallengeStore } from '../ports/TwoFactorChallengeStore.js';
import type { UserRepository } from '../ports/UserRepository.js';

export interface RequestLoginInput {
  email: string;
  password: string;
}

export interface RequestLoginOutput {
  challengeId: string;
  expiresIn: number;
}

/**
 * HEXAGONAL + CQRS: COMMAND (etapa 1 do login 2FA).
 * Valida credenciais sem vazar se o e-mail existe ou se a conta não foi
 * verificada, gera código de 6 dígitos, envia notificação e grava desafio
 * temporário com TTL.
 */
export class RequestLogin {
  constructor(
    private readonly users: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly codeGenerator: CodeGenerator,
    private readonly tokenGenerator: TokenGenerator,
    private readonly emailSender: EmailSender,
    private readonly challenges: TwoFactorChallengeStore,
    private readonly attempts: LoginAttemptRepository,
    private readonly clock: Clock,
    private readonly challengeTtlSeconds: number,
  ) {}

  async execute(input: RequestLoginInput): Promise<RequestLoginOutput> {
    const email = input.email.trim().toLowerCase();
    const user = await this.users.findByEmail(email);

    const passwordMatches = user
      ? await this.passwordHasher.compare(input.password, user.passwordHash)
      : false;

    if (!user || !user.canAuthenticate() || !passwordMatches) {
      await this.attempts.save({
        email,
        status: 'INVALID_CREDENTIALS',
        occurredAt: this.clock.now().toISOString(),
      });
      throw new InvalidCredentialsError();
    }

    const code = this.codeGenerator.generate();
    const challengeId = this.tokenGenerator.generate();

    await this.emailSender.sendLoginCode({ name: user.name, email: user.email }, code);
    await this.challenges.create({ id: challengeId, email: user.email, code }, this.challengeTtlSeconds);
    await this.attempts.save({
      email: user.email,
      status: 'CODE_SENT',
      occurredAt: this.clock.now().toISOString(),
    });

    return { challengeId, expiresIn: this.challengeTtlSeconds };
  }
}
