import type { LoginAttemptSummary } from '../../application/ports/LoginAttemptQueries.js';
import type { User } from '../../domain/User.js';

/**
 * HEXAGONAL + CQRS: o "banco" em memória, compartilhado pelos adaptadores
 * de escrita (`InMemoryUserRepository`, `InMemoryLoginAttemptRepository`)
 * e pelos de leitura (`InMemoryUserQueries`, `InMemoryLoginAttemptQueries`).
 */
export class InMemoryDatabase {
  readonly users = new Map<string, User>();
  readonly loginAttempts: LoginAttemptSummary[] = [];
}
