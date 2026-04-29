import { NextResponse } from 'next/server';
import { findUserById, findSubmissionById, saveMatchReplay, getMatchReplay, deleteMatchReplays, createLiveMatch, finishLiveMatch, deleteLiveMatches, cleanupOldLiveMatches } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { getTournament, updateMatchResult, saveCarriedLevels } from '@/lib/tournament';
import type { MatchResult, CarriedLevel, TournamentRound } from '@/lib/tournament';
import { TournamentGame, compactFrames, getLevelBonuses, playbackSecondsToMaxTurns } from '@/lib/game-engine';
import { buildRoundGameConfig } from '@/lib/round-rules';
import { getFixedMapsConfig, getLayoutForRound } from '@/lib/fixed-maps';
import { writeMainMapDebugLog } from '@/lib/match-debug';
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

const ROUND_2_MIN_FINALISTS = 10;
const ROUND_2_MAX_FINALISTS = 10;
const ROUND_3_MAX_FINALISTS = 10;

function clampInt(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function getDynamicRound2WinnersCount(
  round: TournamentRound,
  currentMatchId: string,
  currentMatchParticipants: number,
) {
  const totalParticipants = round.matches.reduce((sum, m) => sum + m.participants.length, 0);
  const maxTarget = Math.min(ROUND_2_MAX_FINALISTS, totalParticipants);
  const minTarget = Math.min(ROUND_2_MIN_FINALISTS, maxTarget);

  const completedMatches = round.matches.filter(m => m.status === 'completed');
  const completedWinners = completedMatches.reduce((sum, m) => sum + (m.advanced_winners?.length ?? 0), 0);

  const pendingMatches = round.matches.filter(m => m.status !== 'completed');
  const remainingMatches = pendingMatches.filter(m => m.match_id !== currentMatchId);
  const remainingParticipants = remainingMatches.reduce((sum, m) => sum + m.participants.length, 0);
  const pendingParticipants = pendingMatches.reduce((sum, m) => sum + m.participants.length, 0);

  const maxAllowedNow = Math.max(0, Math.min(currentMatchParticipants, maxTarget - completedWinners));
  if (maxAllowedNow === 0) return 0;

  // Keep enough allocation to still reach the minimum finalists target.
  const minNeededNow = Math.max(0, minTarget - completedWinners - remainingParticipants);

  // Proportional allocation by participant share among remaining matches.
  const budgetLeft = Math.max(0, maxTarget - completedWinners);
  const participantShare = currentMatchParticipants / Math.max(1, pendingParticipants);
  let winnersNow = Math.round(budgetLeft * participantShare);
  winnersNow = clampInt(winnersNow, minNeededNow, maxAllowedNow);

  // Safety: if this pick would make the minimum impossible, increase it.
  const maxAchievableAfterPick = completedWinners + winnersNow + remainingParticipants;
  if (maxAchievableAfterPick < minTarget) {
    winnersNow = Math.min(maxAllowedNow, winnersNow + (minTarget - maxAchievableAfterPick));
  }

  return winnersNow;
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

  if (round_number === 3 && match.participants.length > ROUND_3_MAX_FINALISTS) {
    return NextResponse.json(
      { error: `Final round must have at most ${ROUND_3_MAX_FINALISTS} participants. Re-generate round 3.` },
      { status: 400 },
    );
  }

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

    // DEFENSIVE: Validate all participants are unique and exist
    const participantSet = new Set<string>();
    for (const subId of match.participants) {
      if (participantSet.has(subId)) {
        console.error(
          `[Tournament ${tournamentId}] R${round_number} Match ${match_id}: ` +
          `Duplicate participant ${subId} in match.participants array!`
        );
        return NextResponse.json(
          { error: `Duplicate participant ${subId} in match. Data is corrupted. Re-generate round.` },
          { status: 400 }
        );
      }
      participantSet.add(subId);
    }

    console.log(
      `[Tournament ${tournamentId}] Running R${round_number} Match ${match_id} ` +
      `with ${match.participants.length} participants`
    );

    for (const subId of match.participants) {
      // Check if this is a draft participant (has code_submission_id reference)
      const tournamentParticipant = tournament.participants.find(p => p.submission_id === subId);
      const codeSubmissionId = tournamentParticipant?.code_submission_id || subId;

      const sub = await findSubmissionById(codeSubmissionId);
      if (!sub || !sub.is_active) {
        console.error(
          `[Tournament ${tournamentId}] R${round_number} Match ${match_id}: ` +
          `Submission ${codeSubmissionId} (referenced by ${subId}) not found or inactive. Did you forget to lock submissions?`
        );
        return NextResponse.json(
          {
            error: `Submission ${codeSubmissionId} not found or inactive. ` +
              `Ensure lockSubmissions was called before running matches.`,
          },
          { status: 400 }
        );
      }
      const user = await findUserById(sub.user_id);
      // For draft participants, use their random display name; otherwise use standard display
      const displayName = tournamentParticipant && tournamentParticipant.code_submission_id
        ? tournamentParticipant.bot_name // Use the random NPC name for draft participants
        : ((sub.submission_source === 'auto' ? sub.bot_name : (user?.username ?? sub.bot_name)) || 'unknown');
      const botId = displayName;
      botEntries.push({ code: sub.code, botId });
      participantMap.set(botId, {
        bot_name: sub.bot_name,
        username: displayName,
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
    const maxTurns = round_number === 3
      ? twoMinuteMaxTurns
      : Math.min(configuredMaxTurns, twoMinuteMaxTurns);

    const fixedMaps = await getFixedMapsConfig();
    const spawnLayout = getLayoutForRound(fixedMaps, round_number as 1 | 2 | 3, 'spawn');
    const battleLayout = getLayoutForRound(fixedMaps, round_number as 1 | 2 | 3, 'battle');

    const spawnPhaseConfig = {
      ...buildRoundGameConfig(round_number, { includeLiveEvents: false }),
      fixedLayout: spawnLayout,
      ...(spawnLayout.tunnelPos ? { tunnelPos: spawnLayout.tunnelPos } : {}),
    };
    const mainBattleConfig = {
      ...buildRoundGameConfig(round_number, { includeLiveEvents: true }),
      fixedLayout: battleLayout,
    };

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

    await Promise.all(
      Object.values(botUserMap).map((userId) =>
        publishRealtimeEvent({
          event: 'tournament:live:start',
          tournamentId,
          userId,
          data: {
            match_id,
            tournament_id: tournamentId,
            playback_start: playbackStart,
            bot_user_map: botUserMap,
          },
        })
      )
    );

    // ── Phase 2: Run main battle (with configurable max turns) ──
    const mainBattle = TournamentGame.runMainBattle(
      botEntries,
      spawnResult.spawnStates,
      maxTurns,
      mainBattleConfig,
    );

    // Generate arrival frames. We no longer require the arrival phase to
    // match the full length of per-user spawn replays (clients won't be
    // showing spawn replays), so force a minimal arrival duration to avoid
    // an initial waiting period before the main battle frames begin.
    const arrivalFrames = mainBattle.mainFrames.length > 0
      ? TournamentGame.generateArrivalFrames(mainBattle.mainFrames[0], spawnResult.spawnStates, 1)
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
    const roundWinnersOverride = typeof round.advance_winners_override === 'number'
      ? round.advance_winners_override
      : undefined;
    const roundLosersOverride = typeof round.advance_losers_override === 'number'
      ? round.advance_losers_override
      : undefined;

    const requestedWinnersCount = typeof advance_winners_count === 'number'
      ? advance_winners_count
      : (typeof match.advance_winners_override === 'number'
        ? match.advance_winners_override
        : (roundWinnersOverride ?? round.advance_winners_count));
    const requestedLosersCount = typeof advance_losers_count === 'number'
      ? advance_losers_count
      : (typeof match.advance_losers_override === 'number'
        ? match.advance_losers_override
        : (roundLosersOverride ?? round.advance_losers_count));

    const hasExplicitWinners = typeof advance_winners_count === 'number'
      || typeof match.advance_winners_override === 'number'
      || typeof roundWinnersOverride === 'number';
    const hasExplicitLosers = typeof advance_losers_count === 'number'
      || typeof match.advance_losers_override === 'number'
      || typeof roundLosersOverride === 'number';

    let winnersCount = requestedWinnersCount;
    let losersCount = requestedLosersCount;

    if (round_number === 2) {
      const completedWinners = round.matches
        .filter(m => m.status === 'completed' && m.match_id !== match_id)
        .reduce((sum, m) => sum + (m.advanced_winners?.length ?? 0), 0);
      const remainingSlots = Math.max(0, ROUND_2_MAX_FINALISTS - completedWinners);

      if (!hasExplicitWinners) {
        winnersCount = getDynamicRound2WinnersCount(round, match_id, matchResults.length);
      } else if (winnersCount > remainingSlots) {
        return NextResponse.json(
          { error: `Round 2 cap: only ${remainingSlots} winners remaining (max 10 total).` },
          { status: 400 }
        );
      }

      if (!hasExplicitLosers) {
        losersCount = 0;
      }

      winnersCount = Math.min(winnersCount, remainingSlots);
    }

    if (round_number === 3) {
      winnersCount = 1;
      losersCount = 0;
    }

    winnersCount = Math.max(0, Math.min(winnersCount, matchResults.length));
    losersCount = Math.max(0, Math.min(losersCount, matchResults.length - winnersCount));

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

    await publishRealtimeEvent({
      event: 'tournament:update',
      tournamentId,
      data: {
        match_id,
        round_number,
        status: 'completed',
        total_turns: mainBattle.total_turns,
        advanced_winners: advancedWinners,
        advanced_losers: advancedLosers,
        eliminated,
      },
    });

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

    // Store replay for later viewing (with arrival frames).
    // Replay persistence should not fail the match itself.
    let replayWarning: string | null = null;
    try {
      await saveMatchReplay(
        tournamentId,
        match_id,
        combinedFrames,
        spawnResult.spawnFrames,
        matchResults,
        mainBattle.liveEventDebug,
      );
    } catch (replayErr: any) {
      replayWarning = `Replay storage warning: ${replayErr?.message ?? String(replayErr)}`;
      console.warn(`[tournaments/${tournamentId}/${match_id}] ${replayWarning}`);
    }

    let debugLogPath: string | null = null;
    let debugLogWarning: string | null = null;
    try {
      debugLogPath = await writeMainMapDebugLog({
        tournamentId,
        matchId: match_id,
        roundNumber: round_number,
        arrivalFrameCount: arrivalLen,
        mainFrames: mainBattle.mainFrames,
        liveEventDebug: mainBattle.liveEventDebug,
      });
    } catch (debugErr: any) {
      debugLogWarning = `Debug log warning: ${debugErr?.message ?? String(debugErr)}`;
      console.warn(`[tournaments/${tournamentId}/${match_id}] ${debugLogWarning}`);
    }

    // Mark live match as done — users will stop seeing the modal
    await finishLiveMatch(tournamentId, match_id);

    await Promise.all(
      Object.values(botUserMap).map((userId) =>
        publishRealtimeEvent({
          event: 'tournament:live:finish',
          tournamentId,
          userId,
          data: { match_id, tournament_id: tournamentId },
        })
      )
    );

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
      debug_log_warning: debugLogWarning,
      replay_warning: replayWarning,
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
