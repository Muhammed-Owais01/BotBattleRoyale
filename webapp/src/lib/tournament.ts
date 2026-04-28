import { ObjectId } from 'mongodb';
import { getDb } from './db';

/* ── Types ──────────────────────────────────────────────────── */

export type CompetitionPhase =
  | 'setup'
  | 'round_1_coding' | 'round_1_matches'
  | 'round_2_coding' | 'round_2_matches'
  | 'round_3_coding' | 'round_3_matches'
  | 'completed';

export interface RoundConfig {
  round_number: number;
  coding_time_minutes: number;      // 20, 20, 25
  target_playback_seconds: number;  // e.g. 120 for 2 min
  winners_per_match: number;        // how many advance to winners from each match
  losers_per_match: number;         // how many go to losers bracket from each match
}

export interface CarriedLevel {
  xp: number;
  level: number;
  armorReduction: number;
  pushDmgMult: number;
}

export interface TournamentParticipant {
  submission_id: string;
  bot_name: string;
  username: string;
  user_id: string;
  /** Current bracket: 'winners' | 'losers' | 'eliminated' | 'pending' (initial) */
  bracket: 'winners' | 'losers' | 'eliminated' | 'pending';
  /** Optional: for draft clones, points to the original submission code */
  code_submission_id?: string;
}

export interface MatchResult {
  bot_id: string;
  bot_name: string;
  username: string;
  submission_id: string;
  placement: number;
  kills: number;
  damage_dealt: number;
  survived_turns: number;
  color: [number, number, number];
}

export interface TournamentMatch {
  match_id: string;
  participants: string[];        // submission_ids
  status: 'pending' | 'completed';
  results?: MatchResult[];
  total_turns?: number;
  /** Manual override for winners advancing from this match */
  advance_winners_override?: number;
  /** Manual override for losers advancing from this match */
  advance_losers_override?: number;
  /** IDs that advance to winners bracket */
  advanced_winners?: string[];
  /** IDs that go to losers bracket */
  advanced_losers?: string[];
  /** IDs eliminated */
  eliminated?: string[];
}

export interface TournamentRound {
  round_number: number;
  name: string;                  // e.g. "Round 1 - Initial", "Round 2 - Winners", etc.
  bracket: 'initial' | 'winners' | 'losers' | 'final';
  matches: TournamentMatch[];
  status: 'setup' | 'in_progress' | 'completed';
  /** How many from each match advance to winners bracket */
  advance_winners_count: number;
  /** How many go to losers bracket */
  advance_losers_count: number;
  /** Manual override for winners advancing from each match in this round */
  advance_winners_override?: number;
  /** Manual override for losers advancing from each match in this round */
  advance_losers_override?: number;
}

export interface TournamentDoc {
  _id?: ObjectId;
  id?: string;
  name: string;
  status: 'setup' | 'in_progress' | 'completed';
  created_at: Date;
  updated_at: Date;
  config: {
    players_per_match: number;   // default 10
    total_rounds: number;        // default 3
  };
  participants: TournamentParticipant[];
  rounds: TournamentRound[];
  /** Final standings after tournament completion */
  final_standings?: { submission_id: string; bot_name: string; username: string; rank: number }[];

  /* ── Competition flow fields ─────────────────────────────── */
  competition_phase?: CompetitionPhase;
  coding_deadline?: number | null;    // epoch ms — when coding phase ends
  submissions_locked?: boolean;
  /** Level carry-forward data keyed by submission_id */
  carried_levels?: Record<string, CarriedLevel>;
  /** Per-round configuration */
  round_configs?: RoundConfig[];
  /** Submission IDs that were auto-submitted with default code */
  auto_submitted?: string[];
}

/* ── Helpers ──────────────────────────────────────────────── */
function idStr<T extends { _id?: ObjectId }>(doc: T): T & { id: string } {
  const d = { ...doc, id: doc._id!.toHexString() };
  delete (d as any)._id;
  return d as T & { id: string };
}

function genMatchId() {
  return new ObjectId().toHexString().slice(-8);
}

const ROUND_2_MIN_FINALISTS = 10;
const ROUND_2_MAX_FINALISTS = 10;
const ROUND_3_MAX_FINALISTS = 10;

