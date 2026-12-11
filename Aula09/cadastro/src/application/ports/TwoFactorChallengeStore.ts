export interface TwoFactorChallenge {
  id: string;
  email: string;
  code: string;
}

/**
 * HEXAGONAL: porta de saída para o armazenamento temporário dos desafios de 2FA.
 * O método `consume` deve ser atômico para impedir uso duplo em concorrência.
 */
export interface TwoFactorChallengeStore {
  create(challenge: TwoFactorChallenge, ttlSeconds: number): Promise<void>;
  find(id: string): Promise<TwoFactorChallenge | null>;
  consume(id: string): Promise<TwoFactorChallenge | null>;
  getFailedAttempts(id: string): Promise<number>;
  incrementFailedAttempts(id: string, ttlSeconds: number): Promise<number>;
  invalidate(id: string): Promise<void>;
}
