import { NextResponse } from 'next/server';
import { findUserById, findSubmissionById, saveMatchReplay, getMatchReplay, deleteMatchReplays, createLiveMatch, finishLiveMatch, deleteLiveMatches, cleanupOldLiveMatches } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { getTournament, updateMatchResult, saveCarriedLevels } from '@/lib/tournament';
import type { MatchResult, CarriedLevel } from '@/lib/tournament';
import { TournamentGame, compactFrames, getLevelBonuses, playbackSecondsToMaxTurns } from '@/lib/game-engine';
import { buildRoundGameConfig } from '@/lib/round-rules';
import { writeMainMapDebugLog } from '@/lib/match-debug';

async function requireAdmin(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return null;
  return user;
}

/** POST /api/admin/tournaments/[id] — run a match or get replay */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const { id: tournamentId } = await params;
  const body = await req.json();

  // ── Replay retrieval ──
  if (body.action === 'get_replay') {
    const replay = await getMatchReplay(tournamentId, body.match_id);
    if (!replay) return NextResponse.json({ error: 'No replay found' }, { status: 404 });
    return NextResponse.json({
      match_id: body.match_id,
      frames: replay.main_frames,
      spawn_frames: replay.spawn_frames,
      results: replay.results,
      live_event_debug: replay.live_event_debug,
    });
  }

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
    // Cleanup old finished live matches to prevent DB bloat
    await cleanupOldLiveMatches();

    // Build bot entries for TournamentGame
    const botEntries: { code: string; botId: string }[] = [];
    const participantMap = new Map<string, { bot_name: string; username: string; submission_id: string; user_id: string }>();
    // Map botId → submissionId for carried levels lookup
    const botIdToSubId: Record<string, string> = {};

    for (const subId of match.participants) {
      const sub = await findSubmissionById(subId);
      if (!sub) {
        return NextResponse.json({ error: `Submission ${subId} not found` }, { status: 400 });
      }
      const user = await findUserById(sub.user_id);
      const botId = `${user?.username ?? 'unknown'}_${sub.bot_name}`;
      botEntries.push({ code: sub.code, botId });
      participantMap.set(botId, {
        bot_name: sub.bot_name,
        username: user?.username ?? 'unknown',
        submission_id: subId,
        user_id: sub.user_id,
      });
      botIdToSubId[botId] = subId;
    }

    // ── Build carried levels map (botId-keyed) for spawn phase ──
    const carriedLevels: Record<string, { xp: number; level: number; armorReduction: number; pushDmgMult: number }> | undefined =
      tournament.carried_levels && Object.keys(tournament.carried_levels).length > 0
        ? Object.fromEntries(
            botEntries
              .filter(e => tournament.carried_levels![botIdToSubId[e.botId]])
              .map(e => [e.botId, tournament.carried_levels![botIdToSubId[e.botId]]])
          )
        : undefined;

    // ── Determine max turns from round config (hard-capped to two minutes) ──
    const roundConfig = tournament.round_configs?.find(rc => rc.round_number === round_number);
    const twoMinuteMaxTurns = playbackSecondsToMaxTurns(120);
    const configuredMaxTurns = roundConfig?.target_playback_seconds
      ? playbackSecondsToMaxTurns(roundConfig.target_playback_seconds)
      : twoMinuteMaxTurns;
    const maxTurns = Math.min(configuredMaxTurns, twoMinuteMaxTurns);

    const spawnPhaseConfig = buildRoundGameConfig(round_number, { includeLiveEvents: false });
    const mainBattleConfig = buildRoundGameConfig(round_number, { includeLiveEvents: true });

    // ── Phase 1: Run spawn phases for all bots (with carried levels) ──
    const spawnResult = TournamentGame.runSpawnPhase(botEntries, carriedLevels, spawnPhaseConfig);

    // Build bot→userId map and per-bot spawn results for live match
    const botUserMap: Record<string, string> = {};
    const spawnResults: Record<string, any[]> = {};
    for (const [botId, info] of participantMap) {
      botUserMap[botId] = info.user_id;
      spawnResults[botId] = [{
        id: botId,
        placement: 1,
        health: 100,
        kills: 0,
        damage_dealt: 0,
        pushes: 0,
        items_collected: 0,
        survived_turns: 0,
        color: [100, 200, 100],
        xp: 0,
        level: 1,
      }];
    }

    // Sync buffer: give polling clients time to receive data before playback begins
    const SYNC_BUFFER_MS = 4000;
    const playbackStart = Date.now() + SYNC_BUFFER_MS;

    // Calculate max spawn frame count so arrival duration matches longest spawn replay
    const maxSpawnFrames = Math.max(
      1,
      ...Object.values(spawnResult.spawnFrames).map(f => f.length),
    );

    // Store live match so user clients can poll and see their spawn phase
    await createLiveMatch(
      tournamentId,
      match_id,
      botUserMap,
      spawnResult.spawnFrames,
      spawnResults,
      playbackStart,
    );

    // ── Phase 2: Run main battle (with configurable max turns) ──
    const mainBattle = TournamentGame.runMainBattle(
      botEntries,
      spawnResult.spawnStates,
      maxTurns,
      mainBattleConfig,
    );

    // Generate arrival frames: match duration to longest spawn replay for sync
    const arrivalFrames = mainBattle.mainFrames.length > 0
      ? TournamentGame.generateArrivalFrames(mainBattle.mainFrames[0], spawnResult.spawnStates, maxSpawnFrames)
      : [];
    // Combine: arrival phase → main battle (offset turn numbers)
    const arrivalLen = arrivalFrames.length;
    const combinedFrames = compactFrames([
      ...arrivalFrames,
      ...mainBattle.mainFrames.map(f => ({ ...f, turn: f.turn + arrivalLen })),
    ]);

    // Map game results to match results with submission IDs
    const matchResults: MatchResult[] = mainBattle.results.map(r => {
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

    // Save match results
    await updateMatchResult(
      tournamentId,
      round_number,
      match_id,
      matchResults,
      mainBattle.total_turns,
      advancedWinners,
      advancedLosers,
      eliminated,
    );

    // ── Save carried levels for next round ──
    // Extract xp/level from game results and derive armor/pushDmg from level
    const newCarriedLevels: Record<string, CarriedLevel> = {};
    for (const r of mainBattle.results) {
      const info = participantMap.get(r.id);
      if (info) {
        const bonuses = getLevelBonuses(r.level);
        newCarriedLevels[info.submission_id] = {
          xp: r.xp,
          level: r.level,
          armorReduction: bonuses.armorReduction,
          pushDmgMult: bonuses.pushDmgMult,
        };
      }
    }
    await saveCarriedLevels(tournamentId, newCarriedLevels);

    // Store replay for later viewing (with arrival frames)
    await saveMatchReplay(
      tournamentId,
      match_id,
      combinedFrames,
      spawnResult.spawnFrames,
      matchResults,
      mainBattle.liveEventDebug,
    );

    const debugLogPath = await writeMainMapDebugLog({
      tournamentId,
      matchId: match_id,
      roundNumber: round_number,
      arrivalFrameCount: arrivalLen,
      mainFrames: mainBattle.mainFrames,
      liveEventDebug: mainBattle.liveEventDebug,
    });

    // Mark live match as done — users will stop seeing the modal
    await finishLiveMatch(tournamentId, match_id);

    return NextResponse.json({
      match_id,
      results: matchResults,
      frames: combinedFrames,
      spawn_frames: spawnResult.spawnFrames,
      total_turns: mainBattle.total_turns,
      playback_start: playbackStart,
      advanced_winners: advancedWinners,
      advanced_losers: advancedLosers,
      eliminated,
      live_event_debug: mainBattle.liveEventDebug,
      debug_log_path: debugLogPath,
    });
  } catch (e: any) {
    return NextResponse.json({ error: `Match failed: ${e.message}` }, { status: 500 });
  }
}

/** GET /api/admin/tournaments/[id] — get tournament details */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const { id: tournamentId } = await params;
  const tournament = await getTournament(tournamentId);
  if (!tournament) return NextResponse.json({ error: 'Tournament not found' }, { status: 404 });

  return NextResponse.json({ tournament });
}

/** DELETE /api/admin/tournaments/[id] — delete tournament and replays */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const { id: tournamentId } = await params;
  const { deleteTournament } = await import('@/lib/tournament');
  await deleteTournament(tournamentId);
  await deleteMatchReplays(tournamentId);
  await deleteLiveMatches(tournamentId);
  return NextResponse.json({ success: true });
}
