# Skill Tree Implementation Plan — BotBattleRoyale

## Overview

Add a 4-branch, 3-tier skill tree (12 abilities) to the game. Bots earn skill points on level-up and spend them via code (`unlockSkill("fireball")`). Abilities are used by returning new action strings from `takeTurn()` (e.g., `"FIREBALL_LEFT"`). A slide-out tray UI on the right side of the playground shows the skill tree and live ability usage during matches.

---

## Existing Foundation

- **`webapp/src/lib/skill-tree.ts`** — Already defines all 12 skills, branches, costs, cooldowns, actions, descriptions, VFX hints, and utility functions (`canUnlock`, `getSkillForAction`, `SKILL_MAP`, `ALL_SKILL_ACTIONS`, `SKILL_TREE_CLIENT`). This file is complete and ready to use.
- **`webapp/src/lib/game-engine.ts`** — The headless game engine. Has `BotWrapper`, `processTurn()`, `VALID_ACTIONS`, `gameStateFor()`, event system, and frame capture.
- **`webapp/src/components/GameRenderer.tsx`** — PixiJS renderer with particle system, event-driven VFX, frame interpolation.
- **`webapp/src/app/playground/page.tsx`** — Playground page with editor + renderer side by side.
- **`webapp/src/lib/bot-template.ts`** — The bot template shown to users.

---

## Architecture Decision: How Skills Work

### Skill Points
- Bots earn **1 skill point per level-up** (levels 2-10 = 9 points max).
- Tier 1 & 2 skills cost 1 point. Tier 3 skills cost 2 points.
- With 9 points max, a bot can go deep (1 branch fully + another halfway) or wide (multiple tier 1-2 across branches). This forces meaningful build choices.

### Skill Unlocking (Bot Decides via Code)
- The bot's `takeTurn()` receives `gameState.myBot.skillPoints` and `gameState.myBot.skills` (object of unlocked skill IDs with their cooldown timers).
- The bot calls `gameState.unlockSkill(skillId)` to spend points. This is a method injected into the game state. It returns `true` if successful, `false` if not (insufficient points, parent not unlocked, etc.).
- The bot can call `unlockSkill` multiple times per turn if they have the points.
- **On level-up, the engine does NOT auto-unlock anything.** The bot must decide when to call `unlockSkill` based on its strategy.

### Skill Usage
- Once a skill is unlocked, the bot can return skill action strings: `"FIREBALL_LEFT"`, `"DASH_UP"`, `"LIGHTNING"`, etc.
- Skill actions are validated: must be unlocked, must not be on cooldown.
- Using a skill consumes the bot's turn (like MOVE or PUSH does). The skill goes on cooldown.

### Default Bots
- Default bots do NOT get skills. Their `VALID_ACTIONS` remain `MOVE_*`, `PUSH_*`, `STAY`. They still earn XP/levels for passive bonuses but never call `unlockSkill`.

---

## File-by-File Changes

### FILE 1: `webapp/src/lib/skill-tree.ts` (Minor additions)

**Already exists and is mostly complete.** Add:

1. **`SKILL_POINTS_PER_LEVEL`** constant = `1`.
2. **`getMaxSkillPoints(level)`** — Returns `level - 1` (0 points at level 1, 9 at level 10).
3. **`parseSkillAction(action)`** — Given `"FIREBALL_LEFT"`, returns `{ skill: SkillDefinition, direction: "LEFT" | null }`. Handles both directional and non-directional skills.

---

### FILE 2: `webapp/src/lib/game-engine.ts` (Core engine changes)

This is the biggest part. Changes organized by section:

#### 2A. Imports & Constants
```typescript
import { SKILL_MAP, ALL_SKILL_ACTIONS, getSkillForAction, canUnlock, parseSkillAction, SkillDefinition } from './skill-tree';
```

