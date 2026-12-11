import type { Clock } from '../../application/ports/Clock.js';
import type {
  TwoFactorChallenge,
  TwoFactorChallengeStore,
} from '../../application/ports/TwoFactorChallengeStore.js';

interface TimedEntry<T> {
  value: T;
  expiresAtMs: number;
}

/**
 * HEXAGONAL: adaptador em memória para os desafios de 2FA.
 * Usa `Clock` para simular TTL sem depender de Redis nem de tempo real.
 */
export class InMemoryTwoFactorChallengeStore implements TwoFactorChallengeStore {
  private readonly challenges = new Map<string, TimedEntry<TwoFactorChallenge>>();
  private readonly attempts = new Map<string, TimedEntry<number>>();

  constructor(private readonly clock: Clock) {}

  async create(challenge: TwoFactorChallenge, ttlSeconds: number): Promise<void> {
    const expiresAtMs = this.clock.now().getTime() + ttlSeconds * 1000;
    this.challenges.set(challenge.id, { value: { ...challenge }, expiresAtMs });
  }

  async find(id: string): Promise<TwoFactorChallenge | null> {
    const entry = this.getValidEntry(this.challenges, id);
    return entry ? { ...entry.value } : null;
  }

  async consume(id: string): Promise<TwoFactorChallenge | null> {
    const entry = this.getValidEntry(this.challenges, id);
    if (!entry) return null;
    this.challenges.delete(id);
    this.attempts.delete(id);
    return { ...entry.value };
  }

  async getFailedAttempts(id: string): Promise<number> {
    const entry = this.getValidEntry(this.attempts, id);
    return entry ? entry.value : 0;
  }

  async incrementFailedAttempts(id: string, ttlSeconds: number): Promise<number> {
    const existing = this.getValidEntry(this.attempts, id);
    if (existing) {
      existing.value += 1;
      return existing.value;
    }
    const expiresAtMs = this.clock.now().getTime() + ttlSeconds * 1000;
    this.attempts.set(id, { value: 1, expiresAtMs });
    return 1;
  }

  async invalidate(id: string): Promise<void> {
    this.challenges.delete(id);
    this.attempts.delete(id);
  }

  private getValidEntry<T>(map: Map<string, TimedEntry<T>>, key: string): TimedEntry<T> | null {
    const entry = map.get(key);
    if (!entry) return null;
    if (this.clock.now().getTime() >= entry.expiresAtMs) {
      map.delete(key);
      return null;
    }
    return entry;
  }
}
