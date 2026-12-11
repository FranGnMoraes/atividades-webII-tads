export interface SessionUser {
  name: string;
  email: string;
}

/**
 * HEXAGONAL + CQRS: porta de escrita de sessões autenticadas.
 */
export interface SessionStore {
  create(token: string, user: SessionUser, ttlSeconds: number): Promise<void>;
}

/**
 * HEXAGONAL + CQRS: porta de leitura de sessões autenticadas (DTO pronto,
 * sem passar pelo domínio).
 */
export interface SessionQueries {
  findByToken(token: string): Promise<SessionUser | null>;
}
