import { SKILL_TREE_CLIENT } from './skill-tree';

function getCommonStateDocs() {
  // *   visionRadius: number | null,     // FOG OF WAR: Only see enemies within this distance (null = unlimited)
  return `   *   turn: number,                     // Current turn
   *   arenaSize: [59, 39],              // Overall grid dimensions
   *   arenaBounds: { minX, maxX, minY, maxY },
  *   dangerZone: { cx, cy, safeRadius }, // Circular safe zone (outside = red zone damage)
   *   walls: [[x,y], ...],
   *   obstacles: { "x,y": { type, hp } }, // "rock", "pit", "mud", "ice", "ramp"
  *   items: { "x,y": { type, inDangerZone } }, // inDangerZone is computed from dangerZone circle
   *   marker: { x, y, radius } | null, // Special coordinate marker (when active)
   *   myBot: {
   *     id, position: [x, y], health, shieldHp, stunned, itemsCollected, xp, level, armor,
  *     buffs: { speed: turnsRemaining, damage, etc. },
  *     signal: { direction: [dx, dy], strength } | null
   *   },
   *   otherBots: [{ id, position, health, shieldHp, buffs }, ...],`;
}

function getRound3SkillNameToIdDocs() {
  const lines = SKILL_TREE_CLIENT.map(
    (skill) => `   *     "${skill.name}": "${skill.id}",`,
  ).join('\n');

  return `   *   // Reference map (docs only): skill name -> skill id
   *   // Runtime key to use in code: gameState.skillNameToId
   *   skillNameToIdReference: {
${lines}
   *   }, // Copy-safe canonical mapping for prompts/examples`;
}

function getRound3SkillIdToActionsDocs() {
  const lines = SKILL_TREE_CLIENT.map((skill) => {
    const actions = skill.actions.join(' | ');
    return `   *     "${skill.id}": "${actions}",`;
  }).join('\n');

  return `   *   // Reference map (docs only): skill id -> valid action strings
   *   // Runtime key to check unlocked/ready: gameState.myBot.skills[skillId]
   *   skillIdToActionsReference: {
${lines}
   *   }, // Exact returnable action strings per skill id (syntax only; no strategy bias)`;
}

const ROUND_DOCS: Record<number, string> = {
  1: `   *   pulse: { active, radius, damage },
   *   creepers: [{ id, position, hp, fuse }], // fuse: -1=idle, 0+=countdown
   *   spiders: [{ id, position, hp, maxHp }],`,
  2: `   *   phase: "spawn" | "battle",        // "spawn" is a private warm-up map
   *   tunnel: { x, y },                // Exit from "spawn" map to "battle" arena
   *   creepers: [{ id, position, hp, fuse }], 
   *   ghasts: [{ id, position, hp, maxHp, facing }], // Ranged flying enemies
   *   bombs: [{ id, position, fuse }],  // TNT falling from the sky`,
  3: `   *   phase: "spawn" | "battle",
   *   tunnel: { x, y },
   *   creepers, spiders, ghasts, bombs, // All enemies active
    *   myBot.skillPoints: number,        // Your unspent points (actual field location)
    *   myBot.skills: { "skill_id": { cooldown, ready } }, // Your unlocked skills + cooldown state
   *   skillTree: [{ id, name, cost, cooldown, description, actions }], // All definitions
${getRound3SkillNameToIdDocs()}
${getRound3SkillIdToActionsDocs()}
    *   // ACTION FORMAT RULE: return action strings (e.g., "LIGHTNING", "FIREBALL_LEFT"), not skill ids.
  *   // UNLOCK RULE: a skill action only works after that skill is unlocked (and currently ready / off cooldown).
    *   // HARD GUARDRAIL: only ONE skill per tier can be unlocked. Attempting a second skill in that tier will fail.
    *   // Neutral examples: lightning_strike -> "LIGHTNING"; fireball + LEFT dir -> "FIREBALL_LEFT".
    *   skillNameToId: { "Ember Toss": "ember_toss", ... }, // Name -> id helper map
    *   unlockSkill: function(skillIdOrName) -> boolean, // false when denied by rules
    *   myBot.lastUnlockError: string, // If unlockSkill returned false, this explains the denial reason
    *   // Unlock checks: enough points, level >= tier, and prerequisite from prior tier
    *   // Costs by tier: T1=1 point, T2=1 point, T3=2 points
    *   // To unlock 1 skill from each tier, budget at least 4 points total
    *   // Tip: safest pattern is gameState.unlockSkill(gameState.skillNameToId["Skill Name"])
   *   burningGround, stormZones, tempWalls, // Persistent skill effects
    *   // Economy note: In real matches you start at level 1 with 0 points and gain 1 point per level-up.
    *   // Round 3 playground practice may start with bonus points so you can test full unlock logic early.
  *   myBot.spiritBomb: boolean,`,
};

