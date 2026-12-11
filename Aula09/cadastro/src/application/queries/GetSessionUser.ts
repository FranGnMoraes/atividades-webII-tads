import type { SessionQueries, SessionUser } from '../ports/SessionStore.js';

export interface GetSessionUserInput {
  token: string;
}

/**
 * HEXAGONAL + CQRS: query (lado da LEITURA). Busca os dados da sessão
 * autenticada diretamente na porta de leitura, sem passar pelo domínio.
 */
export class GetSessionUser {
  constructor(private readonly sessions: SessionQueries) {}

  async execute(input: GetSessionUserInput): Promise<SessionUser | null> {
    return this.sessions.findByToken(input.token);
  }
}