#### 2B. BotWrapper — Add Skill State
Add these fields to `BotWrapper`:
```typescript
// Skill system
skillPoints = 0;
unlockedSkills = new Set<string>();        // set of skill IDs
skillCooldowns: Record<string, number> = {}; // skillId -> turns remaining
activeEffects: SkillActiveEffect[] = [];     // ongoing zone/transform effects
phaseShiftTurns = 0;                         // invulnerability countdown
ironGolemTurns = 0;                          // golem transform countdown
stoneSkinTurns = 0;                          // damage reduction countdown
```

Add method `tickSkillCooldowns()` — decrement all cooldowns, remove when 0. Called at start of each turn alongside `tickBuffs()`.

Add method `tickActiveEffects()` — decrement zone/transform durations (stone skin, iron golem, phase shift).

Modify `checkLevelUp()` — When a level-up occurs, also grant 1 skill point: `this.skillPoints += 1;`.

Modify `applyDamage()` — If `phaseShiftTurns > 0`, damage is 0 (invulnerable). If `stoneSkinTurns > 0`, apply additional 40% DR on top of armor. If `ironGolemTurns > 0`, stun immunity.

#### 2C. Action Validation
Change `VALID_ACTIONS` check in `processTurn()`. After getting the action from `bot.brain.takeTurn(gs)`:

```typescript
const isBaseAction = VALID_ACTIONS.includes(action);
const isSkillAction = ALL_SKILL_ACTIONS.has(action);

if (!isBaseAction && !isSkillAction) {
  // Invalid action → STAY
}

if (isSkillAction) {
  const skill = getSkillForAction(action);
  if (!skill || !bot.unlockedSkills.has(skill.id)) {
    // Skill not unlocked → STAY + warning
  } else if (bot.skillCooldowns[skill.id] > 0) {
    // Skill on cooldown → STAY + warning
  } else if (bot.phaseShiftTurns > 0 && skill.branch !== 'shadow') {
    // Phase shift prevents attacking → STAY + warning
  }
}
```

#### 2D. `gameStateFor()` — Expose Skill Data to Bots
Add to the `myBot` object:
```typescript
skillPoints: bot.skillPoints,
skills: Object.fromEntries(
  [...bot.unlockedSkills].map(id => [id, {
    cooldown: bot.skillCooldowns[id] ?? 0,
    ready: (bot.skillCooldowns[id] ?? 0) === 0,
  }])
),
```

Add the `unlockSkill` method:
```typescript
unlockSkill: (skillId: string) => {
  if (canUnlock(skillId, bot.unlockedSkills, bot.skillPoints)) {
    const skill = SKILL_MAP[skillId];
    bot.unlockedSkills.add(skillId);
    bot.skillPoints -= skill.cost;
    // Push a skill_unlock event
    this.events.push({ type: 'skill_unlock', bot: bot.id, skillId, pos: [bot.x, bot.y] });
    return true;
  }
  return false;
},
```

Also add `skillTree` to gameState — include `SKILL_TREE_CLIENT` so bots can inspect available skills programmatically.

#### 2E. Skill Action Processing
In the action processing loop (after MOVE and PUSH), add:

```typescript
else if (isSkillAction) {
  this.processSkillAction(bot, action);
}
```

New method `processSkillAction(bot, action)`:

**INFERNO BRANCH:**

- **`EMBER_*`**: Fire projectile 3 cells in direction. Check each cell: if wall → stop. If bot/creeper → 12 damage, stop. Create `skill_projectile` event for renderer.
- **`FIREBALL_*`**: Fire projectile 5 cells. On hit or max range: 18 direct damage + 8 splash in 1-cell radius. Breaks rocks (set rock HP to 0). Create `skill_projectile` event + `skill_explosion` event.
- **`INFERNO_*`**: Cone attack: 3-wide, 4-deep. Calculate affected cells based on direction. 22 damage + stun to all bots in cone. Leave `burningGround` entries (new Map on engine) that do 5 dmg/turn for 3 turns. Create `skill_cone` event.

**STORM BRANCH:**

