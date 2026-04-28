import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { Server as SocketIOServer } from 'socket.io';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { config } from './config.js';
import { extractBearerToken, verifyJwt } from './auth.js';
import { RealtimeState } from './state.js';
import { RealtimeEventSchema, type RealtimeEvent } from './types.js';
import { verifySignature } from './publish-auth.js';

const log = (message: string, details?: Record<string, unknown>) => {
  if (details) {
    console.log(`[realtime-backend] ${message}`, details);
    return;
  }

  console.log(`[realtime-backend] ${message}`);
};

const app = new Hono();
const state = new RealtimeState(config.redisUrl);
const onlineUsers = new Map<string, number>();

app.use('*', logger());
app.use('*', cors({
  // origin: config.corsOrigin,
  origin: "*",
  allowHeaders: ['Authorization', 'Content-Type', 'X-Realtime-Signature'],
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  credentials: true,
}));

app.get('/health', (c) => c.json({ ok: true, service: 'botbattle-realtime' }));

app.get('/realtime/tournament/:id/snapshot', async (c) => {
  const auth = c.req.header('Authorization');
  const token = extractBearerToken(auth);
  if (!token) return c.json({ error: 'Unauthorized' }, 401);

  const payload = await verifyJwt(token, config.jwtSecret);
  if (!payload) return c.json({ error: 'Unauthorized' }, 401);

  const tournamentId = c.req.param('id');
  const snapshot = await state.getTournamentSnapshot(tournamentId);
  return c.json({ tournamentId, snapshot });
});

app.get('/realtime/online-users', async (c) => {
  const auth = c.req.header('Authorization');
  const token = extractBearerToken(auth);
  if (!token) return c.json({ error: 'Unauthorized' }, 401);

  const payload = await verifyJwt(token, config.jwtSecret);
  if (!payload) return c.json({ error: 'Unauthorized' }, 401);

  const userIds = await state.getOnlineUsers();
  return c.json({ user_ids: userIds, count: userIds.length });
});

const internalPublish = async (event: RealtimeEvent, io: SocketIOServer) => {
  const payload = {
    ...event,
    emittedAt: event.emittedAt ?? Date.now(),
  };

  log('publishing realtime event', {
    event: event.event,
    tournamentId: event.tournamentId,
    userId: event.userId,
  });

  if (event.event === 'competition:update') {
    await state.setCompetitionSnapshot(payload.data ?? {});
    // Competition transitions must reach every connected authenticated client.
    io.emit(event.event, payload);
    return;
  }

  if (event.event === 'tournament:update') {
    if (event.tournamentId) {
      await state.setTournamentSnapshot(event.tournamentId, payload.data ?? {});
      io.to(`tournament:${event.tournamentId}`).emit(event.event, payload);
    }
    io.to('admins').emit(event.event, payload);
    return;
  }

  if (event.event === 'tournament:live:start') {
    if (event.userId) {
      await state.setUserLiveMatch(event.userId, payload.data ?? {});
      io.to(`user:${event.userId}`).emit(event.event, payload);
    }
    if (event.tournamentId) {
      io.to(`tournament:${event.tournamentId}`).emit(event.event, payload);
    }
    io.to('admins').emit(event.event, payload);
    return;
  }

  if (event.event === 'tournament:live:finish') {
    if (event.userId) {
      await state.clearUserLiveMatch(event.userId);
      io.to(`user:${event.userId}`).emit(event.event, payload);
    }
    if (event.tournamentId) {
      io.to(`tournament:${event.tournamentId}`).emit(event.event, payload);
    }
    io.to('admins').emit(event.event, payload);
    return;
  }

  if (event.event === 'character:occupancy:update') {
    if (event.tournamentId) {
      io.to(`tournament:${event.tournamentId}`).emit(event.event, payload);
    }
    io.to('admins').emit(event.event, payload);
  }
};