function clampInt(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function computeFinalistBounds(totalParticipants: number) {
  const max = Math.min(ROUND_2_MAX_FINALISTS, Math.max(0, totalParticipants));
  const min = Math.min(ROUND_2_MIN_FINALISTS, max);
  return { min, max };
}

function compareRoundResult(a: MatchResult, b: MatchResult) {
  if (a.placement !== b.placement) return a.placement - b.placement;
  if (a.kills !== b.kills) return b.kills - a.kills;
  if (a.damage_dealt !== b.damage_dealt) return b.damage_dealt - a.damage_dealt;
  if (a.survived_turns !== b.survived_turns) return b.survived_turns - a.survived_turns;
  return a.submission_id.localeCompare(b.submission_id);
}

function collectRound2QualifiedIds(tournament: TournamentDoc): string[] {
  const round2 = tournament.rounds.find(r => r.round_number === 2);
  if (!round2) return [];

  const qualified: MatchResult[] = [];
  const seen = new Set<string>();

  for (const match of round2.matches) {
    if (!match.results || !match.advanced_winners || match.advanced_winners.length === 0) continue;

    const winners = new Set(match.advanced_winners);
    const rankedResults = [...match.results].sort(compareRoundResult);

    for (const result of rankedResults) {
      if (!winners.has(result.submission_id) || seen.has(result.submission_id)) continue;
      seen.add(result.submission_id);
      qualified.push(result);
    }
  }

  qualified.sort(compareRoundResult);
  return qualified.map(r => r.submission_id);
}

/* ── CRUD Operations ─────────────────────────────────────── */

export async function createTournament(
  name: string,
  playersPerMatch: number,
  totalRounds: number,
): Promise<TournamentDoc & { id: string }> {
  const db = await getDb();
  const now = new Date();
  const doc: Omit<TournamentDoc, '_id' | 'id'> = {
    name,
    status: 'setup',
    created_at: now,
    updated_at: now,
    config: {
      players_per_match: playersPerMatch,
      total_rounds: totalRounds,
    },
    participants: [],
    rounds: [],
  };
  const result = await db.collection('tournaments').insertOne(doc);
  return idStr({ ...doc, _id: result.insertedId } as any);
}

export async function getTournament(id: string) {
  const db = await getDb();
  const doc = await db.collection<TournamentDoc>('tournaments').findOne({ _id: new ObjectId(id) });
  return doc ? idStr(doc) : null;
}

export async function getAllTournaments() {
  const db = await getDb();
  const docs = await db.collection<TournamentDoc>('tournaments')
    .find()
    .sort({ created_at: -1 })
    .toArray();
  return docs.map(idStr);
}

export async function updateTournament(id: string, update: Partial<TournamentDoc>) {
  const db = await getDb();
  await db.collection('tournaments').updateOne(
    { _id: new ObjectId(id) },
    { $set: { ...update, updated_at: new Date() } },
  );
  return getTournament(id);
}

export async function deleteTournament(id: string) {
  const db = await getDb();
  await db.collection('tournaments').deleteOne({ _id: new ObjectId(id) });
}

/* ── Tournament Logic Helpers ────────────────────────────── */

/** Add participants to a tournament from active submissions */
export async function addParticipants(
  tournamentId: string,
  submissionIds: string[],
  botNames: string[],
  usernames: string[],
  userIds?: string[],
) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const existing = new Set(tournament.participants.map(p => p.submission_id));
  const newParticipants: TournamentParticipant[] = [];
  for (let i = 0; i < submissionIds.length; i++) {
    if (!existing.has(submissionIds[i])) {
      newParticipants.push({
        submission_id: submissionIds[i],
        bot_name: botNames[i],
        username: usernames[i],
        user_id: userIds?.[i] ?? '',
        bracket: 'pending',
      });
    }
  }

  return updateTournament(tournamentId, {
    participants: [...tournament.participants, ...newParticipants],
  });
}

/** Remove participant from tournament */
export async function removeParticipant(tournamentId: string, submissionId: string) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  return updateTournament(tournamentId, {
    participants: tournament.participants.filter(p => p.submission_id !== submissionId),
  });
}

