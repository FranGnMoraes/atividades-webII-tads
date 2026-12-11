import { createClient } from 'redis';

function createRedisClient(url: string) {
  return createClient({ url });
}

export type RedisClient = ReturnType<typeof createRedisClient>;

/**
 * HEXAGONAL: cria e conecta o cliente Redis. A URL vem da composition root.
 */
export async function connectRedis(url: string): Promise<RedisClient> {
  const client = createRedisClient(url);
  client.on('error', (err) => console.error('[redis] erro de conexão:', err.message));
  await client.connect();
  return client;
}
