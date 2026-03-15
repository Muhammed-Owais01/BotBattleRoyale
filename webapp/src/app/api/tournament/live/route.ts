import { NextResponse } from 'next/server';
import { findUserById, findLiveMatchForUser } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

/** GET /api/tournament/live — polls for any active tournament match the user is in */
export async function GET(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return NextResponse.json({ active: false });
  const payload = await verifyToken(token);
  if (!payload) return NextResponse.json({ active: false });
  const user = await findUserById(payload.user_id);
  if (!user) return NextResponse.json({ active: false });

  const result = await findLiveMatchForUser(user.id);
  if (!result) {
    return NextResponse.json({ active: false });
  }

  const { doc, botId } = result;
  const frames = doc.spawn_frames[botId] ?? [];
  const results = doc.spawn_results[botId] ?? [];

  return NextResponse.json({
    active: true,
    match_id: doc.match_id,
    tournament_id: doc.tournament_id,
    frames,
    results,
    status: doc.status,
    playback_start: doc.playback_start,
  });
}

