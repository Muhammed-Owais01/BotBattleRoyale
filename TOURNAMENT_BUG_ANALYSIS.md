# Tournament Bug Analysis: 18-Participant Test Event

## Summary
Your tournament had **critical participant tracking bugs** that caused:
1. **Duplicate participants in Round 2** (same person appearing in both matches)
2. **Mismatched submission_ids** between original participants and match results
3. **Incorrect Round 3 finalists** pulling from corrupted data

---

## The Smoking Gun: Duplicate Participants in Round 2

### Round 2 Data Extract
**Match 1** (winners bracket, 10 participants):
```
69f056164ca50217a2deb2f2, 69f05628fdeba1bf0ac84a81, 
69f056164ca50217a2deb2f3, 69f05606f8a204a3cc649bbd, 
69f0565a4ca50217a2deb2f7, 69f0455ed404fa160f4c08f9, 
69f0563e4ca50217a2deb2f4, 69f05604f8a204a3cc649bbc, 
69f05622fdeba1bf0ac84a80, 69f04551d404fa160f4c08f7
```

**Match 2** (losers bracket, 8 participants):
```
69f0560dfdeba1bf0ac84a7d, 69f05601f8a204a3cc649bba, 
69f05606f8a204a3cc649bbd,  ← **DUPLICATE! In Match 1 too**
69f05604f8a204a3cc649bbc,  ← **DUPLICATE! In Match 1 too**
69f05622fdeba1bf0ac84a80,  ← **DUPLICATE! In Match 1 too**
69f05601f8a204a3cc649bb9, 
69f0563e4ca50217a2deb2f4,  ← **DUPLICATE! In Match 1 too**
69f056164ca50217a2deb2f3   ← **DUPLICATE! In Match 1 too**
```

### Impact
**5 submission_ids appear in BOTH Round 2 matches:**
- `69f05606f8a204a3cc649bbd` → (ali03)
- `69f05604f8a204a3cc649bbc` → (owais04)
- `69f05622fdeba1bf0ac84a80` → (alisha03)
- `69f0563e4ca50217a2deb2f4` → (fasih02)
- `69f056164ca50217a2deb2f3` → (ali05)

**These 5 people competed TWICE in Round 2.**

---

## The Root Cause: Mismatched Submission IDs

### The Mismatch Pattern

#### Round 1: Original Participant IDs vs. Result IDs

**Round 1 Match 1 Participants (sent to match runner):**
```json
[
  "69f04557d404fa160f4c08f8",  // ali01
  "69f0455ed404fa160f4c08f9",  // layyana01
  "69f056124ca50217a2deb2f1",  // owais02
  ...
]
```

**Round 1 Match 1 Results (returned from match runner):**
```json
[
  {
    "bot_name": "fahad02",
    "submission_id": "69f0513ed664bc1c6b4c016a",  // ← DIFFERENT!
    "placement": 1
  },
  {
    "bot_name": "owais03",
    "submission_id": "69f0519fd664bc1c6b4c0177",  // ← DIFFERENT!
    "placement": 2
  },
  ...
]
```

**The original tournament.participants array shows:**
```json
[
  { "submission_id": "69f04557d404fa160f4c08f8", "bot_name": "ali01", ... },
  { "submission_id": "69f0455ed404fa160f4c08f9", "bot_name": "layyana01", ... },
  ...
]
```

But the 18-character submission IDs in R1 results (`69f0513ed664bc1c6b4c016a`, etc.) **don't match any of the 24-character IDs in the original participants array.**

### What Happened

