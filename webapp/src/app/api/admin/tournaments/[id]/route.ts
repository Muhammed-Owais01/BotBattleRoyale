import { NextResponse } from 'next/server';
import { findUserById, findSubmissionById } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { getTournament, updateMatchResult, updateTournament } from '@/lib/tournament';
import type { MatchResult } from '@/lib/tournament';
import { HeadlessGame } from '@/lib/game-engine';

async function requireAdmin(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return null;
  return user;
}

/** POST /api/admin/tournaments/[id]/run-match — run a specific match */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const { id: tournamentId } = await params;
  const body = await req.json();
  const { round_number, match_id, advance_winners_count, advance_losers_count } = body;

  if (round_number === undefined || !match_id) {
    return NextResponse.json({ error: 'round_number and match_id required' }, { status: 400 });
  }

  const tournament = await getTournament(tournamentId);
  if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

  const round = tournament.rounds.find(r => r.round_number === round_number);
  if (!round) return NextResponse.json({ error: 'Round not found' }, { status: 404 });

  const match = round.matches.find(m => m.match_id === match_id);
  if (!match) return NextResponse.json({ error: 'Match not found' }, { status: 404 });

  if (match.participants.length < 2) {
    return NextResponse.json({ error: 'Need at least 2 participants for a match' }, { status: 400 });
  }

  try {
    // Build code map from submissions
    const game = new HeadlessGame();
    const participantMap = new Map<string, { bot_name: string; username: string; submission_id: string }>();

    for (const subId of match.participants) {
      const sub = await findSubmissionById(subId);
      if (!sub) {
        return NextResponse.json({ error: `Submission ${subId} not found` }, { status: 400 });
      }
      const user = await findUserById(sub.user_id);
      const botId = `${user?.username ?? 'unknown'}_${sub.bot_name}`;
      game.addBotFromCode(sub.code, botId);
      participantMap.set(botId, {
        bot_name: sub.bot_name,
        username: user?.username ?? 'unknown',
        submission_id: subId,
      });
    }

    const gameResult = game.runFull(3);

    // Map game results to match results with submission IDs
    const matchResults: MatchResult[] = gameResult.results.map(r => {
      const info = participantMap.get(r.id);
      return {
        bot_id: r.id,
        bot_name: info?.bot_name ?? r.id,
        username: info?.username ?? 'unknown',
        submission_id: info?.submission_id ?? '',
        placement: r.placement,
        kills: r.kills,
        damage_dealt: r.damage_dealt,
        survived_turns: r.survived_turns,
        color: r.color,
      };
    });

    // Sort by placement
    matchResults.sort((a, b) => a.placement - b.placement);

    // Determine who advances based on counts
    const winnersCount = advance_winners_count ?? round.advance_winners_count;
    const losersCount = advance_losers_count ?? round.advance_losers_count;

    const advancedWinners = matchResults.slice(0, winnersCount).map(r => r.submission_id);
    const advancedLosers = matchResults.slice(winnersCount, winnersCount + losersCount).map(r => r.submission_id);
    const eliminated = matchResults.slice(winnersCount + losersCount).map(r => r.submission_id);

    // Save results
    await updateMatchResult(
      tournamentId,
      round_number,
      match_id,
      matchResults,
      gameResult.total_turns,
      advancedWinners,
      advancedLosers,
      eliminated,
    );

    return NextResponse.json({
      match_id,
      results: matchResults,
      frames: gameResult.frames,
      total_turns: gameResult.total_turns,
      advanced_winners: advancedWinners,
      advanced_losers: advancedLosers,
      eliminated,
    });
  } catch (e: any) {
    return NextResponse.json({ error: `Match failed: ${e.message}` }, { status: 500 });
  }
}

/** GET /api/admin/tournaments/[id]/run-match — get tournament details */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const { id: tournamentId } = await params;
  const tournament = await getTournament(tournamentId);
  if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

  return NextResponse.json({ tournament });
}

/** DELETE /api/admin/tournaments/[id]/run-match — delete tournament */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const { id: tournamentId } = await params;
  const { deleteTournament } = await import('@/lib/tournament');
  await deleteTournament(tournamentId);
  return NextResponse.json({ success: true });
}
