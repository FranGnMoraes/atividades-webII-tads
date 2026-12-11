/**
 * HEXAGONAL: porta de saída para geração de identificadores e tokens opacos
 * (como `challengeId` e token de sessão).
 */
export interface TokenGenerator {
  generate(): string;
}
