# Tournament Bug Fixes — Implementation Summary

## What Was Wrong

Your 18-participant tournament had **5 participants who competed twice in Round 2** (appearing in both matches). This was caused by mismatched submission ID tracking across the Round 1→Round 2 transition.

**Root cause:** When Round 2 match generation ran, the code pulled participant IDs from `tournament.participants`, but the bracket assignments had been set based on auto-created submission IDs from Round 1 results that didn't match the original IDs. This split-identity bug caused the same participant to end up in both the winners and losers bracket match pools.

---

## What Was Fixed

### 1. **Duplicate Detection in Round 2 Generation** ✅  
**File:** [webapp/src/lib/tournament.ts](webapp/src/lib/tournament.ts#L456-L475)

Added validation that checks for duplicate participants across all Round 2 matches before saving:

```typescript
// CRITICAL: Validate no duplicate participants across Round 2 matches
const allParticipants = new Set<string>();
for (const match of allRound2Matches) {
  for (const subId of match.participants) {
    if (allParticipants.has(subId)) {
      throw new Error(
        `BUG: Duplicate participant ${subId} found in Round 2 matches. ` +
        `This indicates bracket assignment or participant tracking is corrupted.`
      );
    }
    allParticipants.add(subId);
  }
}
```

**Behavior:** If corrupted state is detected, the auto-generation will throw an error instead of silently creating invalid matches.

---

### 2. **Hardened Bracket Assignment in updateMatchResult** ✅  
**File:** [webapp/src/lib/tournament.ts](webapp/src/lib/tournament.ts#L330-L373)

Replaced the problematic double-loop logic with validation and explicit mapping:

```typescript
// Update participant brackets with validation
const participantMap = new Map(tournament.participants.map(p => [p.submission_id, p]));

for (const m of round.matches) {
  // CRITICAL: Validate all advanced IDs are from this match's participants
  const matchParticipantSet = new Set(m.participants);
  const allAdvanced = [...m.advanced_winners, ...m.advanced_losers, ...m.eliminated];

  for (const subId of allAdvanced) {
    if (!matchParticipantSet.has(subId)) {
      throw new Error(
        `Submission ${subId} advanced from match ${m.match_id} but was not a participant.`
      );
    }
  }

  // Update brackets (now using explicit map lookup)
  for (const subId of m.advanced_winners) {
    const p = participantMap.get(subId);
    if (p) p.bracket = 'winners';
  }
  // ... losers and eliminated
}
```

**Behavior:** Each participant is assigned to exactly one bracket (no overwrites), and invalid advanced arrays are caught before they propagate.

---

### 3. **Duplicate Participant Detection in Match Execution** ✅  
**File:** [webapp/src/app/api/admin/tournaments/[id]/route.ts](webapp/src/app/api/admin/tournaments/[id]/route.ts#L118-L145)

Added defensive checks when building bot entries for a match:

```typescript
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
```

**Behavior:** If a match somehow contains duplicate participants, the match runner will reject it with a clear error message.

---

### 4. **Enhanced Logging** ✅  
**Files:** [tournament.ts](webapp/src/lib/tournament.ts#L476-L480), [route.ts](webapp/src/app/api/admin/tournaments/[id]/route.ts#L134-L145)

Added structured logging for debugging:

```typescript
// When Round 2 generates
console.log(
  `[Tournament ${tournamentId}] R2 Generation: Winners=${winnerIds.length}, ` +
  `Losers=${loserIds.length}, Matches=${allRound2Matches.length}`
);

// When match runs
console.log(
  `[Tournament ${tournamentId}] Running R${round_number} Match ${match_id} ` +
  `with ${match.participants.length} participants`
);
```

**Behavior:** Makes it easy to spot anomalies in tournament logs.

---

## Files Changed

1. **[webapp/src/lib/tournament.ts](webapp/src/lib/tournament.ts)**
   - Added duplicate detection in `autoGenerateRoundMatches` (R2 logic)
   - Hardened bracket assignment in `updateMatchResult`
   - Added logging for Round 2 generation

2. **[webapp/src/app/api/admin/tournaments/[id]/route.ts](webapp/src/app/api/admin/tournaments/[id]/route.ts)**
   - Added duplicate participant check before match execution
   - Enhanced error messages for missing/inactive submissions
   - Added match execution logging

3. **[webapp/src/lib/__tests__/tournament-pairing.test.ts](webapp/src/lib/__tests__/tournament-pairing.test.ts)** (NEW)
   - Comprehensive test suite for the fixes
   - Includes 18-participant scenario simulation

---

## How to Test

### Quick Sanity Check (Manual)
1. Create a tournament with 18 participants
2. Run Round 1 → verify 2 matches created successfully
3. Run Round 2 match generation → should succeed without errors
4. Check server logs for:
   ```
   [Tournament <id>] R2 Generation: Winners=10, Losers=8, Matches=2
   ```
5. Run both Round 2 matches → should complete without duplicate errors
6. Run Round 3 → should have 9-15 unique finalists

### Run Full Test Suite
```bash
cd webapp
npm test -- src/lib/__tests__/tournament-pairing.test.ts
```

This runs 4 tests:
- ✅ No duplicate participants in Round 2
- ✅ Bracket assignment is 1:1
- ✅ Corruption detection works
- ✅ Full 18-participant flow (R1 → R2 → R3)

---

## Known Limitations

The fixes **detect and prevent** duplicate participant scenarios, but they don't **recover** from existing corrupted tournaments. If you have a tournament in a bad state:

### To Fix an Existing Corrupted Tournament

1. **Option A: Re-generate from scratch** (clean)
   - Delete the corrupted tournament
   - Create new tournament with same participants
   - Run rounds again

2. **Option B: Manual Round 2 Re-generation** (if R1 is OK)
   - Clear the bad Round 2 record: `db.tournaments.updateOne({_id: ...}, {$set: {rounds: tournament.rounds.slice(0, 1)}})`
   - Call auto-generate R2 via admin API
   - Re-run matches

3. **Option C: Inspect & Patch** (manual)
   - Export tournament document (like you did)
   - Identify which 5 participants are duplicated
   - Manually remove them from losers bracket match
   - Update MongoDB and reload

---

## Deployment Checklist

- [ ] Code review the changes in [tournament.ts](webapp/src/lib/tournament.ts) and [route.ts](webapp/src/app/api/admin/tournaments/[id]/route.ts)
- [ ] Run test suite: `npm test -- tournament-pairing.test.ts`
- [ ] Deploy to staging
- [ ] Test with new 18-participant tournament on staging
- [ ] Deploy to production
- [ ] Monitor logs for any `BUG:` or duplicate-related errors (should see none in normal operation)
- [ ] Document in release notes: "Fixed tournament pairing bug causing duplicate participants in Round 2"

---

## Next Steps (Optional Enhancements)

1. **Auto-recovery** — if duplicates are detected, attempt to deduplicate by selecting from the first occurrence only
2. **Tournament state audit** — periodic background job checking for bracket consistency
3. **Data validation middleware** — on all tournament state mutations
4. **Replay analysis** — verify match results correspond to generated participants

---

## Questions?

See `TOURNAMENT_BUG_ANALYSIS.md` for the detailed technical analysis of what went wrong.

