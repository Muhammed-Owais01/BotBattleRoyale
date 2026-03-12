import { NextResponse } from 'next/server';
import { findUserById, getActiveSubmissions, findSubmissionById, cleanupOldLiveMatches } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { getDb } from '@/lib/db';
import {
  createTournament,
  getAllTournaments,
  addParticipants,
  removeParticipant,
  generateRound,
  updateTournament,
} from '@/lib/tournament';

async function requireAdmin(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return null;
  return user;
}

/** GET /api/admin/tournaments — list all tournaments */
export async function GET(req: Request) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const tournaments = await getAllTournaments();
  return NextResponse.json({ tournaments });
}

/** POST /api/admin/tournaments — create a tournament or perform actions */
export async function POST(req: Request) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const body = await req.json();
  const { action } = body;

  if (action === 'create') {
    const { name, players_per_match = 10, total_rounds = 3 } = body;
    if (!name) return NextResponse.json({ error: 'Name required' }, { status: 400 });
    const tournament = await createTournament(name, players_per_match, total_rounds);
    return NextResponse.json({ tournament }, { status: 201 });
  }

  if (action === 'add_participants') {
    const { tournament_id, submission_ids } = body;
    if (!tournament_id || !submission_ids?.length) {
      return NextResponse.json({ error: 'tournament_id and submission_ids required' }, { status: 400 });
    }
    const botNames: string[] = [];
    const usernames: string[] = [];
    for (const sid of submission_ids) {
      const sub = await findSubmissionById(sid);
      if (sub) {
        botNames.push(sub.bot_name);
        const user = await findUserById(sub.user_id);
        usernames.push(user?.username ?? 'unknown');
      } else {
        botNames.push('unknown');
        usernames.push('unknown');
      }
    }
    const tournament = await addParticipants(tournament_id, submission_ids, botNames, usernames);
    return NextResponse.json({ tournament });
  }

  if (action === 'add_all_active') {
    const { tournament_id } = body;
    if (!tournament_id) return NextResponse.json({ error: 'tournament_id required' }, { status: 400 });
    const active = await getActiveSubmissions();
    const ids = active.map(s => s.id);
    const names = active.map(s => s.bot_name);
    const users = active.map(s => s.username ?? 'unknown');
    const tournament = await addParticipants(tournament_id, ids, names, users);
    return NextResponse.json({ tournament });
  }

  if (action === 'remove_participant') {
    const { tournament_id, submission_id } = body;
    if (!tournament_id || !submission_id) {
      return NextResponse.json({ error: 'tournament_id and submission_id required' }, { status: 400 });
    }
    const tournament = await removeParticipant(tournament_id, submission_id);
    return NextResponse.json({ tournament });
  }

  if (action === 'generate_round') {
    const {
      tournament_id,
      round_number,
      bracket = 'initial',
      participant_ids,
      advance_winners = 4,
      advance_losers = 3,
      round_name,
      players_per_match,
    } = body;
    if (!tournament_id) return NextResponse.json({ error: 'tournament_id required' }, { status: 400 });

    const { getTournament } = await import('@/lib/tournament');
    const tournament = await getTournament(tournament_id);
    if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

    // Determine which participants to include
    let ids: string[];
    if (participant_ids?.length) {
      ids = participant_ids;
    } else if (bracket === 'initial') {
      ids = tournament.participants.map(p => p.submission_id);
    } else if (bracket === 'winners') {
      ids = tournament.participants.filter(p => p.bracket === 'winners').map(p => p.submission_id);
    } else if (bracket === 'losers') {
      ids = tournament.participants.filter(p => p.bracket === 'losers').map(p => p.submission_id);
    } else {
      ids = tournament.participants.filter(p => p.bracket !== 'eliminated').map(p => p.submission_id);
    }

    const ppm = players_per_match || tournament.config.players_per_match;
    const round = generateRound(ids, ppm, round_number, bracket, advance_winners, advance_losers, round_name);

    // Add or replace this round number
    const rounds = tournament.rounds.filter(r => r.round_number !== round_number);
    rounds.push(round);
    rounds.sort((a, b) => a.round_number - b.round_number);

    const updated = await updateTournament(tournament_id, { rounds });
    return NextResponse.json({ tournament: updated });
  }

  if (action === 'purge_data') {
    const db = await getDb();
    // Delete ALL finished live matches
    const liveResult = await db.collection('live_matches').deleteMany({ status: 'done' });
    // Optionally delete all match_replays for a specific tournament
    const { tournament_id } = body;
    let replayResult = { deletedCount: 0 };
    if (tournament_id) {
      replayResult = await db.collection('match_replays').deleteMany({ tournament_id });
    }
    return NextResponse.json({
      purged: {
        live_matches_deleted: liveResult.deletedCount,
        match_replays_deleted: replayResult.deletedCount,
      },
    });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