- **`SHOCK_*`**: Bolt 4 cells in direction. 8 damage + 1 turn stun to first hit. Create `skill_bolt` event.
- **`LIGHTNING`**: Auto-target nearest enemy within 6 Manhattan. 15 damage + stun. Create `skill_lightning` event with source and target positions.
- **`TEMPEST`**: Create storm zone centered on bot's position, radius 3, duration 4 turns. Add to `activeZones` list. Each turn, bots in zone take 6 damage and lose speed buff. Create `skill_zone` event.

**FORTIFY BRANCH:**

- **`STONE_SKIN`**: Set `bot.stoneSkinTurns = 4`. 40% extra DR stacks with armor. Create `skill_buff` event.
- **`BARRIER_*`**: Place 3 temporary wall cells 2 cells ahead in direction. Add to `tempWalls` Map with duration 5. These block movement, projectiles, and pushes like real walls. Create `skill_barrier` event.
- **`IRON_GOLEM`**: Set `bot.ironGolemTurns = 5`, give +50 shield, set pushDmgMult to 2x, stun immune. Speed buff is removed and can't be applied. Create `skill_transform` event.

**SHADOW BRANCH:**

- **`DASH_*`**: Move 3 cells in direction. Pass through bots (not walls/rocks). Collect items along path. Create `skill_dash` event with start/end positions.
- **`PHASE_SHIFT`**: Set `bot.phaseShiftTurns = 2`. Invulnerable. Can't attack (PUSH and offensive skills blocked). Can still MOVE and collect items. Create `skill_buff` event.
- **`SHADOW_STRIKE`**: Find nearest enemy within 5 Manhattan. Teleport to adjacent cell. Deal 20 damage. Push target 1 cell away. Create `skill_teleport` event.

#### 2F. Per-Turn Zone/Effect Processing
Add new step in `processTurn()`, after action processing but before zone damage:

```typescript
// Process burning ground (Inferno Wave)
this.processBurningGround();
// Process storm zones (Tempest)
this.processStormZones();
// Tick temporary walls (Barrier Wall)
this.tickTempWalls();
// Tick skill cooldowns for all bots
for (const bot of this.bots) {
  if (!bot.alive) continue;
  bot.tickSkillCooldowns();
  // Tick transforms/buffs
  if (bot.stoneSkinTurns > 0) bot.stoneSkinTurns--;
  if (bot.phaseShiftTurns > 0) bot.phaseShiftTurns--;
  if (bot.ironGolemTurns > 0) {
    bot.ironGolemTurns--;
    if (bot.ironGolemTurns === 0) bot.pushDmgMult = 1.0 + getLevelBonuses(bot.level).pushDmgMult - 1.0;
  }
}
```

New engine state:
```typescript
private burningGround = new Map<string, { turnsLeft: number; owner: string }>();
private stormZones: { cx: number; cy: number; radius: number; turnsLeft: number; owner: string }[] = [];
private tempWalls = new Map<string, { turnsLeft: number; owner: string }>();
```

#### 2G. New Event Types
Add to `GameEvent` union:

```typescript
| { type: 'skill_projectile'; bot: string; skillId: string; startPos: [number, number]; endPos: [number, number]; hitTarget?: string }
| { type: 'skill_explosion'; pos: [number, number]; radius: number; skillId: string; hits: string[] }
| { type: 'skill_bolt'; bot: string; skillId: string; startPos: [number, number]; endPos: [number, number]; hitTarget?: string }
| { type: 'skill_lightning'; bot: string; sourcePos: [number, number]; targetPos: [number, number]; target: string }
| { type: 'skill_zone'; bot: string; skillId: string; pos: [number, number]; radius: number; duration: number }
| { type: 'skill_buff'; bot: string; skillId: string; pos: [number, number] }
| { type: 'skill_barrier'; bot: string; positions: [number, number][]; duration: number }
| { type: 'skill_transform'; bot: string; skillId: string; pos: [number, number]; duration: number }
| { type: 'skill_dash'; bot: string; startPos: [number, number]; endPos: [number, number] }
| { type: 'skill_teleport'; bot: string; fromPos: [number, number]; toPos: [number, number]; target: string }
| { type: 'skill_cone'; bot: string; skillId: string; cells: [number, number][]; hits: string[] }
| { type: 'skill_unlock'; bot: string; skillId: string; pos: [number, number] }
| { type: 'skill_damage'; attacker: string; target: string; amount: number; skillId: string; pos: [number, number] }
```