/** Auto-generate round with matches, splitting participants into groups */
export function generateRound(
  participants: string[],
  playersPerMatch: number,
  roundNumber: number,
  bracket: 'initial' | 'winners' | 'losers' | 'final',
  advanceWinners: number,
  advanceLosers: number,
  roundName?: string,
): TournamentRound {
  // Fisher-Yates shuffle for uniform randomness
  const shuffled = [...participants];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const matches: TournamentMatch[] = [];

  // Split into groups of playersPerMatch
  for (let i = 0; i < shuffled.length; i += playersPerMatch) {
    const group = shuffled.slice(i, i + playersPerMatch);
    if (group.length < 2) {
      // If leftover single player, add to last match
      if (matches.length > 0) {
        matches[matches.length - 1].participants.push(...group);
      }
      continue;
    }
    matches.push({
      match_id: genMatchId(),
      participants: group,
      status: 'pending',
    });
  }

  return {
    round_number: roundNumber,
    name: roundName || `Round ${roundNumber} - ${bracket.charAt(0).toUpperCase() + bracket.slice(1)}`,
    bracket,
    matches,
    status: 'setup',
    advance_winners_count: advanceWinners,
    advance_losers_count: advanceLosers,
  };
}

/** Update a specific match result in a round */
export async function updateMatchResult(
  tournamentId: string,
  roundNumber: number,
  matchId: string,
  results: MatchResult[],
  totalTurns: number,
  advancedWinners: string[],
  advancedLosers: string[],
  eliminated: string[],
) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const round = tournament.rounds.find(r => r.round_number === roundNumber);
  if (!round) throw new Error('Round not found');

  const match = round.matches.find(m => m.match_id === matchId);
  if (!match) throw new Error('Match not found');

  match.results = results;
  match.total_turns = totalTurns;
  match.status = 'completed';
  match.advanced_winners = advancedWinners;
  match.advanced_losers = advancedLosers;
  match.eliminated = eliminated;

  // Check if all matches in round are completed
  const allDone = round.matches.every(m => m.status === 'completed');
  if (allDone) {
    round.status = 'completed';

    // Update participant brackets with validation
    const participantMap = new Map(tournament.participants.map(p => [p.submission_id, p]));

    for (const m of round.matches) {
      if (!m.advanced_winners) m.advanced_winners = [];
      if (!m.advanced_losers) m.advanced_losers = [];
      if (!m.eliminated) m.eliminated = [];

      // CRITICAL: Validate all advanced IDs are from this match's participants
      const matchParticipantSet = new Set(m.participants);
      const allAdvanced = [...m.advanced_winners, ...m.advanced_losers, ...m.eliminated];

      for (const subId of allAdvanced) {
        if (!matchParticipantSet.has(subId)) {
          console.error(
            `[Tournament ${tournamentId}] R${roundNumber} Match ${m.match_id}: ` +
            `Submission ${subId} is in advanced arrays but NOT a match participant!`
          );
          throw new Error(
            `Submission ${subId} advanced from match ${m.match_id} but was not a participant. ` +
            `Match had: ${m.participants.join(', ')}. Advanced arrays corrupted.`
          );
        }
      }

      // Update brackets
      for (const subId of m.advanced_winners) {
        const p = participantMap.get(subId);
        if (p) {
          p.bracket = 'winners';
        }
      }
      for (const subId of m.advanced_losers) {
        const p = participantMap.get(subId);
        if (p) {
          p.bracket = 'losers';
        }
      }
      for (const subId of m.eliminated) {
        const p = participantMap.get(subId);
        if (p) {
          p.bracket = 'eliminated';
        }
      }
    }
  }

  return updateTournament(tournamentId, {
    rounds: tournament.rounds,
    participants: tournament.participants,
    status: 'in_progress',
  });
}

/* ── Competition Flow Helpers ────────────────────────────── */

const PHASE_ORDER: CompetitionPhase[] = [
  'setup',
  'round_1_coding', 'round_1_matches',
  'round_2_coding', 'round_2_matches',
  'round_3_coding', 'round_3_matches',
  'completed',
];

export function phaseRoundNumber(phase: CompetitionPhase): number {
  if (phase.startsWith('round_1')) return 1;
  if (phase.startsWith('round_2')) return 2;
  if (phase.startsWith('round_3')) return 3;
  return 0;
}

export function nextPhase(current: CompetitionPhase): CompetitionPhase {
  const idx = PHASE_ORDER.indexOf(current);
  return idx >= 0 && idx < PHASE_ORDER.length - 1 ? PHASE_ORDER[idx + 1] : 'completed';
}

