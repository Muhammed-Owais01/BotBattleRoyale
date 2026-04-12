export const config = {
  port: Number(process.env.PORT ?? 8787),
  jwtSecret: process.env.JWT_SECRET ?? 'vibe-coding-bot-battle-royale-2026-secret-key!',
  redisUrl: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  publishSecret: process.env.REALTIME_PUBLISH_SECRET ?? 'botbattle-realtime-publish-secret',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
};
