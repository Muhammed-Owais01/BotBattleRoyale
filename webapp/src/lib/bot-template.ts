function getCommonStateDocs() {
  return `   *   turn: number,                     // Current turn
   *   arenaSize: [59, 39],              // Overall grid dimensions
   *   arenaBounds: { minX, maxX, minY, maxY }, // Safe zone (shrinks!)
   *   walls: [[x,y], ...],             // List of wall coordinates
   *   obstacles: { "x,y": { type, hp } }, // obstacles like rock, pit, mud, ice, ramp
   *   items: { "x,y": { type, inDangerZone } }, // health, shield, speed, damage, magnet, chest / chest_empty (collectables), etc.
   *   visionRadius: number | null,     // FOG OF WAR: Only see enemies within this distance (null = unlimited)
   *   marker: { x, y, radius } | null, // Special coordinate marker (when active)
   *   myBot: {
   *     id, position: [x, y], health, shieldHp, stunned, itemsCollected, xp, level, armor,
   *     buffs: { speed: turnsRemaining, damage, etc. }
   *   },
   *   otherBots: [{ id, position, health, shieldHp, buffs }, ...], // ONLY enemies within visionRadius!`;
}

const ROUND_DOCS: Record<number, string> = {
  1: `   *   pulse: { active, radius, damage }, // Periodic wave from center
   *   creepers: [{ id, position, hp, fuse }], // fuse: -1=idle, 0+=countdown
   *   spiders: [{ id, position, hp, maxHp }], // melee enemies`,
  2: `   *   phase: "spawn" | "battle",        // "spawn" is a private warm-up map
   *   tunnel: { x, y },                // Exit from "spawn" map to "battle" arena
   *   creepers: [{ id, position, hp, fuse }], 
   *   ghasts: [{ id, position, hp, maxHp, facing }], // Ranged flying enemies
   *   bombs: [{ id, position, fuse }],  // TNT falling from the sky`,
  3: `   *   phase: "spawn" | "battle",
   *   tunnel: { x, y },
   *   creepers, spiders, ghasts, bombs, // All enemies active
   *   skillPoints: number,              // Unspent points (1 per level)
   *   skills: { "skill_id": { cooldown, ready } }, // Your unlocked skills
   *   skillTree: [{ id, name, cost, cooldown, description, actions }], // All definitions
   *   unlockSkill: function(skillId),   // Call to spend points! Returns true/false
   *   burningGround, stormZones, tempWalls, // Persistent skill effects
   *   myBot.hasAetherRelic: boolean,       // true after opening the special chest (practice: several chests, one holds this)
   *   AETHER_BOLT actions: "AETHER_BOLT_UP|DOWN|LEFT|RIGHT" // Only when hasAetherRelic; ranged pulse with cooldown`,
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
  }

  /**
   * takeTurn(gameState) is called every turn.
   *
${stateDocs}
   *
   * ACTIONS: "MOVE_UP/DOWN/LEFT/RIGHT", "PUSH_UP/DOWN/LEFT/RIGHT", "STAY"
   * ROUND ${round} SPECIALS: Check Rulebook in UI for skill/event actions!${round === 3 ? ' Round 3 practice: search chests—one unlocks AETHER_BOLT_* when myBot.hasAetherRelic is true.' : ''}
   */
  takeTurn(gameState) {
    this.turnCount++;
    const me = gameState.myBot;

    // Default strategy: Move toward the center of the safe zone
    const bounds = gameState.arenaBounds;
    const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
    const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
    const dx = cx - me.position[0];
    const dy = cy - me.position[1];

    if (Math.abs(dx) > Math.abs(dy)) {
      return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
    } else if (dy !== 0) {
      return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
    }

    return "STAY";
  }
}

`;
}

// Keep the old export for compatibility (if anything else uses it)
export const BOT_TEMPLATE = getBotTemplate(1);
