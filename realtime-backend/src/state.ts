import { Redis } from 'ioredis';

export class RealtimeState {
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, { lazyConnect: false, maxRetriesPerRequest: null });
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

  async close() {
    await this.redis.quit();
  }
}
