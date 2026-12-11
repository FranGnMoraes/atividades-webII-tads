import type { Clock } from '../../application/ports/Clock.js';
import type { SessionQueries, SessionStore, SessionUser } from '../../application/ports/SessionStore.js';

interface TimedSession {
  user: SessionUser;
  expiresAtMs: number;
}

/**
 * HEXAGONAL + CQRS: adaptador em memória para escrita e leitura de sessões.
 */
export class InMemorySessionStore implements SessionStore, SessionQueries {
  private readonly sessions = new Map<string, TimedSession>();

  constructor(private readonly clock: Clock) {}

  async create(token: string, user: SessionUser, ttlSeconds: number): Promise<void> {
    const expiresAtMs = this.clock.now().getTime() + ttlSeconds * 1000;
    this.sessions.set(token, { user: { ...user }, expiresAtMs });
  }

  async findByToken(token: string): Promise<SessionUser | null> {
    const entry = this.sessions.get(token);
    if (!entry) return null;
    if (this.clock.now().getTime() >= entry.expiresAtMs) {
      this.sessions.delete(token);
      return null;
    }
    return { ...entry.user };
  }
}
