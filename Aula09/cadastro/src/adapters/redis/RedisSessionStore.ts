import type { SessionQueries, SessionStore, SessionUser } from '../../application/ports/SessionStore.js';
import type { RedisClient } from './redisClient.js';

const sessionKey = (token: string) => `session:${token}`;

/**
 * HEXAGONAL + CQRS: adaptador secundário Redis para escrita e leitura de
 * sessões com expiração automática (`SET ... EX`).
 */
export class RedisSessionStore implements SessionStore, SessionQueries {
  constructor(private readonly redis: RedisClient) {}

  async create(token: string, user: SessionUser, ttlSeconds: number): Promise<void> {
    await this.redis.set(sessionKey(token), JSON.stringify(user), {
      EX: ttlSeconds,
    });
  }

  async findByToken(token: string): Promise<SessionUser | null> {
    const raw = await this.redis.get(sessionKey(token));
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  }
}
