import {
  InvalidTwoFactorChallengeError,
  TooManyTwoFactorAttemptsError,
} from '../../domain/errors.js';
import type { Clock } from '../ports/Clock.js';
import type { LoginAttemptRepository } from '../ports/LoginAttemptQueries.js';
import type { SessionStore } from '../ports/SessionStore.js';
import type { TokenGenerator } from '../ports/TokenGenerator.js';
import type { TwoFactorChallengeStore } from '../ports/TwoFactorChallengeStore.js';
import type { UserRepository } from '../ports/UserRepository.js';

export interface VerifyTwoFactorInput {
  challengeId: string;
  code: string;
}

export interface VerifyTwoFactorOutput {
  token: string;
  expiresIn: number;
}

/**
 * HEXAGONAL + CQRS: COMMAND (etapa 2 do login 2FA).
 * Garante limite de tentativas, expiração e consumo atômico de uso único
 * antes de emitir o token de sessão.
 */
export class VerifyTwoFactor {
  constructor(
    private readonly users: UserRepository,
    private readonly challenges: TwoFactorChallengeStore,
    private readonly sessions: SessionStore,
    private readonly tokenGenerator: TokenGenerator,
    private readonly attempts: LoginAttemptRepository,
    private readonly clock: Clock,
    private readonly challengeTtlSeconds: number,
    private readonly sessionTtlSeconds: number,
    private readonly maxAttempts: number,
  ) {}

  async execute(input: VerifyTwoFactorInput): Promise<VerifyTwoFactorOutput> {
    const challenge = await this.challenges.find(input.challengeId);
    if (!challenge) {
      await this.recordAttempt('desconhecido', 'EXPIRED');
      throw new InvalidTwoFactorChallengeError();
    }

    const previousAttempts = await this.challenges.getFailedAttempts(input.challengeId);
    if (previousAttempts >= this.maxAttempts) {
      await this.challenges.invalidate(input.challengeId);
      await this.recordAttempt(challenge.email, 'BLOCKED');
      throw new TooManyTwoFactorAttemptsError();
    }

    if (input.code !== challenge.code) {
      const currentAttempts = await this.challenges.incrementFailedAttempts(
        input.challengeId,
        this.challengeTtlSeconds,
      );
      if (currentAttempts > this.maxAttempts) {
        await this.challenges.invalidate(input.challengeId);
        await this.recordAttempt(challenge.email, 'BLOCKED');
        throw new TooManyTwoFactorAttemptsError();
      }
      await this.recordAttempt(challenge.email, 'INVALID_CODE');
      throw new InvalidTwoFactorChallengeError();
    }

    // Consumo atômico (GETDEL no Redis): em concorrência, apenas uma requisição vence.
    const consumed = await this.challenges.consume(input.challengeId);
    if (!consumed || consumed.code !== input.code) {
      await this.recordAttempt(challenge.email, 'EXPIRED');
      throw new InvalidTwoFactorChallengeError();
    }

    const user = await this.users.findByEmail(consumed.email);
    if (!user || !user.canAuthenticate()) {
      await this.recordAttempt(consumed.email, 'EXPIRED');
      throw new InvalidTwoFactorChallengeError();
    }

    const token = this.tokenGenerator.generate();
    await this.sessions.create(token, { name: user.name, email: user.email }, this.sessionTtlSeconds);
    await this.recordAttempt(user.email, 'SUCCESS');

    return { token, expiresIn: this.sessionTtlSeconds };
  }

  private async recordAttempt(
    email: string,
    status: 'INVALID_CODE' | 'EXPIRED' | 'BLOCKED' | 'SUCCESS',
  ): Promise<void> {
    await this.attempts.save({
      email,
      status,
      occurredAt: this.clock.now().toISOString(),
    });
  }
}