#### 2H. Frame Data — Add Skill State
Add to `BotFrame`:
```typescript
skillPoints: number;
unlockedSkills: string[];       // array of skill IDs
skillCooldowns: Record<string, number>;
phaseShift: boolean;            // currently invulnerable
ironGolem: boolean;             // currently transformed
stoneSkin: boolean;             // currently damage-reduced
```

Add to `GameFrame`:
```typescript
burningGround: { pos: string; turnsLeft: number }[];
stormZones: { cx: number; cy: number; radius: number; turnsLeft: number }[];
tempWalls: [number, number][];   // currently active temp wall positions
```

Update the `frame()` method on `BotWrapper` accordingly.

---

### FILE 3: `webapp/src/components/GameRenderer.tsx` (VFX for all 12 skills)

The renderer reads events from each frame and creates visual effects. Add handling for each new event type.

#### 3A. Projectile VFX (Ember Toss, Shock Bolt)
- Render a small colored particle (orange for ember, cyan for shock) that travels from `startPos` to `endPos` over the frame's interpolation time.
- On hit: burst of 6-8 particles at `endPos` in the skill's color.
- Implementation: During frame interpolation, lerp a sprite/circle between start and end positions. Use `PIXI.Graphics` circles.

#### 3B. Fireball VFX
- Larger projectile (orange/red gradient circle, slight glow) traveling from start to end.
- On reaching end/hit: Explosion ring effect — expanding circle that fades, plus 12-16 orange/yellow particles scattered.
- Burning debris particles falling outward.

#### 3C. Inferno Wave VFX (Cone)
- Flash of orange/red over the affected cone cells for ~400ms.
- Particle spray along the cone shape.
- **Burning ground**: Render small flickering orange rectangles on cells with `burningGround` data. Subtle flame-like animation using `sin` oscillation on alpha.

#### 3D. Lightning Strike VFX
- Jagged line from sky (top of grid) to target position. Rendered as a series of connected line segments with random horizontal offsets (classic lightning look).
- Bright white flash at target, fading to cyan.
- 10-12 cyan spark particles.
- Lasts ~300ms then fades.

#### 3E. Tempest Zone VFX
- Swirling cyan circles within the zone radius. Semi-transparent cyan overlay on affected cells.
- Rotating particles around the zone edge (like a cyclone).
- Rendered from `stormZones` frame data, not just events.

#### 3F. Stone Skin VFX
- Grey rocky texture overlay on the bot sprite. Particle burst of grey/stone particles on activation.
- Subtle grey aura ring replaces or supplements existing buff aura.

#### 3G. Barrier Wall VFX
- Temporary wall cells rendered as semi-transparent grey/purple blocks with a shimmer effect.
- On spawn: brief flash/particle burst at each cell.
- Read from `tempWalls` in frame data to render persistently.

#### 3H. Iron Golem VFX
- Bot sprite gets larger (1.3x scale) with a grey metallic tint overlay.
- Particle effects: occasional grey/silver sparks.
- Heavy "stomp" camera shake on activation.

#### 3I. Dash VFX
- Trail of purple afterimages (3-4 fading copies of the bot) along the dash path.
- Speed lines / streak effect from start to end.
- Purple particles scattered along path.

#### 3J. Phase Shift VFX
- Bot becomes semi-transparent (alpha 0.4).
- Subtle purple shimmer/wave effect on the sprite.
- Purple particle aura.

