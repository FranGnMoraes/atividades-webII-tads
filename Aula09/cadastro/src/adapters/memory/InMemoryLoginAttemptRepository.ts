import type {
  LoginAttemptRepository,
  LoginAttemptSummary,
} from '../../application/ports/LoginAttemptQueries.js';
import type { InMemoryDatabase } from './InMemoryDatabase.js';

/**
 * HEXAGONAL + CQRS: adaptador secundário de escrita do histórico de tentativas.
 */
export class InMemoryLoginAttemptRepository implements LoginAttemptRepository {
  constructor(private readonly db: InMemoryDatabase) {}

  async save(attempt: LoginAttemptSummary): Promise<void> {
    this.db.loginAttempts.push({ ...attempt });
  }
}
