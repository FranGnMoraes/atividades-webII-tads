/**
 * HEXAGONAL: porta de saída para hash e comparação de senhas.
 * Os casos de uso não sabem se a implementação usa bcrypt, argon2
 * ou um dublê em memória para testes.
 */
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  compare(plain: string, hash: string): Promise<boolean>;
}
