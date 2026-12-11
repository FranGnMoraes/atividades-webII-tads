import type { Page } from './UserQueries.js';

export const LOGIN_ATTEMPT_STATUSES = [
  'INVALID_CREDENTIALS',
  'CODE_SENT',
  'INVALID_CODE',
  'EXPIRED',
  'BLOCKED',
  'SUCCESS',
] as const;

export type LoginAttemptStatus = (typeof LOGIN_ATTEMPT_STATUSES)[number];

export interface LoginAttemptSummary {
  email: string;
  status: LoginAttemptStatus;
  occurredAt: string;
}

export interface ListLoginAttemptsFilter {
  email?: string;
  status?: LoginAttemptStatus;
  page: number;
  pageSize: number;
}

/**
 * HEXAGONAL + CQRS: porta de escrita para registro do histórico de tentativas.
 */
export interface LoginAttemptRepository {
  save(attempt: LoginAttemptSummary): Promise<void>;
}

/**
 * HEXAGONAL + CQRS: porta de leitura para consulta filtrada e paginada
 * do histórico de tentativas de login.
 */
export interface LoginAttemptQueries {
  list(filter: ListLoginAttemptsFilter): Promise<Page<LoginAttemptSummary>>;
}
