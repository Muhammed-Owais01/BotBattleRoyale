import { NextResponse } from 'next/server';
import { findUserById, getActiveSubmissions, getLatestSubmissionsByUserIds, findSubmissionById, cleanupOldLiveMatches, createSubmission, deactivateUserBots } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { getDb } from '@/lib/db';
import {
  createTournament,
  getAllTournaments,
  addParticipants,
  removeParticipant,
  generateRound,
  updateTournament,
  getTournament,
  startCodingPhase,
  lockSubmissions,
  startMatchesPhase,
  autoGenerateRoundMatches,
  moveParticipantBetweenMatches,
  advancePhase,
  phaseRoundNumber,
  createEmptyMatch,
  deleteMatch,
  addToMatch,
  removeFromMatch,
  resetMatch,
  removeParticipantFull,
  addDraftToMatch,
} from '@/lib/tournament';
import type { RoundConfig } from '@/lib/tournament';
import { BOT_TEMPLATE } from '@/lib/bot-template';
import { publishRealtimeEvent } from '@/lib/realtime-publisher';

async function requireAdmin(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return null;
  return user;
}

async function publishTournamentState(tournament: any) {
  if (!tournament?.id) return;
  await Promise.all([
    publishRealtimeEvent({
      event: 'tournament:update',
      tournamentId: tournament.id,
      data: {
        id: tournament.id,
        competition_phase: tournament.competition_phase,
        rounds: tournament.rounds,
        participants: tournament.participants,
        submissions_locked: tournament.submissions_locked,
        coding_deadline: tournament.coding_deadline ?? null,
      },
    }),
    publishRealtimeEvent({
      event: 'competition:update',
      tournamentId: tournament.id,
      data: {
        id: tournament.id,
        name: tournament.name,
        phase: tournament.competition_phase,
        round_number: phaseRoundNumber(tournament.competition_phase ?? 'setup'),
        coding_deadline: tournament.coding_deadline ?? null,
        submissions_locked: tournament.submissions_locked ?? false,
      },
    }),
  ]);
}

