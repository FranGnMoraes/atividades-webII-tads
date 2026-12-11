import type {
  ListLoginAttemptsFilter,
  LoginAttemptQueries,
  LoginAttemptSummary,
} from '../ports/LoginAttemptQueries.js';
import type { Page } from '../ports/UserQueries.js';

export type ListLoginAttemptsInput = ListLoginAttemptsFilter;

/**
 * HEXAGONAL + CQRS: query (lado da LEITURA) do histórico de tentativas de login.
 */
export class ListLoginAttempts {
  constructor(private readonly queries: LoginAttemptQueries) {}

  async execute(input: ListLoginAttemptsInput): Promise<Page<LoginAttemptSummary>> {
    return this.queries.list(input);
  }
}
