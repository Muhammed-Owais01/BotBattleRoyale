# Bot Battle Royale — XP & Level System

## Overview

Every bot earns **Experience Points (XP)** during a match through combat, exploration, and survival. As XP accumulates, bots **level up**, gaining permanent stat boosts (**armor / damage reduction** and **increased push damage**) for the remainder of the match. Max health is always capped at **100** — it never increases.

---

## XP Sources & Percentages

| Source | XP Earned | Notes |
|--------|-----------|-------|
| **Kill** | 25–50 XP | Base 25 XP + random 0–25 bonus per kill |
| **Push Hit** | 3 XP | Awarded each time a push deals damage |
| **Survival** | 2 XP | Every 10 turns for all alive bots |
| **Treasure Box** | 15–35 XP | Random amount + a bonus power-up |
| **EXP Bottle Buff** | 2× XP multiplier | Doubles all XP earned for 10 turns |

### Approximate XP Distribution in a Typical Match (300 turns)

| Strategy | Estimated XP Range | % of Total |
|----------|-------------------|------------|
| Kills (3–5 kills) | 75–250 XP | ~40–50% |
| Treasure Boxes (3–5 collected) | 45–175 XP | ~20–30% |
| Push Hits (7–15 pushes) | 21–45 XP | ~8–12% |
| Survival (surviving 250+ turns) | 50+ XP | ~10–15% |
| XP Bottle Boost (multiplier) | +30–80 XP bonus | ~5–10% |

---

## Level Thresholds & Bonuses

Each level grants a **permanent** increase to armor (damage reduction) and push damage for the rest of the match. **Max health is always 100.** When leveling up, the bot gains armor that reduces all incoming damage by a percentage.

| Level | XP Required | Armor (Dmg Reduction) | Push Damage Bonus | Effective Incoming Dmg | Push DMG Multiplier |
|-------|------------:|:---------------------:|:-----------------:|:----------------------:|:-------------------:|
| 1 | 0 | 0% | +0% | 100% | 1.00× |
| 2 | 50 | 5% | +5% | 95% | 1.05× |
| 3 | 120 | 10% | +10% | 90% | 1.10× |
| 4 | 200 | 15% | +15% | 85% | 1.15× |
| 5 | 300 | 20% | +20% | 80% | 1.20× |
| 6 | 420 | 25% | +28% | 75% | 1.28× |
| 7 | 560 | 30% | +35% | 70% | 1.35× |
| 8 | 720 | 35% | +44% | 65% | 1.44× |
| 9 | 900 | 40% | +55% | 60% | 1.55× |
| 10 | 1100 | 45% | +65% | 55% | 1.65× |

> **Note:** Reaching Level 10 requires dominating a match — most bots will reach Level 3–5 in a typical game.
> A Level 10 bot takes only 55% of incoming damage and deals 1.65× push damage — a serious advantage.

---

## Treasure Boxes 🎁

Golden chests that spawn randomly on the map.

- **Initial spawn:** 3 treasure boxes at game start
- **Periodic spawn:** 1 new treasure box every 30 turns
- **XP reward:** 15–35 XP (random)
- **Bonus power-up** (one random pick):
  - **+20 Health** — Restores 20 HP (up to max)
  - **+15 Shield** — Adds 15 shield HP
  - **Damage Buff** — 2× push damage for 12 turns
  - **Speed Buff** — 2 moves per turn for 12 turns
- **Visual:** Golden chest icon with sparkle particles on the map

---

## EXP Bottles 🧪

Cyan potion bottles that boost XP earnings.

- **Initial spawn:** 2 EXP bottles at game start
- **Periodic spawn:** 1 new EXP bottle every 25 turns
- **Effect:** Grants `xp_boost` buff for **10 turns**
- **While active:** All XP earned is **multiplied by 2×**
- **Visual:** Cyan bottle icon with shimmer glow on the map

---

## How Level-Up Works

1. Bot earns XP from any source (kill, push, survival, treasure, etc.)
2. If `xp_boost` buff is active, XP is doubled before being added
3. After XP is added, the engine checks against level thresholds
4. If XP exceeds the next level's threshold:
   - **Level increases**
   - **Armor** is set: reduces incoming damage by the level's armor percentage
   - **Push damage multiplier** is updated
   - **Conditional bonus** based on current health (see below)
5. A `level_up` event is emitted (golden particle burst in-game)
6. **Max health stays at 100** — armor makes the bot tankier without increasing HP

### Conditional Level-Up Bonuses

When a bot levels up the engine checks its **current health** and grants a different bonus:

| Health at Level-Up | Bonus Granted |
|--------------------|---------------|
| **< 100 HP** (damaged) | **+15 HP heal** (capped at 100) — helps injured bots recover |
| **= 100 HP** (full) | **Alternative advantage** — one of the following: |

**Alternative advantages (at full HP), cycled by level:** 

| Level | Alternative Bonus |
|-------|-------------------|
| 1, 6 | +20 Shield HP + Shield Buff (12 turns) |
| 2, 7 | Damage Buff (12 turns) |
| 3, 8 | Speed Buff (12 turns) |
| 4, 9 | +25 Shield HP + Shield Buff (12 turns) |
| 5, 10 | Extended Damage Buff (18 turns) |

> **Strategy tip**: Keep your health at 100 before earning large amounts of XP. Level up at full HP to get powerful shield/buff bonuses instead of just healing!

### Example

A bot at Level 3 (XP: 180, HP: 100) kills an enemy:
- Earns 25 + 18 = 43 XP (kill XP)
- Has `xp_boost` active → 43 × 2 = 86 XP
- New total: 180 + 86 = 266 XP
- 266 ≥ 200 → Levels up to **Level 4**: Armor 15% (takes 85% damage), Push DMG ×1.15
- Health is 100 → gets **+25 Shield HP + Shield Buff** (alternative bonus for level 4)

A bot at Level 3 (XP: 180, HP: 72) kills an enemy:
- Same XP calculations → Level 4
- Health is 72 (< 100) → gets **+15 HP heal** (72 → 87 HP)

---

## Bot Template Access

Bots can access their XP and level data through the game state:

```javascript
const me = gameState.myBot;
console.log(me.xp);        // Current XP
console.log(me.level);     // Current level (1-10)
console.log(me.armor);     // Damage reduction % (0.0 – 0.45)
console.log(me.buffs.xp_boost); // XP boost turns remaining (if active)
```

New items appear in `gameState.items`:
```javascript
// "15,20": { type: "treasure", inDangerZone: false }
// "8,12": { type: "exp_bottle", inDangerZone: false }
```

---

## Strategic Implications

- **Health management:** Stay at full HP before big XP gains — level-up at 100 HP gives shield/buff bonuses instead of just healing!
- **Early game:** Prioritize collecting treasure boxes and EXP bottles for early level advantages
- **Mid game:** Hunt weaker bots for kill XP while maintaining level advantage
- **Late game:** Higher-level bots have significantly more armor and damage — snowball effect
- **XP Boost timing:** Grab EXP bottles before engaging in combat for maximum XP from kills
- **Treasure hunting:** Worth pursuing even if slightly out of way — bonus power-ups + XP
- **Level-up planning:** Grab a health item first, then go for kills/treasure to ensure full-HP level-up
