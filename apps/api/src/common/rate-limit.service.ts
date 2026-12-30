import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';
import { REDIS } from '../redis/redis.module';

/** Limitation de débit à fenêtre fixe, stockée dans Redis. */
@Injectable()
export class RateLimitService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Pick<Env, 'IP_RATE_LIMIT_FACTOR'>,
  ) {}

  /**
   * Limite par adresse IP : comme `consume`, avec le facteur `IP_RATE_LIMIT_FACTOR` (1 en
   * production) pour les parcours de bout en bout, qui viennent tous de la même adresse.
   */
  consumeForIp(key: string, limit: number, windowSeconds: number): Promise<void> {
    return this.consume(key, limit * this.env.IP_RATE_LIMIT_FACTOR, windowSeconds);
  }

  /** Lève 429 si `key` a dépassé `limit` appels dans la fenêtre de `windowSeconds`. */
  async consume(key: string, limit: number, windowSeconds: number): Promise<void> {
    if (this.redis.status === 'wait') await this.redis.connect();
    const redisKey = `rl:${key}`;
    const [[, count]] = (await this.redis
      .multi()
      .incr(redisKey)
      .expire(redisKey, windowSeconds, 'NX')
      .exec()) as [[null, number], [null, number]];
    if (count > limit) {
      throw new HttpException(
        'Trop de tentatives. Réessayez dans quelques minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** Lève 429 si `key` a déjà atteint `limit` (sans compter cet appel) : pour ne compter que les échecs. */
  async assertBelow(key: string, limit: number): Promise<void> {
    if (this.redis.status === 'wait') await this.redis.connect();
    const count = Number((await this.redis.get(`rl:${key}`)) ?? 0);
    if (count >= limit) {
      throw new HttpException(
        'Trop de tentatives. Réessayez dans quelques minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
