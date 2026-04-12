# Realtime Backend (Hono)

Socket-first realtime service for tournament state fanout.

## Responsibilities

- Maintain volatile tournament live state in Redis.
- Authenticate socket clients using the same JWT secret as webapp.
- Broadcast tournament-scoped and user-scoped updates.
- Accept server-to-server publish calls from webapp API routes.

## Environment Variables

- `PORT` (default: `8787`)
- `JWT_SECRET` (must match webapp JWT secret)
- `REDIS_URL` (Redis connection string)
- `REALTIME_PUBLISH_SECRET` (HMAC secret for internal publish endpoint)
- `CORS_ORIGIN` (optional, default `*`)

## Run

```bash
npm install
npm run dev
```

## Initial Socket Contract

- Client emits `tournament:subscribe` with `{ tournamentId }`
- Server emits `competition:update`, `tournament:update`, `tournament:live:start`, `tournament:live:finish`, `character:occupancy:update`
- Client can request `tournament:snapshot` with `{ tournamentId }`
