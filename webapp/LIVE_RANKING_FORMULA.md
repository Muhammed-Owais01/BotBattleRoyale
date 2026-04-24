# Live Match Ranking Formula

This document defines the live, in-match ranking formula used by the renderer.

## Goal

Make live rankings fair by balancing:
- survival state (alive vs eliminated),
- combat impact (kills),
- progression (xp and level),
- current fight readiness (effective health = health + shield).

Health is intentionally not the dominant factor so passive play does not always top the board.

## Formula

For each bot in the current frame:

```
LiveScore = AliveBonus + (xpNorm * 300) + (killsNorm * 220) + (levelNorm * 140) + (healthNorm * 60)
```

Where:

- `AliveBonus = 1000` if bot is alive, else `0`.
- `xpNorm = botXp / maxXpInFrame`.
- `killsNorm = botKills / maxKillsInFrame`.
- `levelNorm = botLevel / maxLevelInFrame`.
- `healthNorm = (botHealth + botShield) / maxEffectiveHealthInFrame`.

All max values are clamped to at least `1` to avoid divide-by-zero.

## Order of Effect (Most to Least)

1. Alive state (`+1000` bonus)
2. XP contribution (`* 300`)
3. Kills contribution (`* 220`)
4. Level contribution (`* 140`)
5. Effective health contribution (`* 60`)

This means:
- Alive bots are always strongly favored over eliminated bots.
- Among alive bots, XP and kills have the biggest movement impact.
- Level can move rank but less aggressively than XP and kills.
- Health mostly acts as a smaller stabilizer/tie-break influence.

## Why These Weights

- `aliveBonus: 1000`
  - Prevents a dead bot from outranking live bots due to stat spikes.
- `xp: 300`
  - Keeps objective/progression play highly visible in rankings.
- `kills: 220`
  - Rewards direct combat impact without making kill-only play dominant.
- `level: 140`
  - Recognizes progression milestones while limiting runaway level snowballing.
- `health: 60`
  - Gives short-term combat readiness a say, but not enough to encourage passive healing-only play.

## Tie-Breakers

If two bots have the same computed `LiveScore`, ranking uses:
1. Higher effective health (`health + shield`)
2. Lexicographic bot id (stable deterministic fallback)

## Tuning Guidance

- If rankings feel too passive, reduce health weight further.
- If rankings overvalue farming, lower XP and/or level weights.
- If rankings under-reward aggression, increase kill weight gradually.
- Adjust in small increments (10 to 30 points) and validate over many matches.