When `updateMatchResult` ran after Round 1 ([webapp/src/lib/tournament.ts#L303](webapp/src/lib/tournament.ts#L303)), it:

1. Stored the R1 results with **result.submission_id values** (the 18-char auto-created IDs)
2. Set `advanced_winners` and `advanced_losers` arrays using **result.submission_id** (not original IDs)
3. Later, `autoGenerateRoundMatches` for Round 2 pulled from `tournament.participants`, but the bracket state had been set based on auto-created IDs

This caused a **split identity**: the tournament.participants still held original IDs, but advanced arrays held auto-created IDs, creating a mismatch.

### When Round 2 Generation Ran

The code did:
```typescript
const winnerIds = tournament.participants
  .filter(p => p.bracket === 'winners')
  .map(p => p.submission_id);
```

But `p.bracket` was set by matching against auto-created submission_ids, not the original ones. If the bracket assignment didn't align properly, the wrong IDs ended up in the winner/loser pools, leading to duplicates.

---

## Why You Saw 5 People in Round 3

Round 3 has 9 participants, not 5. But the anomaly is **which 9 were selected**.

The `collectRound2QualifiedIds` function ([webapp/src/lib/tournament.ts#L139]) extracts finalists from Round 2 advanced_winners arrays. With the duplicates in Round 2:
- Some people advanced from both matches
- collectRound2QualifiedIds deduped them (via `new Set`) but pulled from corrupted advanced_winners arrays
- The finalists set became incorrect, pulling a mix of R2 winners that included duplicated participants

The 8-hex prefix you saw (`69f053da`, `69f053e9`, `69f0540f`, `69f0150`) are the **first 8 characters of submission_ids** that you matched by eye — not dummy bots created by the system, but valid submission_ids appearing in the wrong places due to the bracket/participant tracking bug.

---

## Root Cause: Where Auto-Submissions Broke Tracking

Looking at the code, when a match runs ([webapp/src/app/api/admin/tournaments/[id]/route.ts#L100+]), the `buildMatchResults` step maps game results back to participants:

```typescript
const botEntries: { code: string; botId: string }[] = [];
const participantMap = new Map<string, { bot_name: string; username: string; submission_id: string; ... }>();

for (const subId of match.participants) {
  const sub = await findSubmissionById(subId);
  if (!sub) {
    return NextResponse.json({ error: `Submission ${subId} not found` }, { status: 400 });
  }
  // ... map botId → participant info
}
```

If a submission wasn't found (inactive or missing), the handler returns an error. But **somewhere**, auto-submissions were created, and those new submission_ids were embedded in the results without updating tournament.participants.

The issue is likely in the "lockSubmissions" flow ([webapp/src/app/api/admin/tournaments/route.ts#L250]), which auto-creates default submissions:

```typescript
for (const p of tournament.participants) {
  if (p.bracket === 'eliminated') continue;
  const sub = await findSubmissionById(p.submission_id);
  if (!sub || !sub.is_active) {
    const user = await findUserById(p.user_id);
    if (user) {
      const newSub = await createSubmission(user.id, `${p.bot_name}_default`, BOT_TEMPLATE);
      p.submission_id = newSub.id;  // ← Updates in memory
      p.bot_name = `${p.bot_name}_default`;
    }
  }
}

await updateTournament(tournament_id, {
  participants: tournament.participants,  // ← Saved with new IDs
  auto_submitted: [...],
});
```

The auto-submit code DOES update `p.submission_id` in the participants array. However, **the match execution code might not be using the latest tournament state**, or the mapping between original participant IDs and auto-created ones got lost.

---

## The Bug in `updateMatchResult`

After a match completes, `updateMatchResult` updates participant brackets:

```typescript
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
```

**This loops ALL participants and ALL matches.** If `advanced_winners` or `advanced_losers` arrays contain DUPLICATE submission_ids (or IDs not in the original participants), this code:
1. Sets bracket correctly for matches it finds
2. But doesn't detect if the same p.submission_id appears in multiple match results
3. And doesn't validate that advanced arrays only contain IDs from that match's participants

---

## Evidence Summary

| Issue | Evidence | File/Line |
|-------|----------|-----------|
| Duplicates in R2 | 5 submission_ids in both matches | tournament.json Round 2 |
| ID mismatch | R1 results use 18-char IDs; participants use 24-char IDs | tournament.json Rounds[0] |
| Bracket overwrite risk | updateMatchResult loops all participants × all matches | [webapp/src/lib/tournament.ts#L323-L335](webapp/src/lib/tournament.ts#L323-L335) |
| No validation | autoGenerateRoundMatches doesn't check for duplicates | [webapp/src/lib/tournament.ts#L414+](webapp/src/lib/tournament.ts#L414+) |
| Auto-submit ID loss | Auto-created submission_ids not re-fetched before match | [webapp/src/app/api/admin/tournaments/route.ts#L250](webapp/src/app/api/admin/tournaments/route.ts#L250) |

---

## How to Fix (Priority Order)

### 1. **CRITICAL: Validate participant uniqueness in Round Generation**
In `autoGenerateRoundMatches`, after generating all matches, check for duplicates:
```typescript
const allParticipants = new Set<string>();
for (const match of allRound2Matches) {
  for (const subId of match.participants) {
    if (allParticipants.has(subId)) {
      throw new Error(`Duplicate participant ${subId} in Round 2 matches!`);
    }
    allParticipants.add(subId);
  }
}
```

### 2. **HIGH: Ensure tournament.participants is fresh before match running**
In the match POST handler, re-fetch the tournament immediately before building botEntries:
```typescript
const tournament = await getTournament(tournamentId);  // Get latest state
const round = tournament.rounds.find(r => r.round_number === round_number);
const match = round.matches.find(m => m.match_id === match_id);

// Verify all participants exist
for (const subId of match.participants) {
  const sub = await findSubmissionById(subId);
  if (!sub || !sub.is_active) {
    // Log clearly that auto-submission is needed
    console.warn(`[Tournament ${tournamentId}] Submission ${subId} missing; this should not happen if lockSubmissions ran.`);
    return NextResponse.json({ error: `Submission ${subId} not found. Lock submissions first.` }, { status: 400 });
  }
}
```

### 3. **HIGH: Harden updateMatchResult bracket assignment**
Replace the nested loop with explicit validation:
```typescript
const participantMap = new Map(tournament.participants.map(p => [p.submission_id, p]));

for (const match of round.matches) {
  if (!match.advanced_winners) match.advanced_winners = [];
  if (!match.advanced_losers) match.advanced_losers = [];
  if (!match.eliminated) match.eliminated = [];

  // Validate all arrays contain only IDs from this match
  const matchIds = new Set(match.participants);
  const allAdvanced = [...match.advanced_winners, ...match.advanced_losers, ...match.eliminated];
  
  for (const subId of allAdvanced) {
    if (!matchIds.has(subId)) {
      throw new Error(`Submission ${subId} advanced from match but was not a participant!`);
    }
  }

  // Update brackets
  for (const subId of match.advanced_winners) {
    const p = participantMap.get(subId);
    if (p) p.bracket = 'winners';
  }
  for (const subId of match.advanced_losers) {
    const p = participantMap.get(subId);
    if (p) p.bracket = 'losers';
  }
  for (const subId of match.eliminated) {
    const p = participantMap.get(subId);
    if (p) p.bracket = 'eliminated';
  }
}
```

### 4. **MEDIUM: Add round-level audit logging**
Log match generation and result updates:
```typescript
console.log(`[R${roundNumber} Gen] Winners: ${winnerIds.length}, Losers: ${loserIds.length}, Matches: ${allRound2Matches.length}`);
allRound2Matches.forEach((m, i) => {
  console.log(`  Match ${i}: ${m.participants.length} participants`);
});
```

---

## Test Case: Reproduce with 18 Participants

To verify the fix works:
1. Create 18 participants (like your test)
2. Run Round 1 → verify no duplicates in Round 2 generation
3. Run Round 2 → verify all finalists are unique in Round 3
4. Check participant.bracket assignments are 1:1 (each person in exactly one bracket post-round)