/** Start a coding phase for the given round */
export async function startCodingPhase(tournamentId: string, roundNumber: number) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const roundConfig = tournament.round_configs?.find(rc => rc.round_number === roundNumber);
  const codingMinutes = roundConfig?.coding_time_minutes ?? 20;
  const deadline = Date.now() + codingMinutes * 60 * 1000;

  const phase = `round_${roundNumber}_coding` as CompetitionPhase;

  return updateTournament(tournamentId, {
    competition_phase: phase,
    coding_deadline: deadline,
    submissions_locked: false,
    status: 'in_progress',
  });
}

/** Lock submissions — called when timer expires or admin locks early */
export async function lockSubmissions(tournamentId: string) {
  return updateTournament(tournamentId, {
    submissions_locked: true,
  });
}

/** Transition to matches phase for current round */
export async function startMatchesPhase(tournamentId: string, roundNumber: number) {
  const phase = `round_${roundNumber}_matches` as CompetitionPhase;
  return updateTournament(tournamentId, {
    competition_phase: phase,
    coding_deadline: null,
    submissions_locked: true,
  });
}

/** Auto-generate matches for a round based on brackets */
export async function autoGenerateRoundMatches(
  tournamentId: string,
  roundNumber: number,
) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const roundConfig = tournament.round_configs?.find(rc => rc.round_number === roundNumber);
  const winnersPerMatch = roundConfig?.winners_per_match ?? 5;
  const losersPerMatch = roundConfig?.losers_per_match ?? 5;
  const ppm = tournament.config.players_per_match;

  const rounds: TournamentRound[] = tournament.rounds.filter(r => r.round_number !== roundNumber);

  if (roundNumber === 1) {
    // Round 1: all pending participants split into groups
    const pendingIds = tournament.participants
      .filter(p => p.bracket === 'pending')
      .map(p => p.submission_id);
    const round = generateRound(pendingIds, ppm, 1, 'initial', winnersPerMatch, losersPerMatch, 'Round 1');
    rounds.push(round);
  } else if (roundNumber === 2) {
    // Round 2: separate winners and losers bracket matches
    const winnerIds = tournament.participants
      .filter(p => p.bracket === 'winners')
      .map(p => p.submission_id);
    const loserIds = tournament.participants
      .filter(p => p.bracket === 'losers')
      .map(p => p.submission_id);

    // Combine into a single round with all matches
    const winnerMatches = winnerIds.length >= 2
      ? generateRound(winnerIds, ppm, 2, 'winners', winnersPerMatch, 0, 'Round 2 - Winners').matches
      : [];
    const loserMatches = loserIds.length >= 2
      ? generateRound(loserIds, ppm, 2, 'losers', winnersPerMatch, 0, 'Round 2 - Losers').matches
      : [];

    const allRound2Matches = [...winnerMatches, ...loserMatches];
    
    // CRITICAL: Validate no duplicate participants across Round 2 matches
    const allParticipants = new Set<string>();
    for (const match of allRound2Matches) {
      for (const subId of match.participants) {
        if (allParticipants.has(subId)) {
          throw new Error(
            `BUG: Duplicate participant ${subId} found in Round 2 matches. ` +
            `Winners bracket: ${winnerIds.length}, Losers bracket: ${loserIds.length}. ` +
            `This indicates bracket assignment or participant tracking is corrupted.`
          );
        }
        allParticipants.add(subId);
      }
    }
    
    const finalistBounds = computeFinalistBounds(winnerIds.length + loserIds.length);
    const nominalWinnersPerMatch = allRound2Matches.length > 0
      ? clampInt(Math.round(finalistBounds.max / allRound2Matches.length), 1, ppm)
      : winnersPerMatch;

    console.log(
      `[Tournament ${tournamentId}] R2 Generation: Winners=${winnerIds.length}, ` +
      `Losers=${loserIds.length}, Matches=${allRound2Matches.length}, ` +
      `nominalWinnersPerMatch=${nominalWinnersPerMatch}`
    );

    rounds.push({
      round_number: 2,
      name: 'Round 2',
      bracket: 'winners', // primary bracket label
      matches: allRound2Matches,
      status: 'setup',
      advance_winners_count: nominalWinnersPerMatch,
      advance_losers_count: 0, // Round 2 losers bracket doesn't advance to winners
    });
  } else if (roundNumber === 3) {
    // Round 3: finalists from round 2 winners, hard-capped at 15 entrants.
    // CRITICAL: Validate no R2-eliminated participants make it to R3
    const round2 = tournament.rounds.find(r => r.round_number === 2);
    const r2Eliminated = new Set<string>();
    if (round2) {
      for (const match of round2.matches) {
        if (match.eliminated) {
          for (const subId of match.eliminated) {
            r2Eliminated.add(subId);
          }
        }
      }
    }

    let finalIds = collectRound2QualifiedIds(tournament);
    if (finalIds.length === 0) {
      finalIds = tournament.participants
        .filter(p => p.bracket === 'winners' || p.bracket === 'losers')
        .map(p => p.submission_id);
    }

    // Filter out any R2-eliminated participants
    const validFinalIds = finalIds.filter(id => !r2Eliminated.has(id));
    if (validFinalIds.length !== finalIds.length) {
      console.warn(
        `[Tournament ${tournamentId}] R3 Generation: Filtered out ${finalIds.length - validFinalIds.length} ` +
        `R2-eliminated participants. Original: ${finalIds.length}, Valid: ${validFinalIds.length}`
      );
    }

    finalIds = [...new Set(validFinalIds)].slice(0, ROUND_3_MAX_FINALISTS);

    const round = generateRound(finalIds, Math.max(2, finalIds.length), 3, 'final', 1, 0, 'Grand Final');
    round.advance_winners_count = 1;
    round.advance_losers_count = 0;
    rounds.push(round);
  }

  rounds.sort((a, b) => a.round_number - b.round_number);
  return updateTournament(tournamentId, { rounds });
}

