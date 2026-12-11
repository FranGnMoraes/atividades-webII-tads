/**
 * HEXAGONAL: porta de saída para leitura do relógio atual.
 * Permite testar expiração de códigos e sessões sem esperar tempo real.
 */
export interface Clock {
  now(): Date;
}