#### 3K. Shadow Strike VFX
- Bot disappears in a puff of purple smoke (burst of particles at `fromPos`).
- Brief darkness flash.
- Reappears at `toPos` with another particle burst + slash lines effect.

#### 3L. Performance Strategy
- All VFX use the existing particle system (capped at `MAX_PARTICLES = 200`). Increase cap to 300 for skill effects.
- Projectile animations use `PIXI.Graphics` (lightweight) not sprites.
- Zone overlays use a single `PIXI.Graphics` per zone, redrawn each frame — no per-cell sprites.
- Lightning uses `PIXI.Graphics.moveTo/lineTo` — no extra textures needed.
- Afterimages for dash are just 3-4 additional `PIXI.Graphics` circles that fade.

#### 3M. Skill Event Display
In the event log panel (right side in fullscreen), show skill events:
- "[BotName] used Fireball!" with skill icon color.
- "[BotName] unlocked Lightning Strike!" on skill unlock.

#### 3N. Bot Visual Indicators for Active Effects
- **Stone Skin active**: Grey ring around bot (replace buff aura color).
- **Iron Golem active**: Larger bot + grey tint.
- **Phase Shift active**: Semi-transparent bot.
- Read these from `BotFrame.phaseShift`, `BotFrame.ironGolem`, `BotFrame.stoneSkin`.

---

### FILE 4: `webapp/src/components/SkillTreeTray.tsx` (NEW — UI Component)

A new React component for the skill tree slide-out tray.

#### 4A. Layout & Positioning
- Positioned as a fixed/absolute panel on the RIGHT side of the game renderer area.
- **Collapsed state**: A vertical tab/handle on the right edge, labeled "SKILLS" with a tree icon. ~40px wide.
- **Expanded state**: Slides LEFT, 320px wide panel. Semi-transparent dark background (`bg-mc-black/95`). Minecraft-themed borders.
- Toggle via click on the tab. Smooth CSS transition (`transform: translateX`).

#### 4B. Tree Visualization (Expanded)
The tree shows 4 vertical columns (one per branch), laid out left to right: Inferno | Storm | Fortify | Shadow.

Each column:
```
[Branch Name + Color Bar]
    [Tier 1 Skill Node]
        |
    [Tier 2 Skill Node]
        |
    [Tier 3 Skill Node]
```

