import type {
  ListLoginAttemptsFilter,
  LoginAttemptQueries,
  LoginAttemptSummary,
} from '../../application/ports/LoginAttemptQueries.js';
import type { Page } from '../../application/ports/UserQueries.js';
import type { InMemoryDatabase } from './InMemoryDatabase.js';

/**
 * HEXAGONAL + CQRS: adaptador secundário do lado da LEITURA para o histórico
 * de tentativas. Filtra, ordena do mais recente ao mais antigo e pagina.
 */
export class InMemoryLoginAttemptQueries implements LoginAttemptQueries {
  constructor(private readonly db: InMemoryDatabase) {}

  async list(filter: ListLoginAttemptsFilter): Promise<Page<LoginAttemptSummary>> {
    const emailFilter = filter.email?.toLowerCase();

    const matching = [...this.db.loginAttempts]
      .reverse()
      .filter((item) => {
        if (emailFilter && item.email.toLowerCase() !== emailFilter) return false;
        if (filter.status && item.status !== filter.status) return false;
        return true;
      });

    const start = (filter.page - 1) * filter.pageSize;
    const items = matching.slice(start, start + filter.pageSize);

    return {
      items,
      total: matching.length,
      page: filter.page,
      pageSize: filter.pageSize,
    };
  }
}