const httpServer = createServer(async (req, res) => {
  if (req.url === '/internal/publish' && req.method === 'POST') {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', async () => {
      try {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        const signature = req.headers['x-realtime-signature'];
        const provided = Array.isArray(signature) ? signature[0] : signature ?? null;
        if (!verifySignature(rawBody, provided, config.publishSecret)) {
          log('rejected publish request: invalid signature');
          res.statusCode = 401;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: 'Invalid signature' }));
          return;
        }

        const parsed = JSON.parse(rawBody);
        const event = RealtimeEventSchema.parse(parsed);
        await internalPublish(event, io);
        log('accepted publish request', {
          event: event.event,
          tournamentId: event.tournamentId,
          userId: event.userId,
        });
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ ok: true }));
      } catch (err: any) {
        log('rejected publish request', {
          error: err?.message ?? 'Invalid payload',
        });
        res.statusCode = 400;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: err?.message ?? 'Invalid payload' }));
      }
    });
    return;
  }

  // Let Socket.IO/Engine.IO handle its own transport requests.
  if ((req.url ?? '').startsWith('/socket.io')) {
    return;
  }

  const method = (req.method ?? 'GET').toUpperCase();
  const host = req.headers.host ?? `127.0.0.1:${config.port}`;
  const url = new URL(req.url ?? '/', `http://${host}`);
  const body = method === 'GET' || method === 'HEAD'
    ? undefined
    : (Readable.toWeb(req) as ReadableStream<Uint8Array>);

  const request = new Request(url, {
    method,
    headers: req.headers as any,
    body,
    // Required by undici for streamed request bodies in Node.js.
    duplex: 'half' as any,
  } as any);

  const fetchRes = await app.fetch(request);
  res.statusCode = fetchRes.status;
  fetchRes.headers.forEach((value, key) => res.setHeader(key, value));
  const ab = await fetchRes.arrayBuffer();
  res.end(Buffer.from(ab));
});

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: config.corsOrigin,
    credentials: true,
  },
  path: '/socket.io',
});

io.engine.on('connection', (rawSocket) => {
  log('websocket transport connected', {
    transport: rawSocket.transport.name,
    remoteAddress: rawSocket.request.socket.remoteAddress,
  });
});

io.use(async (socket, next) => {
  try {
    const authToken = socket.handshake.auth?.token;
    const authHeader = socket.handshake.headers.authorization;
    const token = typeof authToken === 'string'
      ? authToken
      : extractBearerToken(typeof authHeader === 'string' ? authHeader : null);

    if (!token) {
      log('socket auth rejected: missing token', { socketId: socket.id });
      next(new Error('Unauthorized'));
      return;
    }

    const payload = await verifyJwt(token, config.jwtSecret);
    if (!payload) {
      log('socket auth rejected: invalid token', { socketId: socket.id });
      next(new Error('Unauthorized'));
      return;
    }

    socket.data.userId = payload.user_id;
    // Admin status can be elevated by internal event assignment later if needed.
    socket.data.isAdmin = false;
    next();
  } catch {
    log('socket auth rejected: unexpected error', { socketId: socket.id });
    next(new Error('Unauthorized'));
  }
});

io.on('connection', async (socket) => {
  const userId = socket.data.userId as string;
  log('socket connected', { socketId: socket.id, userId });
  socket.join(`user:${userId}`);

  const prevCount = onlineUsers.get(userId) ?? 0;
  const nextCount = prevCount + 1;
  onlineUsers.set(userId, nextCount);
  if (nextCount === 1) {
    await state.addOnlineUser(userId);
  }

  // Immediately push latest competition state so users see current phase without refresh.
  const competition = await state.getCompetitionSnapshot();
  if (competition) {
    socket.emit('competition:update', {
      event: 'competition:update',
      data: competition,
      emittedAt: Date.now(),
    });
  }

  // Emit any cached live match immediately.
  const live = await state.getUserLiveMatch(userId);
  if (live) {
    socket.emit('tournament:live:start', {
      event: 'tournament:live:start',
      userId,
      data: live,
      emittedAt: Date.now(),
    });
  }

  socket.on('admin:subscribe', () => {
    socket.join('admins');
    socket.data.isAdmin = true;
    log('socket subscribed to admins', { socketId: socket.id, userId });
  });

  socket.on('tournament:subscribe', async (payload: { tournamentId?: string }) => {
    const tournamentId = payload?.tournamentId;
    if (!tournamentId) return;
    socket.join(`tournament:${tournamentId}`);
    log('socket subscribed to tournament', { socketId: socket.id, userId, tournamentId });

    const snapshot = await state.getTournamentSnapshot(tournamentId);
    socket.emit('tournament:snapshot', {
      event: 'tournament:update',
      tournamentId,
      data: snapshot,
      emittedAt: Date.now(),
    });
  });

  socket.on('tournament:unsubscribe', (payload: { tournamentId?: string }) => {
    const tournamentId = payload?.tournamentId;
    if (!tournamentId) return;
    socket.leave(`tournament:${tournamentId}`);
    log('socket unsubscribed from tournament', { socketId: socket.id, userId, tournamentId });
  });

  socket.on('disconnect', (reason) => {
    log('socket disconnected', { socketId: socket.id, userId, reason });
    const prevCount = onlineUsers.get(userId) ?? 0;
    const nextCount = prevCount - 1;
    if (nextCount <= 0) {
      onlineUsers.delete(userId);
      void state.removeOnlineUser(userId);
    } else {
      onlineUsers.set(userId, nextCount);
    }
  });
});

httpServer.listen(config.port, () => {
  log(`listening on :${config.port}`);
});

const shutdown = async () => {
  log('shutting down');
  io.removeAllListeners();
  io.close();
  await state.close();
  httpServer.close(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
