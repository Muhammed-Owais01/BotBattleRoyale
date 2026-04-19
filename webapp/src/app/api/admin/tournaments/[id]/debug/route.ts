import { NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { findUserById } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { getTournament } from '@/lib/tournament';
import { getDb } from '@/lib/db';

async function requireAdmin(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return null;
  return user;
}

/** GET /api/admin/tournaments/[id]/debug?match_id=...&round_number=... OR ?ref=mongo:match_debug_logs/<id> */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const { id: tournamentId } = await params;
  const tournament = await getTournament(tournamentId);
  if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

  const url = new URL(req.url);
  const ref = url.searchParams.get('ref')?.trim();
  const matchId = url.searchParams.get('match_id')?.trim();
  const roundNumberRaw = url.searchParams.get('round_number')?.trim();
  const parsedRoundNumber = roundNumberRaw ? Number.parseInt(roundNumberRaw, 10) : undefined;
  const roundNumber = Number.isFinite(parsedRoundNumber) ? parsedRoundNumber : undefined;

  const db = await getDb();
  let doc: any = null;

  if (ref) {
    const prefix = 'mongo:match_debug_logs/';
    if (!ref.startsWith(prefix)) {
      return NextResponse.json({ error: 'Unsupported debug ref format' }, { status: 400 });
    }

    const idPart = ref.slice(prefix.length);
    if (!ObjectId.isValid(idPart)) {
      return NextResponse.json({ error: 'Invalid debug ref id' }, { status: 400 });
    }

    doc = await db.collection('match_debug_logs').findOne({
      _id: new ObjectId(idPart),
      tournament_id: tournamentId,
    });
  } else {
    if (!matchId) {
      return NextResponse.json({ error: 'match_id required when ref is not provided' }, { status: 400 });
    }

    const filter: Record<string, any> = {
      tournament_id: tournamentId,
      match_id: matchId,
    };
    if (typeof roundNumber === 'number') {
      filter.round_number = roundNumber;
    }

    doc = await db.collection('match_debug_logs').findOne(filter, {
      sort: { created_at: -1, _id: -1 },
    });
  }

  if (!doc) {
    return NextResponse.json({ error: 'Debug log not found' }, { status: 404 });
  }

  const { _id, ...rest } = doc;
  return NextResponse.json({
    debug_log_id: _id.toString(),
    debug_log_ref: `mongo:match_debug_logs/${_id.toString()}`,
    debug_log: rest,
  });
}