export function getBotTemplate(round: number = 1) {
  const stateDocs = `   * gameState = {
${getCommonStateDocs()}
${ROUND_DOCS[round]}
   *   }`;

  return `// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.
// Bot Template — Vibe Coding: Bot Battle Royale (Round ${round})
// Your bot must define a Bot class with constructor(botId) and takeTurn(gameState).

class Bot {
  constructor(botId) {
    this.botId = botId;
    this.turnCount = 0;
    this.lastPosKey = null;
    this.lastMoveDir = null;
    this.stuckTurns = 0;
    this.escapeModeTurns = 0;
    this.visits = Object.create(null);
    this.wallSet = new Set();
    this.botSet = new Set();
  }

  key(x, y) {
    return x + "," + y;
  }

  reverseDir(dir) {
    const map = { UP: "DOWN", DOWN: "UP", LEFT: "RIGHT", RIGHT: "LEFT" };
    return map[dir] || null;
  }

  dirDelta(dir) {
    const map = {
      UP: [0, -1],
      DOWN: [0, 1],
      LEFT: [-1, 0],
      RIGHT: [1, 0],
    };
    return map[dir] || [0, 0];
  }

  notePosition(x, y) {
    const k = this.key(x, y);
    this.visits[k] = (this.visits[k] || 0) + 1;
    if (this.lastPosKey === k) {
      this.stuckTurns += 1;
    } else {
      this.stuckTurns = 0;
      this.lastPosKey = k;
    }
    // If we fail to change cell for multiple turns, force exploration behavior.
    if (this.stuckTurns >= 2) {
      this.escapeModeTurns = 5;
    }
  }

  rebuildBlockSets(gameState) {
    this.wallSet = new Set((gameState.walls || []).map(([x, y]) => this.key(x, y)));
    this.botSet = new Set((gameState.otherBots || []).map((b) => this.key(b.position[0], b.position[1])));
  }

  isPassable(x, y, gameState) {
    const b = gameState.arenaBounds;
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return false;

    const k = this.key(x, y);

    // Walls and other bots are hard-blocked
    if (this.wallSet.has(k)) return false;
    if (this.botSet.has(k)) return false;
    
    // Check for obstacles (rocks, pits, mud, ice, ramps)
    const obs = (gameState.obstacles || {})[k];
    if (!obs) return true;

    // "rock" can be broken by attacking (PUSH_ direction)
    // "mud" stuns for 1 turn when entered
    // "pit" deals damage each turn
    if (obs.type === "rock" || obs.type === "mud" || obs.type === "pit") return false;
    return true;
  }

  getMoveOptions(gameState) {
    const [x, y] = gameState.myBot.position;
    const dirs = ["UP", "DOWN", "LEFT", "RIGHT"];
    const out = [];

    for (const dir of dirs) {
      const [dx, dy] = this.dirDelta(dir);
      const nx = x + dx;
      const ny = y + dy;
      if (!this.isPassable(nx, ny, gameState)) continue;
      const k = this.key(nx, ny);
      out.push({ dir, nx, ny, visits: this.visits[k] || 0 });
    }

    return out;
  }

  chooseMoveToward(gameState, targetX, targetY) {
    const me = gameState.myBot;
    const [x, y] = me.position;
    const options = this.getMoveOptions(gameState);
    if (options.length === 0) return "STAY";

    const dx = targetX - x;
    const dy = targetY - y;
    const preferred = [];

    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx !== 0) preferred.push(dx > 0 ? "RIGHT" : "LEFT");
      if (dy !== 0) preferred.push(dy > 0 ? "DOWN" : "UP");
    } else {
      if (dy !== 0) preferred.push(dy > 0 ? "DOWN" : "UP");
      if (dx !== 0) preferred.push(dx > 0 ? "RIGHT" : "LEFT");
    }

    for (const dir of ["UP", "DOWN", "LEFT", "RIGHT"]) {
      if (!preferred.includes(dir)) preferred.push(dir);
    }

    const reverse = this.reverseDir(this.lastMoveDir);
    const escapeMode = this.escapeModeTurns > 0;

    options.sort((a, b) => {
      const aPref = preferred.indexOf(a.dir);
      const bPref = preferred.indexOf(b.dir);
      const aDist = Math.abs(targetX - a.nx) + Math.abs(targetY - a.ny);
      const bDist = Math.abs(targetX - b.nx) + Math.abs(targetY - b.ny);

      const aReversePenalty = reverse && a.dir === reverse ? 2 : 0;
      const bReversePenalty = reverse && b.dir === reverse ? 2 : 0;

      // In escape mode, prioritize unseen/less-visited lanes over greedy center movement.
      const aScore = escapeMode
        ? (a.visits * 4 + aReversePenalty + aDist)
        : (aPref * 4 + a.visits * 2 + aDist + aReversePenalty);
      const bScore = escapeMode
        ? (b.visits * 4 + bReversePenalty + bDist)
        : (bPref * 4 + b.visits * 2 + bDist + bReversePenalty);

      if (aScore !== bScore) return aScore - bScore;
      return Math.random() < 0.5 ? -1 : 1;
    });

    return "MOVE_" + options[0].dir;
  }

  /**
   * takeTurn(gameState) is called every turn.
   *
${stateDocs}
   *
   * ACTIONS: "MOVE_UP/DOWN/LEFT/RIGHT", "PUSH_UP/DOWN/LEFT/RIGHT", "STAY"
  * ROUND ${round} SPECIALS: Check Rulebook in UI for skill/event actions!${round === 3 ? ' Round 3 practice: search chests—one starts Spirit Bomb.' : ''}
   */
  takeTurn(gameState) {
    this.turnCount++;
    const me = gameState.myBot;
    this.notePosition(me.position[0], me.position[1]);
    this.rebuildBlockSets(gameState);

    // Default strategy: move toward center, but with anti-stuck escape behavior for maze maps.
    const bounds = gameState.arenaBounds;
    const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
    const cy = Math.floor((bounds.minY + bounds.maxY) / 2);

    const action = this.chooseMoveToward(gameState, cx, cy);
    if (action.startsWith("MOVE_")) {
      this.lastMoveDir = action.replace("MOVE_", "");
    }

    if (this.escapeModeTurns > 0) this.escapeModeTurns--;

    return action;
  }
}

`;
}

// Keep the old export for compatibility (if anything else uses it)
export const BOT_TEMPLATE = getBotTemplate(1);
