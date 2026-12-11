import type {
  TwoFactorChallenge,
  TwoFactorChallengeStore,
} from '../../application/ports/TwoFactorChallengeStore.js';
import type { RedisClient } from './redisClient.js';

const challengeKey = (id: string) => `2fa:challenge:${id}`;
const attemptsKey = (id: string) => `2fa:attempts:${id}`;

/**
 * HEXAGONAL: adaptador secundário Redis para desafios 2FA.
 * Usa `SET ... EX` para expiração automática e `GETDEL` para consumo
 * atômico de uso único contra condições de corrida.
 */
export class RedisTwoFactorChallengeStore implements TwoFactorChallengeStore {
  constructor(private readonly redis: RedisClient) {}

  async create(challenge: TwoFactorChallenge, ttlSeconds: number): Promise<void> {
    await this.redis.set(challengeKey(challenge.id), JSON.stringify(challenge), {
      EX: ttlSeconds,
    });
  }

  async find(id: string): Promise<TwoFactorChallenge | null> {
    const raw = await this.redis.get(challengeKey(id));
    return raw ? (JSON.parse(raw) as TwoFactorChallenge) : null;
  }

  async consume(id: string): Promise<TwoFactorChallenge | null> {
    const raw = await this.redis.getDel(challengeKey(id));
    if (!raw) return null;
    await this.redis.del(attemptsKey(id));
    return JSON.parse(raw) as TwoFactorChallenge;
  }

  async getFailedAttempts(id: string): Promise<number> {
    const raw = await this.redis.get(attemptsKey(id));
    return raw ? Number(raw) : 0;
  }

  async incrementFailedAttempts(id: string, ttlSeconds: number): Promise<number> {
    const key = attemptsKey(id);
    const count = await this.redis.incr(key);
    if (count === 1) {
      const remainingTtl = await this.redis.ttl(challengeKey(id));
      await this.redis.expire(key, remainingTtl > 0 ? remainingTtl : ttlSeconds);
    }
    return count;
  }

  async invalidate(id: string): Promise<void> {
    await this.redis.del([challengeKey(id), attemptsKey(id)]);
  }
}
