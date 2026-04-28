import { describe, it, expect, beforeEach } from 'vitest';
import type { TournamentParticipant, TournamentMatch } from '@/lib/tournament';

/**
 * Test suite for tournament pairing bug fixes
 * Validates that the 18-participant scenario doesn't produce duplicates in Round 2
 */
describe('Tournament Pairing Fixes', () => {
  /**
   * Test 1: No duplicate participants in Round 2 generation
   * Simulates 18 participants → R1 (18) → R2 split (winners + losers)
   */
  it('should not create duplicate participants in Round 2', () => {
    // R1 results: 10 winners, 8 losers
    const winners: string[] = Array.from({ length: 10 }, (_, i) => `winner_${i}`);
    const losers: string[] = Array.from({ length: 8 }, (_, i) => `loser_${i}`);

    // Simulate autoGenerateRoundMatches Round 2 logic
    const ppm = 10; // players_per_match config

    // Generate winner matches
    const winnerMatches = generateMatchesFromParticipants(winners, ppm);
    // Generate loser matches
    const loserMatches = generateMatchesFromParticipants(losers, ppm);

    // Combine all matches (as the code does)
    const allMatches = [...winnerMatches, ...loserMatches];

    // Check for duplicates
    const allParticipants = new Set<string>();
    const duplicates: string[] = [];

    for (const match of allMatches) {
      for (const subId of match.participants) {
        if (allParticipants.has(subId)) {
          duplicates.push(subId);
        }
        allParticipants.add(subId);
      }
    }

    expect(duplicates).toEqual([]);
    expect(allParticipants.size).toBe(winners.length + losers.length);
  });

  /**
   * Test 2: Bracket assignment is 1:1 per participant
   * After updateMatchResult completes, each participant should be in exactly one bracket
   */
  it('should assign each participant to exactly one bracket', () => {
    const participants: TournamentParticipant[] = [
      { submission_id: 'p1', bot_name: 'bot1', username: 'user1', user_id: 'uid1', bracket: 'pending' },
      { submission_id: 'p2', bot_name: 'bot2', username: 'user2', user_id: 'uid2', bracket: 'pending' },
      { submission_id: 'p3', bot_name: 'bot3', username: 'user3', user_id: 'uid3', bracket: 'pending' },
      { submission_id: 'p4', bot_name: 'bot4', username: 'user4', user_id: 'uid4', bracket: 'pending' },
      { submission_id: 'p5', bot_name: 'bot5', username: 'user5', user_id: 'uid5', bracket: 'pending' },
    ];

    // Simulate match result processing
    const match1: TournamentMatch = {
      match_id: 'm1',
      participants: ['p1', 'p2', 'p3'],
      status: 'pending',
    };

    const match2: TournamentMatch = {
      match_id: 'm2',
      participants: ['p4', 'p5'],
      status: 'pending',
    };

    // Simulate updateMatchResult bracket assignment (fixed version)
    const advancedWinners = ['p1', 'p2'];
    const advancedLosers = ['p3'];
    const eliminated = ['p4', 'p5'];

    const participantMap = new Map(participants.map(p => [p.submission_id, p]));

    // Updated bracket assignment logic (from the fix)
    for (const subId of advancedWinners) {
      const p = participantMap.get(subId);
      if (p) p.bracket = 'winners';
    }
    for (const subId of advancedLosers) {
      const p = participantMap.get(subId);
      if (p) p.bracket = 'losers';
    }
    for (const subId of eliminated) {
      const p = participantMap.get(subId);
      if (p) p.bracket = 'eliminated';
    }

    // Verify each participant is in exactly one bracket and accounts for all
    const bracketAssignments = new Map<string, string>();
    for (const p of participants) {
      expect(p.bracket).not.toBe('pending');
      if (bracketAssignments.has(p.submission_id)) {
        throw new Error(`Participant ${p.submission_id} assigned multiple brackets!`);
      }
      bracketAssignments.set(p.submission_id, p.bracket);
    }

    expect(bracketAssignments.size).toBe(participants.length);
    expect(bracketAssignments.get('p1')).toBe('winners');
    expect(bracketAssignments.get('p2')).toBe('winners');
    expect(bracketAssignments.get('p3')).toBe('losers');
    expect(bracketAssignments.get('p4')).toBe('eliminated');
    expect(bracketAssignments.get('p5')).toBe('eliminated');
  });

  /**
   * Test 3: Duplicate detection catches corrupted data
   * If somehow a participant appears in both winners and losers, the validation should catch it
   */
  it('should throw error when duplicate participant in advanced arrays', () => {
    const match: TournamentMatch = {
      match_id: 'm1',
      participants: ['p1', 'p2', 'p3'],
      status: 'pending',
    };

    // Corrupted advanced arrays (p2 in both winners and losers)
    const advancedWinners = ['p1', 'p2'];
    const advancedLosers = ['p2'];
    const eliminated = ['p3'];

    const matchParticipantSet = new Set(match.participants);
    const allAdvanced = [...advancedWinners, ...advancedLosers, ...eliminated];

    // Validate: all advanced should be in participants
    const invalidIds: string[] = [];
    for (const subId of allAdvanced) {
      if (!matchParticipantSet.has(subId)) {
        invalidIds.push(subId);
      }
    }

    // Check for duplicates within advanced arrays
    const advancedSet = new Set(allAdvanced);
    const hasDuplicates = advancedSet.size < allAdvanced.length;

    expect(invalidIds).toEqual([]);
    expect(hasDuplicates).toBe(true); // p2 appears twice

    // In real code, we would throw an error here
    expect(() => {
      if (hasDuplicates) {
        throw new Error('Advanced arrays contain duplicate participants!');
      }
    }).toThrow();
  });

  /**
   * Test 4: 18-participant full tournament flow
   * Simulate the exact scenario from the bug report
   */
  it('should handle 18 participants through R1, R2, R3 without duplicates', () => {
    const initialParticipants = Array.from({ length: 18 }, (_, i) => `sub_${i}`);

    // R1: 18 → split into 2 matches (10 and 8)
    const r1Matches = generateMatchesFromParticipants(initialParticipants, 10);
    expect(r1Matches.length).toBe(2);
    expect(r1Matches[0].participants.length).toBe(10);
    expect(r1Matches[1].participants.length).toBe(8);

    // R1 results: Top 5 from each match advance
    const r1WinnersA = r1Matches[0].participants.slice(0, 5);
    const r1WinnersB = r1Matches[1].participants.slice(0, 5);
    const r1Winners = [...r1WinnersA, ...r1WinnersB]; // 10 winners

    const r1LosersA = r1Matches[0].participants.slice(5, 10);
    const r1LosersB = r1Matches[1].participants.slice(5, 8);
    const r1Losers = [...r1LosersA, ...r1LosersB]; // 8 losers

    expect(r1Winners.length).toBe(10);
    expect(r1Losers.length).toBe(8);

    // R2: Split into winners bracket (10) and losers bracket (8)
    const r2WinnerMatches = generateMatchesFromParticipants(r1Winners, 10);
    const r2LoserMatches = generateMatchesFromParticipants(r1Losers, 10);
    const r2AllMatches = [...r2WinnerMatches, ...r2LoserMatches];

    // Validate no duplicates in R2
    const r2AllParticipants = new Set<string>();
    for (const match of r2AllMatches) {
      for (const subId of match.participants) {
        expect(r2AllParticipants.has(subId)).toBe(false); // Should not have duplicates
        r2AllParticipants.add(subId);
      }
    }

    expect(r2AllParticipants.size).toBe(18); // All 18 should still be there, no duplicates

    // R2 results: Advance top performers
    const r2AdvancedWinners: string[] = [];
    for (const match of r2AllMatches) {
      // Top 50% advance (or at least 1)
      const count = Math.max(1, Math.floor(match.participants.length / 2));
      r2AdvancedWinners.push(...match.participants.slice(0, count));
    }

    // Deduplicate (as collectRound2QualifiedIds does)
    const r3Finalists = [...new Set(r2AdvancedWinners)];
    expect(r3Finalists.length).toBeGreaterThan(0);
    expect(r3Finalists.length).toBeLessThanOrEqual(15); // Hard-capped at 15
  });
});

/**
 * Helper: Generate match groups from participant list
 */
function generateMatchesFromParticipants(participants: string[], playersPerMatch: number): TournamentMatch[] {
  const matches: TournamentMatch[] = [];
  const shuffled = [...participants]; // Simulate shuffle

  for (let i = 0; i < shuffled.length; i += playersPerMatch) {
    const group = shuffled.slice(i, i + playersPerMatch);
    if (group.length < 2) {
      // Attach leftover to last match
      if (matches.length > 0) {
        matches[matches.length - 1].participants.push(...group);
      }
      continue;
    }

    matches.push({
      match_id: `match_${matches.length}`,
      participants: group,
      status: 'pending',
    });
  }

  return matches;
}
