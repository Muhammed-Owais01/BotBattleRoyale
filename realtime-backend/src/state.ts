import { Redis } from 'ioredis';

export class RealtimeState {
  private readonly redis: Redis;
  private lastRedisErrorLogAt = 0;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      lazyConnect: false,
      maxRetriesPerRequest: null,
      retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
    });

    this.redis.on('error', (err) => {
      // Throttle repetitive connection errors to keep dev logs readable.
      const now = Date.now();
      if (now - this.lastRedisErrorLogAt < 3000) return;
      this.lastRedisErrorLogAt = now;
      console.error(
        `[realtime-backend] Redis connection error: ${err.message}. ` +
        'Ensure Redis is running and REDIS_URL is correct (e.g. redis://127.0.0.1:6379 for local dev).',
      );
    });

    this.redis.on('connect', () => {
      console.log('[realtime-backend] Redis connected');
    });
  }

  async setTournamentSnapshot(tournamentId: string, snapshot: unknown) {
    await this.redis.set(`rt:tournament:${tournamentId}:snapshot`, JSON.stringify(snapshot), 'EX', 3600);
  }

  async setCompetitionSnapshot(snapshot: unknown) {
    await this.redis.set('rt:competition:snapshot', JSON.stringify(snapshot), 'EX', 3600);
  }

  async getTournamentSnapshot(tournamentId: string): Promise<unknown | null> {
    const raw = await this.redis.get(`rt:tournament:${tournamentId}:snapshot`);
    return raw ? JSON.parse(raw) : null;
  }

  async getCompetitionSnapshot(): Promise<unknown | null> {
    const raw = await this.redis.get('rt:competition:snapshot');
    return raw ? JSON.parse(raw) : null;
  }

  async setUserLiveMatch(userId: string, payload: unknown) {
    await this.redis.set(`rt:user:${userId}:live`, JSON.stringify(payload), 'EX', 600);
  }

  async clearUserLiveMatch(userId: string) {
    await this.redis.del(`rt:user:${userId}:live`);
  }

  async getUserLiveMatch(userId: string): Promise<unknown | null> {
    const raw = await this.redis.get(`rt:user:${userId}:live`);
    return raw ? JSON.parse(raw) : null;
  }

  async addOnlineUser(userId: string) {
    await this.redis.sadd('rt:users:online', userId);
  }

  async removeOnlineUser(userId: string) {
    await this.redis.srem('rt:users:online', userId);
  }

  async getOnlineUsers(): Promise<string[]> {
    return this.redis.smembers('rt:users:online');
  }

  async close() {
    await this.redis.quit();
  }
}