async function fetchOnlineUserIds(authHeader: string | null): Promise<Set<string> | null> {
  const baseUrl = process.env.REALTIME_BACKEND_URL;
  if (!baseUrl || !authHeader) return null;

  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/realtime/online-users`, {
      headers: { Authorization: authHeader },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data.user_ids)) return null;
    return new Set(data.user_ids.map((id: unknown) => String(id)));
  } catch {
    return null;
  }
}

function normalizeDefaultBotName(_name: string): string {
  const adjectives = [
    'ember', 'silent', 'iron', 'dusty', 'crimson', 'frost', 'wild', 'shadow', 'gold', 'storm',
  ];
  const nouns = [
    'fox', 'raven', 'golem', 'spark', 'blade', 'wanderer', 'emberling', 'warden', 'seer', 'rook',
  ];
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  const suffix = Math.floor(Math.random() * 900 + 100);
  return `npc_${adj}_${noun}_${suffix}`;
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
    const { name, players_per_match = 10, total_rounds = 3, round_configs } = body;
    if (!name) return NextResponse.json({ error: 'Name required' }, { status: 400 });
    const tournament = await createTournament(name, players_per_match, total_rounds);
    // Save round configs if provided
    if (round_configs) {
      await updateTournament(tournament.id, {
        round_configs,
        competition_phase: 'setup',
        submissions_locked: false,
        carried_levels: {},
      });
    } else {
      // Default round configs
      const defaultConfigs: RoundConfig[] = [
        { round_number: 1, coding_time_minutes: 20, target_playback_seconds: 120, winners_per_match: 5, losers_per_match: 5 },
        { round_number: 2, coding_time_minutes: 20, target_playback_seconds: 120, winners_per_match: 5, losers_per_match: 0 },
        { round_number: 3, coding_time_minutes: 25, target_playback_seconds: 180, winners_per_match: 1, losers_per_match: 0 },
      ];
      await updateTournament(tournament.id, {
        round_configs: defaultConfigs,
        competition_phase: 'setup',
        submissions_locked: false,
        carried_levels: {},
      });
    }
    const updated = await getTournament(tournament.id);
    await publishTournamentState(updated);
    return NextResponse.json({ tournament: updated }, { status: 201 });
  }

  if (action === 'add_participants') {
    const { tournament_id, submission_ids } = body;
    if (!tournament_id || !submission_ids?.length) {
      return NextResponse.json({ error: 'tournament_id and submission_ids required' }, { status: 400 });
    }
    const botNames: string[] = [];
    const usernames: string[] = [];
    const userIds: string[] = [];
    for (const sid of submission_ids) {
      const sub = await findSubmissionById(sid);
      if (sub) {
        botNames.push(sub.bot_name);
        const user = await findUserById(sub.user_id);
        usernames.push(user?.username ?? 'unknown');
        userIds.push(sub.user_id);
      } else {
        botNames.push('unknown');
        usernames.push('unknown');
        userIds.push('');
      }
    }
    const tournament = await addParticipants(tournament_id, submission_ids, botNames, usernames, userIds);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'add_all_active') {
    const { tournament_id } = body;
    if (!tournament_id) return NextResponse.json({ error: 'tournament_id required' }, { status: 400 });
    const active = await getActiveSubmissions();
    const ids = active.map(s => s.id);
    const names = active.map(s => s.bot_name);
    const users = active.map(s => s.username ?? 'unknown');
    const userIds = active.map(s => s.user_id);
    const tournament = await addParticipants(tournament_id, ids, names, users, userIds);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'remove_participant') {
    const { tournament_id, submission_id } = body;
    if (!tournament_id || !submission_id) {
      return NextResponse.json({ error: 'tournament_id and submission_id required' }, { status: 400 });
    }
    const tournament = await removeParticipantFull(tournament_id, submission_id);
    await publishTournamentState(tournament);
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
    await publishTournamentState(updated);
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

  // ── Competition Flow Actions ─────────────────────────────────

  if (action === 'start_coding_phase') {
    const { tournament_id, round_number } = body;
    if (!tournament_id || !round_number) {
      return NextResponse.json({ error: 'tournament_id and round_number required' }, { status: 400 });
    }
    const tournament = await startCodingPhase(tournament_id, round_number);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'lock_submissions') {
    const { tournament_id } = body;
    if (!tournament_id) return NextResponse.json({ error: 'tournament_id required' }, { status: 400 });

    const tournament = await getTournament(tournament_id);
    if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

    const onlineUserIds = await fetchOnlineUserIds(req.headers.get('Authorization'));
    const onlineCheckFailed = onlineUserIds === null;
    const phase = tournament.competition_phase ?? 'setup';
    const roundNumber = phaseRoundNumber(phase);
    const allowAutoAdd = phase === 'setup' || phase === 'round_1_coding';
    const activeSubs = await getActiveSubmissions();
    const activeByUser = new Map(activeSubs.map(s => [s.user_id, s]));
    const existingUserIds = new Set(tournament.participants.map(p => p.user_id));

    // Auto-submit default code for participants without active submissions
    const autoSubmitted: string[] = [];
    const offlineSkipped: string[] = [];
    const autoAdded: string[] = [];

    // Auto-add logged-in users without submissions (Round 1 only)
    if (!onlineCheckFailed && allowAutoAdd) {
      for (const userId of onlineUserIds) {
        if (existingUserIds.has(userId)) continue;
        const user = await findUserById(userId);
        if (!user || user.is_admin) continue;

        const activeSub = activeByUser.get(userId);
        if (activeSub) {
          tournament.participants.push({
            submission_id: activeSub.id,
            bot_name: activeSub.bot_name,
            username: activeSub.username ?? user.username,
            user_id: userId,
            bracket: 'pending',
          });
        } else {
          await deactivateUserBots(user.id);
          const newSub = await createSubmission(user.id, normalizeDefaultBotName(user.username), BOT_TEMPLATE, {
            tournament_id: tournament_id,
            round_number: roundNumber || undefined,
            submission_source: 'auto',
          });
          tournament.participants.push({
            submission_id: newSub.id,
            bot_name: newSub.bot_name,
            username: user.username,
            user_id: userId,
            bracket: 'pending',
          });
          autoSubmitted.push(user.username);
        }

        existingUserIds.add(userId);
        autoAdded.push(user.username);
      }
    }

    for (const p of tournament.participants) {
      if (p.bracket === 'eliminated') continue;
      const activeSub = activeByUser.get(p.user_id);
      if (activeSub) {
        if (p.submission_id !== activeSub.id) {
          p.submission_id = activeSub.id;
          p.bot_name = activeSub.bot_name;
        }
        continue;
      }

      if (onlineCheckFailed || !onlineUserIds?.has(p.user_id)) {
        offlineSkipped.push(p.username);
        continue;
      }

      // Find the user and create a default submission
      const user = await findUserById(p.user_id);
      if (user) {
        await deactivateUserBots(user.id);
        const defaultName = normalizeDefaultBotName(p.bot_name || user.username);
        const newSub = await createSubmission(user.id, defaultName, BOT_TEMPLATE, {
          tournament_id: tournament_id,
          round_number: roundNumber || undefined,
          submission_source: 'auto',
        });
        // Update participant's submission_id to the new one
        p.submission_id = newSub.id;
        p.bot_name = defaultName;
        autoSubmitted.push(p.username);
      }
    }

    await lockSubmissions(tournament_id);
    if (autoSubmitted.length > 0) {
      await updateTournament(tournament_id, {
        participants: tournament.participants,
        auto_submitted: [...(tournament.auto_submitted ?? []), ...autoSubmitted],
      });
    }

    const updated = await getTournament(tournament_id);
    await publishTournamentState(updated);
    return NextResponse.json({
      tournament: updated,
      auto_submitted: autoSubmitted,
      auto_added: autoAdded,
      offline_skipped: offlineSkipped,
      online_check_failed: onlineCheckFailed,
    });
  }

  if (action === 'start_matches_phase') {
    const { tournament_id, round_number } = body;
    if (!tournament_id || !round_number) {
      return NextResponse.json({ error: 'tournament_id and round_number required' }, { status: 400 });
    }
    const tournament = await startMatchesPhase(tournament_id, round_number);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'auto_generate_matches') {
    const { tournament_id, round_number } = body;
    if (!tournament_id || !round_number) {
      return NextResponse.json({ error: 'tournament_id and round_number required' }, { status: 400 });
    }
    const tournament = await autoGenerateRoundMatches(tournament_id, round_number);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'move_participant') {
    const { tournament_id, round_number, submission_id, from_match_id, to_match_id } = body;
    if (!tournament_id || !round_number || !submission_id || !from_match_id || !to_match_id) {
      return NextResponse.json({ error: 'tournament_id, round_number, submission_id, from_match_id, to_match_id required' }, { status: 400 });
    }
    const tournament = await moveParticipantBetweenMatches(tournament_id, round_number, submission_id, from_match_id, to_match_id);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'advance_phase') {
    const { tournament_id } = body;
    if (!tournament_id) return NextResponse.json({ error: 'tournament_id required' }, { status: 400 });
    const tournament = await advancePhase(tournament_id);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'update_round_config') {
    const { tournament_id, round_configs } = body;
    if (!tournament_id || !round_configs) {
      return NextResponse.json({ error: 'tournament_id and round_configs required' }, { status: 400 });
    }
    const tournament = await updateTournament(tournament_id, { round_configs });
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'refresh_participants') {
    // Refresh participant list with latest active submissions
    const { tournament_id } = body;
    if (!tournament_id) return NextResponse.json({ error: 'tournament_id required' }, { status: 400 });
    const tournament = await getTournament(tournament_id);
    if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

    // Update each participant's submission to their latest submission (by updated_at)
    const userIds = tournament.participants.map(p => p.user_id).filter(Boolean);
    const latest = await getLatestSubmissionsByUserIds(userIds);
    const activeByUser = new Map(latest.map(s => [s.user_id, s]));

    // Build old->new submission_id mapping for updating match references
    const idMapping = new Map<string, string>();
    const existingUserIds = new Set(tournament.participants.map(p => p.user_id));
    let newlyAdded = 0;

    for (const p of tournament.participants) {
      const latestSub = activeByUser.get(p.user_id);
      if (latestSub && latestSub.id !== p.submission_id) {
        idMapping.set(p.submission_id, latestSub.id);
        p.submission_id = latestSub.id;
        p.bot_name = latestSub.bot_name;
      }
    }

    // NEW: If we are in setup or coding phase of the first round, auto-add new users who submitted code
    const phase = tournament.competition_phase ?? 'setup';
    if (phase === 'setup' || phase === 'round_1_coding') {
      const active = await getActiveSubmissions();
      for (const sub of active) {
        if (!existingUserIds.has(sub.user_id)) {
          tournament.participants.push({
            submission_id: sub.id,
            bot_name: sub.bot_name,
            username: sub.username ?? 'unknown',
            user_id: sub.user_id,
            bracket: 'pending',
          });
          newlyAdded++;
          existingUserIds.add(sub.user_id);
        }
      }
    }

    // Update match references in all rounds
    if (idMapping.size > 0) {
      for (const round of tournament.rounds) {
        for (const match of round.matches) {
          match.participants = match.participants.map(id => idMapping.get(id) ?? id);
        }
      }
    }

    const updated = await updateTournament(tournament_id, {
      participants: tournament.participants,
      rounds: tournament.rounds,
    });
    await publishTournamentState(updated);
    return NextResponse.json({
      tournament: updated,
      refreshed: idMapping.size,
      added: newlyAdded
    });
  }

  // ── Manual Match Management Actions ─────────────────────────

  if (action === 'create_match') {
    const { tournament_id, round_number } = body;
    if (!tournament_id || !round_number) {
      return NextResponse.json({ error: 'tournament_id and round_number required' }, { status: 400 });
    }
    const tournament = await createEmptyMatch(tournament_id, round_number);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'delete_match') {
    const { tournament_id, round_number, match_id } = body;
    if (!tournament_id || !round_number || !match_id) {
      return NextResponse.json({ error: 'tournament_id, round_number and match_id required' }, { status: 400 });
    }
    const tournament = await deleteMatch(tournament_id, round_number, match_id);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'add_to_match') {
    const { tournament_id, round_number, match_id, submission_id } = body;
    if (!tournament_id || !round_number || !match_id || !submission_id) {
      return NextResponse.json({ error: 'tournament_id, round_number, match_id, submission_id required' }, { status: 400 });
    }
    const tournament = await addToMatch(tournament_id, round_number, match_id, submission_id);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'add_draft_to_match') {
    const { tournament_id, round_number, match_id, submission_id, participant_name } = body;
    if (!tournament_id || !round_number || !match_id || !submission_id || !participant_name) {
      return NextResponse.json({ error: 'tournament_id, round_number, match_id, submission_id, participant_name required' }, { status: 400 });
    }
    const tournament = await addDraftToMatch(tournament_id, round_number, match_id, submission_id, participant_name);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'remove_from_match') {
    const { tournament_id, round_number, match_id, submission_id } = body;
    if (!tournament_id || !round_number || !match_id || !submission_id) {
      return NextResponse.json({ error: 'tournament_id, round_number, match_id, submission_id required' }, { status: 400 });
    }
    const tournament = await removeFromMatch(tournament_id, round_number, match_id, submission_id);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  if (action === 'reset_match') {
    const { tournament_id, round_number, match_id } = body;
    if (!tournament_id || !round_number || !match_id) {
      return NextResponse.json({ error: 'tournament_id, round_number, match_id required' }, { status: 400 });
    }
    const tournament = await resetMatch(tournament_id, round_number, match_id);
    await publishTournamentState(tournament);
    return NextResponse.json({ tournament });
  }

  // ── Manual Control Actions ──

  if (action === 'rollback_round') {
    const { tournament_id, round_number } = body;
    if (!tournament_id || !round_number) {
      return NextResponse.json({ error: 'tournament_id and round_number required' }, { status: 400 });
    }
    const tournament = await getTournament(tournament_id);
    if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

    const isDuringTournament = tournament.status !== 'completed';
    const roundIdx = tournament.rounds.findIndex(r => r.round_number === round_number);
    if (roundIdx === -1) return NextResponse.json({ error: 'Round not found' }, { status: 404 });

    // Clear specified round and all later rounds
    const round = tournament.rounds[roundIdx];
    round.status = 'setup';
    for (const match of round.matches) {
      match.status = 'pending';
      match.results = undefined;
      match.total_turns = undefined;
      match.advanced_winners = undefined;
      match.advanced_losers = undefined;
      match.eliminated = undefined;
    }

    // Remove all rounds after this one
    tournament.rounds = tournament.rounds.slice(0, roundIdx + 1);

    // Reset participant brackets to match the round before this one
    if (round_number === 1) {
      // R1 rollback: reset all to pending
      for (const p of tournament.participants) {
        p.bracket = 'pending';
      }
    } else {
      // Later round rollback: revert to previous round's outcomes
      const prevRound = tournament.rounds.find(r => r.round_number === round_number - 1);
      if (prevRound && prevRound.status === 'completed') {
        // Restore brackets based on previous round results
        for (const p of tournament.participants) {
          for (const m of prevRound.matches) {
            if (m.advanced_winners?.includes(p.submission_id)) {
              p.bracket = 'winners';
            } else if (m.advanced_losers?.includes(p.submission_id)) {
              p.bracket = 'losers';
            } else if (m.eliminated?.includes(p.submission_id)) {
              p.bracket = 'eliminated';
            }
          }
        }
      }
    }

    await updateTournament(tournament_id, {
      rounds: tournament.rounds,
      participants: tournament.participants,
    });

    const updated = await getTournament(tournament_id);
    await publishTournamentState(updated);
    return NextResponse.json({ tournament: updated, message: isDuringTournament ? `Rolled back to Round ${round_number - 1}` : `Rolled back to Round ${round_number - 1}` });
  }

  if (action === 'edit_match_participants') {
    const { tournament_id, round_number, match_id, participants } = body;
    if (!tournament_id || !round_number || !match_id || !participants || !Array.isArray(participants)) {
      return NextResponse.json({ error: 'tournament_id, round_number, match_id, participants (array) required' }, { status: 400 });
    }

    const tournament = await getTournament(tournament_id);
    if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

    const round = tournament.rounds.find(r => r.round_number === round_number);
    if (!round) return NextResponse.json({ error: 'Round not found' }, { status: 404 });

    const match = round.matches.find(m => m.match_id === match_id);
    if (!match) return NextResponse.json({ error: 'Match not found' }, { status: 404 });

    // Validate all participants exist
    for (const subId of participants) {
      const sub = await findSubmissionById(subId);
      if (!sub) {
        return NextResponse.json({ error: `Submission ${subId} not found` }, { status: 400 });
      }
    }

    // Validate no duplicates
    if (new Set(participants).size !== participants.length) {
      return NextResponse.json({ error: 'Duplicate participants in match' }, { status: 400 });
    }

    // For R3, validate no eliminated participants from R2
    if (round_number === 3) {
      const r2 = tournament.rounds.find(r => r.round_number === 2);
      if (r2) {
        const r2Eliminated = new Set<string>();
        for (const m of r2.matches) {
          if (m.eliminated) {
            for (const subId of m.eliminated) {
              r2Eliminated.add(subId);
            }
          }
        }
        for (const subId of participants) {
          if (r2Eliminated.has(subId)) {
            return NextResponse.json(
              { error: `Cannot add ${subId} to R3: was eliminated in Round 2` },
              { status: 400 }
            );
          }
        }
      }
    }

    match.participants = participants;
    match.status = 'pending';
    match.results = undefined;
    match.advanced_winners = undefined;
    match.advanced_losers = undefined;
    match.eliminated = undefined;

    await updateTournament(tournament_id, { rounds: tournament.rounds });
    const updated = await getTournament(tournament_id);
    await publishTournamentState(updated);
    return NextResponse.json({ tournament: updated, message: 'Match participants updated' });
  }

  if (action === 'edit_match_advances') {
    const { tournament_id, round_number, match_id, advance_winners, advance_losers } = body;
    if (!tournament_id || round_number === undefined || !match_id) {
      return NextResponse.json({ error: 'tournament_id, round_number, match_id required' }, { status: 400 });
    }

    const tournament = await getTournament(tournament_id);
    if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

    const round = tournament.rounds.find(r => r.round_number === round_number);
    if (!round) return NextResponse.json({ error: 'Round not found' }, { status: 404 });

    // Round 2 finalists cap (manual overrides must respect this)
    const ROUND_2_MAX_FINALISTS = 10;

    // Update round-level counts only when explicitly targeting the round
    if (match_id === 'round') {
      if (typeof advance_winners === 'number') {
        round.advance_winners_count = Math.max(0, advance_winners);
        round.advance_winners_override = Math.max(0, advance_winners);
      }
      if (typeof advance_losers === 'number') {
        round.advance_losers_count = Math.max(0, advance_losers);
        round.advance_losers_override = Math.max(0, advance_losers);
      }

      await updateTournament(tournament_id, { rounds: tournament.rounds });
      const updated = await getTournament(tournament_id);
      await publishTournamentState(updated);
      return NextResponse.json({ tournament: updated, message: 'Round advance counts updated' });
    }

    // Match-specific overrides
    const match = round.matches.find(m => m.match_id === match_id);
    if (!match) return NextResponse.json({ error: 'Match not found' }, { status: 404 });

    const winnersOverride = typeof advance_winners === 'number'
      ? Math.max(0, advance_winners)
      : match.advance_winners_override;
    const losersOverride = typeof advance_losers === 'number'
      ? Math.max(0, advance_losers)
      : match.advance_losers_override;

    if (winnersOverride == null && losersOverride == null) {
      return NextResponse.json({ error: 'advance_winners or advance_losers required' }, { status: 400 });
    }

    const effectiveWinners = winnersOverride ?? round.advance_winners_count;
    const effectiveLosers = losersOverride ?? round.advance_losers_count;
    if (effectiveWinners + effectiveLosers > match.participants.length) {
      return NextResponse.json(
        { error: 'Winners + losers cannot exceed participants in the match' },
        { status: 400 }
      );
    }

    if (round_number === 2) {
      const completedWinners = round.matches
        .filter(m => m.status === 'completed' && m.match_id !== match_id)
        .reduce((sum, m) => sum + (m.advanced_winners?.length ?? 0), 0);
      const remainingSlots = Math.max(0, ROUND_2_MAX_FINALISTS - completedWinners);
      if (effectiveWinners > remainingSlots) {
        return NextResponse.json(
          { error: `Round 2 cap: only ${remainingSlots} winners remaining (max 10 total).` },
          { status: 400 }
        );
      }
    }

    match.advance_winners_override = winnersOverride;
    match.advance_losers_override = losersOverride;

    if (match.results && match.results.length > 0) {
      const winnersCount = Math.max(0, Math.min(effectiveWinners, match.results.length));
      const losersCount = Math.max(0, Math.min(effectiveLosers, match.results.length - winnersCount));

      match.advanced_winners = match.results.slice(0, winnersCount).map(r => r.submission_id);
      match.advanced_losers = match.results.slice(winnersCount, winnersCount + losersCount).map(r => r.submission_id);
      match.eliminated = match.results.slice(winnersCount + losersCount).map(r => r.submission_id);

      // Update participant brackets for this match
      const participantMap = new Map(tournament.participants.map(p => [p.submission_id, p]));
      for (const subId of match.participants) {
        const p = participantMap.get(subId);
        if (!p) continue;
        if (match.advanced_winners?.includes(subId)) p.bracket = 'winners';
        else if (match.advanced_losers?.includes(subId)) p.bracket = 'losers';
        else if (match.eliminated?.includes(subId)) p.bracket = 'eliminated';
      }
    }

    await updateTournament(tournament_id, { rounds: tournament.rounds, participants: tournament.participants });
    const updated = await getTournament(tournament_id);
    await publishTournamentState(updated);
    return NextResponse.json({ tournament: updated, message: 'Advance counts updated' });
  }

  if (action === 'remove_participant_from_tournament') {
    const { tournament_id, submission_id } = body;
    if (!tournament_id || !submission_id) {
      return NextResponse.json({ error: 'tournament_id and submission_id required' }, { status: 400 });
    }

    const tournament = await getTournament(tournament_id);
    if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

    // Remove from participants
    const origLen = tournament.participants.length;
    tournament.participants = tournament.participants.filter(p => p.submission_id !== submission_id);

    if (tournament.participants.length === origLen) {
      return NextResponse.json({ error: 'Participant not found in tournament' }, { status: 404 });
    }

    // Remove from all matches
    for (const round of tournament.rounds) {
      for (const match of round.matches) {
        match.participants = match.participants.filter(id => id !== submission_id);

        // Remove from results
        if (match.results) {
          match.results = match.results.filter(r => r.submission_id !== submission_id);
        }

        // Remove from advanced arrays
        match.advanced_winners = match.advanced_winners?.filter(id => id !== submission_id);
        match.advanced_losers = match.advanced_losers?.filter(id => id !== submission_id);
        match.eliminated = match.eliminated?.filter(id => id !== submission_id);

        // Reset match if it had results
        if (match.results && match.results.length === 0) {
          match.status = 'pending';
          match.results = undefined;
          match.total_turns = undefined;
        }
      }
    }

    await updateTournament(tournament_id, {
      participants: tournament.participants,
      rounds: tournament.rounds,
    });

    const updated = await getTournament(tournament_id);
    await publishTournamentState(updated);
    return NextResponse.json({ tournament: updated, message: `Removed participant ${submission_id}` });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
