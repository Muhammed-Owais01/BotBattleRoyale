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

Local dev note:

- If you run `npm run dev` on your host machine, set `REDIS_URL=redis://127.0.0.1:6379`. Then also run `docker run -d --name botbattle-redis-local -p 6379:6379 redis:7-alpine`. To stop it `docker rm -f botbattle-redis-local`.
- If you run via Docker Compose, the service hostname is `redis`, so `REDIS_URL=redis://redis:6379`.

## Run

```bash
npm install
npm run dev
```

## Docker Deployment (Nginx + Realtime API + Redis)

This folder now ships with a production-ready stack:

- `nginx` reverse proxy (public entry on port 80)
- `realtime-backend` API (internal container network)
- `redis` (internal container network)

1. Create env file from the example:

```bash
cp .env.example .env
```

2. Set secure values in `.env` for:

- `JWT_SECRET`
- `REALTIME_PUBLISH_SECRET`
- `CORS_ORIGIN`

3. Build and run in detached mode:

```bash
docker compose up -d --build
```

4. Check health:

```bash
docker compose ps
curl http://localhost/health
```

5. Stop services:

```bash
docker compose down
```

Notes:

- Public traffic enters via Nginx on port `80`.
- The realtime API listens on internal port `8787` (not publicly exposed).
- Redis listens on internal port `6379` (not publicly exposed).
- Redis data persists in the named volume `redis_data`.
- In Docker, Redis is reached via `redis://redis:6379`.

## DigitalOcean Droplet Checklist

1. DNS:

- Point your domain/subdomain A record to the droplet public IP.

2. Open firewall ports:

- Allow inbound `22` (SSH), `80` (HTTP), and `443` (HTTPS when you add TLS).
- Keep `6379` closed to the public internet.

3. Deploy:

```bash
docker compose pull
docker compose up -d --build
docker compose ps
```

4. Verify:

```bash
curl http://YOUR_DOMAIN_OR_IP/health
```

5. TLS/HTTPS (recommended before production traffic):

- Use Certbot (host-based) or a reverse-proxy certificate workflow and terminate HTTPS in Nginx.
- After TLS is configured, expose `443:443` and redirect HTTP to HTTPS.

## Initial Socket Contract

- Client emits `tournament:subscribe` with `{ tournamentId }`
- Server emits `competition:update`, `tournament:update`, `tournament:live:start`, `tournament:live:finish`, `character:occupancy:update`
- Client can request `tournament:snapshot` with `{ tournamentId }`
