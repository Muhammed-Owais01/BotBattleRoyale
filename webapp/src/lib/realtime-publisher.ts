import crypto from 'node:crypto';

type RealtimeEventName =
  | 'competition:update'
  | 'tournament:update'
  | 'tournament:live:start'
  | 'tournament:live:finish'
  | 'character:occupancy:update';

interface PublishInput {
  event: RealtimeEventName;
  tournamentId?: string;
  userId?: string;
  data?: unknown;
}

function getConfig() {
  const baseUrl = process.env.REALTIME_BACKEND_URL;
  const secret = process.env.REALTIME_PUBLISH_SECRET;
  if (!baseUrl || !secret) return null;
  return { baseUrl, secret };
}

function signPayload(rawBody: string, secret: string) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export async function publishRealtimeEvent(input: PublishInput) {
  const config = getConfig();
  if (!config) return;

  const body = JSON.stringify({
    event: input.event,
    tournamentId: input.tournamentId,
    userId: input.userId,
    data: input.data,
    emittedAt: Date.now(),
  });

  const signature = signPayload(body, config.secret);

  try {
    await fetch(`${config.baseUrl.replace(/\/$/, '')}/internal/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Realtime-Signature': signature,
      },
      body,
      cache: 'no-store',
    });
  } catch {
    // Realtime fanout is best-effort and must not block primary mutations.
  }
}
