import { ObjectId } from 'mongodb';
import { getDb } from './db';

/* ── Types ──────────────────────────────────────────────────── */

export interface TournamentParticipant {
  submission_id: string;
  bot_name: string;
  username: string;
  /** Current bracket: 'winners' | 'losers' | 'eliminated' | 'pending' (initial) */
  bracket: 'winners' | 'losers' | 'eliminated' | 'pending';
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
  // Shuffle participants for random grouping
  const shuffled = [...participants].sort(() => Math.random() - 0.5);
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

    // Update participant brackets
    for (const p of tournament.participants) {
      for (const m of round.matches) {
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

  return updateTournament(tournamentId, {
    rounds: tournament.rounds,
    participants: tournament.participants,
    status: 'in_progress',
  });
}
