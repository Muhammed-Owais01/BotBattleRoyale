import { NextResponse } from 'next/server';
import { findUserById, getActiveSubmissions, createCompetition } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { HeadlessGame } from '@/lib/game-engine';

export async function POST(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const payload = await verifyToken(token);
  if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const activeBots = await getActiveSubmissions();
  if (activeBots.length < 2) {
    return NextResponse.json({ error: 'Need at least 2 active submissions' }, { status: 400 });
  }

  try {
    const game = new HeadlessGame();
    for (const sub of activeBots) {
      const botId = `${sub.username ?? 'unknown'}_${sub.bot_name}`;
      game.addBotFromCode(sub.code, botId);
    }
    const result = game.runFull(3);

    const now = new Date();
    const comp = await createCompetition(
      `Vibe Coding Battle - ${now.toISOString().slice(0, 16).replace('T', ' ')}`,
      result.total_turns,
      result.results,
    );

    return NextResponse.json({ ...result, competition_id: comp.id });
  } catch (e: any) {
    return NextResponse.json({ error: `Competition failed: ${e.message}` }, { status: 500 });
  }
}