/** Move a participant from one match to another within a round */
export async function moveParticipantBetweenMatches(
  tournamentId: string,
  roundNumber: number,
  submissionId: string,
  fromMatchId: string,
  toMatchId: string,
) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const round = tournament.rounds.find(r => r.round_number === roundNumber);
  if (!round) throw new Error('Round not found');

  const fromMatch = round.matches.find(m => m.match_id === fromMatchId);
  const toMatch = round.matches.find(m => m.match_id === toMatchId);
  if (!fromMatch || !toMatch) throw new Error('Match not found');
  if (fromMatch.status === 'completed' || toMatch.status === 'completed') {
    throw new Error('Cannot move participants in completed matches');
  }

  fromMatch.participants = fromMatch.participants.filter(id => id !== submissionId);
  if (!toMatch.participants.includes(submissionId)) {
    toMatch.participants.push(submissionId);
  }

  // Remove empty matches
  round.matches = round.matches.filter(m => m.participants.length > 0);

  return updateTournament(tournamentId, { rounds: tournament.rounds });
}

/** Save carried levels from match results */
export async function saveCarriedLevels(
  tournamentId: string,
  levelData: Record<string, CarriedLevel>,
) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const carried = { ...(tournament.carried_levels ?? {}), ...levelData };
  return updateTournament(tournamentId, { carried_levels: carried });
}

/** Advance to the next phase */
export async function advancePhase(tournamentId: string) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const current = tournament.competition_phase ?? 'setup';
  const next = nextPhase(current);

  const update: Partial<TournamentDoc> = {
    competition_phase: next,
    coding_deadline: null,
    submissions_locked: false,
  };

  if (next === 'completed') {
    update.status = 'completed';
  }

  return updateTournament(tournamentId, update);
}

/** Create an empty match in a round */
export async function createEmptyMatch(tournamentId: string, roundNumber: number) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const round = tournament.rounds.find(r => r.round_number === roundNumber);
  if (!round) throw new Error('Round not found');

  const newMatch: TournamentMatch = {
    match_id: genMatchId(),
    participants: [],
    status: 'pending',
  };
  round.matches.push(newMatch);
  return updateTournament(tournamentId, { rounds: tournament.rounds });
}

/** Delete a match from a round (only pending matches) */
export async function deleteMatch(tournamentId: string, roundNumber: number, matchId: string) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const round = tournament.rounds.find(r => r.round_number === roundNumber);
  if (!round) throw new Error('Round not found');

  const match = round.matches.find(m => m.match_id === matchId);
  if (!match) throw new Error('Match not found');
  if (match.status === 'completed') throw new Error('Cannot delete a completed match');

  round.matches = round.matches.filter(m => m.match_id !== matchId);
  return updateTournament(tournamentId, { rounds: tournament.rounds });
}