Each skill node is a small box (~64x64px) with:
- Skill icon (we'll use emoji or simple pixel art — 🔥 ⚡ 🛡️ 👤 style, or colored circles).
- Skill name below.
- **Locked state**: Greyed out, lock icon overlay.
- **Unlockable state**: Glowing border in branch color (parent unlocked + enough points).
- **Unlocked state**: Fully colored, bright border.
- **Active/On cooldown**: Active ability gets a subtle pulse; cooldown shows remaining turns.

Connecting lines between tiers (SVG or CSS borders).

#### 4C. Hover Tooltip
When hovering a skill node, show a tooltip with:
- Skill name, branch, tier
- Description
- Cost (skill points), Cooldown (turns)
- Actions (the strings to return from `takeTurn`)
- "Requires: [parent skill name]" if tier 2-3

#### 4D. Live Match Mode
During playback, the tray shows the **user's bot's** current skill state:
- Available skill points shown at top: `"Skill Points: 3"`.
- Nodes update based on frame data: locked/unlocked/cooldown.
- When a skill is used (skill event in frame), the node briefly flashes.
- When a skill is unlocked (skill_unlock event), celebration particles on the node.

The tray reads from the current frame's `BotFrame` data for the user's bot.

#### 4E. Pre-Match Reference Mode
Before simulation runs (no game result), the tray shows the full tree as a reference:
- All skills visible but none highlighted.
- Hover tooltips still work.
- Header says: "Plan your build! Unlock skills in your bot code."
- Shows the code pattern: `gameState.unlockSkill("fireball")`.

---

### FILE 5: `webapp/src/app/playground/page.tsx` (Integration)

#### 5A. Import and place `SkillTreeTray`
- Import the new component.
- Place it inside the game viewer `div` (the one with `style={{ height: '700px' }}`), positioned absolutely on the right edge.
- Pass props: `gameResult`, `currentFrame` (from GameRenderer), `userBotId`.

#### 5B. Frame Sync
- The `GameRenderer` needs to expose the current frame index. Add a callback prop `onFrameChange?: (frameIndex: number) => void`.
- The playground page tracks `currentFrame` state and passes it to both `GameRenderer` and `SkillTreeTray`.

#### 5C. No layout changes needed
- The tray overlays the renderer area — it doesn't push anything. Similar to how the fullscreen event log works.

---

### FILE 6: `webapp/src/lib/bot-template.ts` (Update template)

Add skill system documentation to the template comments:

```javascript
/**
 * SKILL TREE SYSTEM:
 *   Your bot earns 1 skill point per level-up (max 9 points at level 10).
 *   Unlock skills by calling: gameState.unlockSkill("skill_id")
 *   Use skills by returning their action string: "FIREBALL_LEFT", "DASH_UP", etc.
 *
 *   Branches:
 *     INFERNO (offense):  ember_toss → fireball → inferno_wave
 *     STORM (control):    shock_bolt → lightning_strike → tempest
 *     FORTIFY (defense):  stone_skin → barrier_wall → iron_golem
 *     SHADOW (mobility):  dash → phase_shift → shadow_strike
 *
 *   myBot.skillPoints  — available points to spend
 *   myBot.skills       — { skillId: { cooldown, ready } } for unlocked skills
 *   gameState.skillTree — array of all skill definitions
 *   gameState.unlockSkill(id) — spend points, returns true/false
 *
 *   Tier 1-2 cost 1 point, Tier 3 costs 2 points. Must unlock parent first.
 *   Each skill has a cooldown (turns). Check myBot.skills[id].ready before using.
 */
```

Add a basic skill usage example in the template `takeTurn()`:

```javascript
// --- SKILL USAGE EXAMPLE ---
// Unlock ember_toss when we have skill points
if (me.skillPoints > 0 && !me.skills.ember_toss) {
  gameState.unlockSkill("ember_toss");
}
// Use ember toss on nearest enemy if ready
if (me.skills.ember_toss && me.skills.ember_toss.ready) {
  // Fire at closest enemy direction
  if (closestEnemy) {
    const edx = closestEnemy.position[0] - me.position[0];
    const edy = closestEnemy.position[1] - me.position[1];
    if (Math.abs(edx) >= Math.abs(edy)) {
      return edx > 0 ? "EMBER_RIGHT" : "EMBER_LEFT";
    }
    return edy > 0 ? "EMBER_DOWN" : "EMBER_UP";
  }
}
```

---

### FILE 7: `webapp/src/app/api/playground/run/route.ts` (Validation update)

The validation step currently checks that `takeTurn` returns a valid action. Update to also accept skill action strings:

```typescript
import { ALL_SKILL_ACTIONS } from '@/lib/skill-tree';

// In validation:
const validActions = [...VALID_ACTIONS, ...ALL_SKILL_ACTIONS];
if (!validActions.includes(result)) {
  // error
}
```

Actually, the real validation happens in the engine during `processTurn()`. The API route's pre-flight validation just does a basic check. We should relax it to allow skill actions too, or simply accept any string and let the engine handle invalid → STAY fallback.

---

## Implementation Order

### Phase 1: Engine Core (game-engine.ts)
1. Add skill state to `BotWrapper` (fields + methods).
2. Grant skill points on level-up in `checkLevelUp()`.
3. Add `unlockSkill` to `gameStateFor()`.
4. Expand action validation to accept skill actions.
5. Implement `processSkillAction()` with all 12 skills.
6. Add burning ground, storm zones, temp walls processing.
7. Add new event types.
8. Update `BotFrame` and `GameFrame` with skill data.
9. Update `frame()` method.

### Phase 2: Bot Template (bot-template.ts)
10. Update template with skill documentation and example.

### Phase 3: API Validation (route.ts)
11. Relax action validation to accept skill action strings.

### Phase 4: Renderer VFX (GameRenderer.tsx)
12. Add VFX rendering layer for skill effects.
13. Implement projectile animation (ember, shock bolt, fireball travel).
14. Implement explosion effects (fireball splash, inferno cone).
15. Implement lightning strike effect.
16. Implement zone rendering (storm zone, burning ground).
17. Implement barrier wall rendering (temp walls from frame data).
18. Implement bot visual modifiers (iron golem size, phase shift transparency, stone skin aura).
19. Implement dash trail and shadow strike teleport effects.
20. Add skill events to the event log.

### Phase 5: Skill Tree Tray UI (SkillTreeTray.tsx + playground page)
21. Create `SkillTreeTray` component with collapsed/expanded states.
22. Build the tree visualization (4 branches, 3 tiers, connecting lines).
23. Implement hover tooltips with skill details.
24. Wire up live match mode (read frame data for skill state).
25. Wire up pre-match reference mode.
26. Integrate into playground page with frame sync.

---

## Key Design Decisions Summary

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Who decides skill unlocks? | The bot's code via `gameState.unlockSkill()` | Core to the "bot makes decisions" gameplay. Strategy coding. |
| Skill points per level | 1 point per level-up (9 max) | Forces build choices. Can't unlock everything. |
| Default bots get skills? | No | Keeps it simple. Only user bot uses skills. |
| VFX approach | PixiJS Graphics + existing particle system | No new textures needed. Performant. |
| Tray position | Overlay on right side of renderer | Doesn't disturb layout. Non-intrusive. |
| Skill actions | New action strings from `takeTurn()` | Natural extension of existing action system. |
| Projectile collision | Stops at first wall/bot hit | Simple, predictable, consistent with push mechanics. |

---

## Data Flow Diagram

```
User writes bot code with unlockSkill() calls and skill action returns
    ↓
API /playground/run receives code
    ↓
HeadlessGame creates BotWrapper with skill state
    ↓
Each turn:
  1. tickSkillCooldowns() + tickActiveEffects()
  2. Bot's takeTurn() called — may call unlockSkill() + return skill action
  3. Validate action (base or skill)
  4. processSkillAction() → damage/effects + events
  5. Process burning ground, storm zones, temp walls
  6. Capture frame with skill data
    ↓
Frames sent to client
    ↓
GameRenderer reads events → spawns VFX (projectiles, particles, overlays)
SkillTreeTray reads BotFrame → shows skill state (points, unlocks, cooldowns)
```

---

## Estimated Skill Balance Notes

| Skill | Dmg | CD | Range | Notes |
|-------|-----|----|-------|-------|
| Ember Toss | 12 | 5 | 3 | Bread-and-butter poke |
| Fireball | 18+8splash | 8 | 5 | High impact, long CD |
| Inferno Wave | 22+burn | 14 | 4 deep | Ultimate, punishes groups |
| Shock Bolt | 8+stun | 6 | 4 | CC focused |
| Lightning | 15+stun | 10 | 6 auto | Reliable but costly |
| Tempest | 6/turn×4 | 16 | 3 radius | Zone denial |
| Stone Skin | 40%DR | 8 | self | Defensive layer |
| Barrier | block | 12 | 2 ahead | Terrain manipulation |
| Iron Golem | +50shield,2xPush | 18 | self | Ultimate tank mode |
| Dash | 0 | 4 | 3 move | Short CD mobility |
| Phase Shift | invuln | 12 | self | Escape tool |
| Shadow Strike | 20+push | 14 | 5 teleport | Assassin finisher |

Push deals `5 * pushDmgMult` base. At level 10 that's ~8.25 dmg. Skills significantly outperform pushes in damage but have cooldowns. This makes skills impactful without replacing basic mechanics.
