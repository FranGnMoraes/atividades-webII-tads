import { randomBytes } from 'node:crypto';
import type { TokenGenerator } from '../../application/ports/TokenGenerator.js';

/**
 * HEXAGONAL: adaptador secundário que gera identificadores e tokens
 * criptograficamente aleatórios com `node:crypto`.
 */
export class CryptoTokenGenerator implements TokenGenerator {
  generate(): string {
    return randomBytes(24).toString('hex');
  }
}