/** Add a participant to a specific match */
export async function addToMatch(
  tournamentId: string,
  roundNumber: number,
  matchId: string,
  submissionId: string,
) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const round = tournament.rounds.find(r => r.round_number === roundNumber);
  if (!round) throw new Error('Round not found');

  const match = round.matches.find(m => m.match_id === matchId);
  if (!match) throw new Error('Match not found');
  if (match.status === 'completed') throw new Error('Cannot modify a completed match');
  if (match.participants.includes(submissionId)) throw new Error('Participant already in match');

  // Remove from any other match in this round first
  for (const m of round.matches) {
    if (m.match_id !== matchId) {
      m.participants = m.participants.filter(id => id !== submissionId);
    }
  }

  match.participants.push(submissionId);
  // Clean up empty matches (except the target)
  round.matches = round.matches.filter(m => m.participants.length > 0 || m.match_id === matchId);
  return updateTournament(tournamentId, { rounds: tournament.rounds });
}

/** Remove a participant from a match (without moving to another) */
export async function removeFromMatch(
  tournamentId: string,
  roundNumber: number,
  matchId: string,
  submissionId: string,
) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const round = tournament.rounds.find(r => r.round_number === roundNumber);
  if (!round) throw new Error('Round not found');

  const match = round.matches.find(m => m.match_id === matchId);
  if (!match) throw new Error('Match not found');
  if (match.status === 'completed') throw new Error('Cannot modify a completed match');

  match.participants = match.participants.filter(id => id !== submissionId);
  return updateTournament(tournamentId, { rounds: tournament.rounds });
}

/** Add a drafted participant (clone with random NPC name) to a match */
export async function addDraftToMatch(
  tournamentId: string,
  roundNumber: number,
  matchId: string,
  submissionId: string,
  randomName: string,
) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const round = tournament.rounds.find(r => r.round_number === roundNumber);
  if (!round) throw new Error('Round not found');

  const match = round.matches.find(m => m.match_id === matchId);
  if (!match) throw new Error('Match not found');
  if (match.status === 'completed') throw new Error('Cannot modify a completed match');

  // Find the original participant to get their user info
  const originalParticipant = tournament.participants.find(p => p.submission_id === submissionId);
  if (!originalParticipant) throw new Error('Participant not found');

  // Create a new participant entry with the random name
  const draftParticipantId = `draft_${randomName}_${Date.now()}`;
  const draftParticipant: any = {
    submission_id: draftParticipantId,
    bot_name: randomName,
    username: randomName,
    user_id: originalParticipant.user_id,
    bracket: originalParticipant.bracket,
    code_submission_id: submissionId, // Reference to the original code
  };

  // Add the new participant to the tournament
  tournament.participants.push(draftParticipant);

  // Add to the match
  if (!match.participants.includes(draftParticipantId)) {
    match.participants.push(draftParticipantId);
  }

  return updateTournament(tournamentId, {
    participants: tournament.participants,
    rounds: tournament.rounds,
  });
}

/** Reset a completed match back to pending (to re-run it) */
export async function resetMatch(tournamentId: string, roundNumber: number, matchId: string) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  const round = tournament.rounds.find(r => r.round_number === roundNumber);
  if (!round) throw new Error('Round not found');

  const match = round.matches.find(m => m.match_id === matchId);
  if (!match) throw new Error('Match not found');

  match.status = 'pending';
  match.results = undefined;
  match.total_turns = undefined;
  match.advanced_winners = undefined;
  match.advanced_losers = undefined;
  match.eliminated = undefined;

  // Recalculate round status
  round.status = round.matches.every(m => m.status === 'completed') ? 'completed' : 'in_progress';

  return updateTournament(tournamentId, { rounds: tournament.rounds });
}

/** Remove participant from tournament AND clean up match references */
export async function removeParticipantFull(tournamentId: string, submissionId: string) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) throw new Error('Tournament not found');

  // Remove from participants list
  const participants = tournament.participants.filter(p => p.submission_id !== submissionId);

  // Remove from any match in any round
  for (const round of tournament.rounds) {
    for (const match of round.matches) {
      if (match.status === 'pending') {
        match.participants = match.participants.filter(id => id !== submissionId);
      }
    }
  }

  return updateTournament(tournamentId, { participants, rounds: tournament.rounds });
}

/** Find the active competition (one that is not setup or completed) */
export async function getActiveCompetition() {
  const db = await getDb();
  const doc = await db.collection<TournamentDoc>('tournaments').findOne({
    competition_phase: { $exists: true, $nin: ['setup', 'completed'] as any[] },
  });
  return doc ? idStr(doc) : null;
}
