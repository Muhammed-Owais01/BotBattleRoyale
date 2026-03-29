export const BOT_TEMPLATE = `// Bot Template — Vibe Coding: Bot Battle Royale
// Your bot MUST export a Bot class with constructor(botId) and takeTurn(gameState).

class Bot {
  constructor(botId) {
    this.botId = botId;
    this.turnCount = 0;
  }

  /**
   * Called every turn by the game engine.
   *
   * gameState = {
   *   turn: number,                    // Current turn number
   *   arenaSize: [59, 39],             // Grid dimensions
   *   arenaBounds: { minX, maxX, minY, maxY },  // Safe zone (shrinks!)
   *   walls: [[x,y], ...],            // Wall positions
   *   obstacles: {                     // "x,y" -> obstacle
   *     "10,5": { type: "rock"|"pit"|"ramp"|"mud"|"ice", hp: number, direction: string }
   *   },
   *   items: {                         // "x,y" -> item
   *     "15,20": { type: "speed"|"damage"|"health"|"shield"|"magnet"|"treasure"|"exp_bottle", inDangerZone: bool }
   *   },
   *   pulse: { active: bool, radius: number, speed: number, damage: number },
   *   myBot: {
   *     id, position: [x, y], health, buffs: { speed, damage, xp_boost, ... },
   *     shieldHp, stunned, itemsCollected, xp, level, armor,
   *     skillPoints,                        // Unspent skill points (1 per level-up)
   *     skills: ["ember_toss", ...]         // Array of unlocked skill IDs
   *   },
   *   otherBots: [{ id, position: [x,y], health, buffs, shieldHp }, ...],
   *   creepers: [{ id, position: [x,y], hp, fuse }, ...]   // fuse: -1=idle, 0+=countdown!
   *   skillTree: [{ id, name, branch, tier, cost, cooldown, parentId, actions, description }, ...],
   *   unlockSkill: function(skillId)        // Call to spend skill points! Returns true/false
   * }
   *
   * OBSTACLES: rock (blocks), pit (death!), ramp (launches), mud (stuns), ice (slides)
   * ITEMS: speed (2x move), damage (+dmg), health (+30hp), shield (+30), magnet (pulls nearby)
   * TREASURE: Golden chest! Gives 15-35 XP + random power-up (health/shield/damage/speed)
   * EXP BOTTLE: Cyan potion! Gives 2x XP multiplier for 10 turns
   * CREEPERS: Green enemies that roam the map! They walk toward bots slowly.
   *   When adjacent to a bot, they start a 2-3 turn fuse countdown then EXPLODE (25 dmg, radius 2).
   *   ONE HIT TO KILL: Push a creeper once and it dies! Gives +15 XP!
   *   Strategy: Push-kill nearby creepers for easy XP. Run away if fuse is counting down.
   * PUSH: pushes adjacent bot OR creeper. Bonus dmg into walls/rocks. Instant kill into pits!
   * PULSE: periodic energy wave from center — hide behind walls!
   * ZONE: safe area shrinks. Outside = 10 dmg/turn.
   *
   * ═══════════════════════════════════════════════════════════════
   * SKILL TREE — 4 branches, 3 tiers each (12 abilities total)
   * ═══════════════════════════════════════════════════════════════
   * Earn 1 skill point per level-up. Unlock skills with gameState.unlockSkill("skill_id").
   * Must unlock tier 1 before tier 2, tier 2 before tier 3.
   * Tier 1-2 cost 1 point, Tier 3 costs 2 points. Use skills by returning action strings.
   *
   * INFERNO BRANCH (offense):
   *   ember_toss  (T1, cd:2) — "EMBER_UP/DOWN/LEFT/RIGHT"  — 3-range projectile, 12 dmg
  *   fireball    (T2, cd:4) — "FIREBALL_UP/DOWN/LEFT/RIGHT" — 7-range, 18 dmg + 8 splash (radius 1), breaks rocks
   *   inferno_wave(T3, cd:6) — "INFERNO_UP/DOWN/LEFT/RIGHT" — 3-wide 4-deep cone, 22 dmg + stun + burning ground
   *
   * STORM BRANCH (control):
   *   shock_bolt      (T1, cd:2) — "SHOCK_UP/DOWN/LEFT/RIGHT" — 4-range bolt, 8 dmg + stun
   *   lightning_strike (T2, cd:4) — "LIGHTNING" — auto-targets nearest enemy within 6, 15 dmg + stun
  *   tempest         (T3, cd:6) — "TEMPEST" — storm zone (radius 3) for 4 turns, hits on entry and near collapse for 6 each, removes speed while inside
   *
   * FORTIFY BRANCH (defense):
  *   stone_skin  (T1, cd:5) — "STONE_SKIN" — 40% damage reduction for 6 turns
   *   barrier_wall(T2, cd:5) — "BARRIER_UP/DOWN/LEFT/RIGHT" — 3-wide temp wall, 2 cells ahead, lasts 5 turns
  *   iron_golem  (T3, cd:8) — "IRON_GOLEM" — +50 shield, 2x push dmg, stun immune, 7 turns
   *
   * SHADOW BRANCH (mobility):
   *   dash         (T1, cd:3) — "DASH_UP/DOWN/LEFT/RIGHT" — move 3 cells, pass through bots, collect items
  *   phase_shift  (T2, cd:6) — "PHASE_SHIFT" — invulnerable 4 turns (can't attack)
    *   shadow_strike(T3, cd:5) — "SHADOW_STRIKE" — channel 2s, then teleport to a random enemy and deal 20 dmg + knockback
   *
   * XP SYSTEM:
   *   - Kill: 25-50 XP per kill
   *   - Push hit: 3 XP per push that deals damage
   *   - Survival: 2 XP every 10 turns
   *   - Treasure box: 15-35 XP + bonus power-up
   *   - XP Boost (from exp_bottle): 2x XP for 10 turns
   *   - Levels: 1-10, each level increases armor (damage reduction) & push damage
   *
   * LEVEL-UP BONUSES (conditional):
   *   When your bot levels up the bonus depends on your current health:
   *     IF health < 100 → You receive +15 HP heal (capped at 100) + armor & push dmg
   *     IF health == 100 → You receive an alternative advantage instead:
   *       +20/+25 Shield HP, Damage Buff, Speed Buff, or Extended Damage Buff
   *   Strategy tip: Collect health items BEFORE earning XP so you level up at full
   *   HP and get the powerful shield/buff bonuses instead of just healing!
   *
   * TOURNAMENT SPAWN PHASE:
   *   In tournaments, your bot first spawns in a PRIVATE map before the main battle.
   *   gameState.phase = "spawn" (private map) or "battle" (main arena)
   *   gameState.tunnel = { x, y }  — the tunnel exit to the main arena (spawn phase only)
   *   Use the spawn phase to collect items, kill creepers, and level up!
   *   The spawn map SHRINKS toward the tunnel, forcing you out eventually.
   *   When you step on the tunnel cell, you enter the main battle with your earned XP/level/health.
   *   Strategy: Farm XP in spawn map, then enter the main battle at a higher level!
   *
   * Return: "MOVE_UP" | "MOVE_DOWN" | "MOVE_LEFT" | "MOVE_RIGHT"
   *       | "PUSH_UP" | "PUSH_DOWN" | "PUSH_LEFT" | "PUSH_RIGHT"
   *       | "STAY"
   *       | "EMBER_dir" | "FIREBALL_dir" | "INFERNO_dir"   // Inferno skills
   *       | "SHOCK_dir" | "LIGHTNING" | "TEMPEST"          // Storm skills
   *       | "STONE_SKIN" | "BARRIER_dir" | "IRON_GOLEM"    // Fortify skills
   *       | "DASH_dir" | "PHASE_SHIFT" | "SHADOW_STRIKE"   // Shadow skills
   */
  takeTurn(gameState) {
    this.turnCount++;
    const me = gameState.myBot;

    // --- SPAWN PHASE: collect items & head toward tunnel ---
    if (gameState.phase === "spawn" && gameState.tunnel) {
      // Kill adjacent creepers for XP
      if (gameState.creepers && gameState.creepers.length > 0) {
        for (const creeper of gameState.creepers) {
          const cdx = creeper.position[0] - me.position[0];
          const cdy = creeper.position[1] - me.position[1];
          if (Math.abs(cdx) + Math.abs(cdy) === 1) {
            if (cdx === 1) return "PUSH_RIGHT";
            if (cdx === -1) return "PUSH_LEFT";
            if (cdy === 1) return "PUSH_DOWN";
            if (cdy === -1) return "PUSH_UP";
          }
          if (creeper.fuse >= 0 && Math.abs(cdx) + Math.abs(cdy) <= 3) {
            if (cdx > 0) return "MOVE_LEFT";
            if (cdx < 0) return "MOVE_RIGHT";
            if (cdy > 0) return "MOVE_UP";
            return "MOVE_DOWN";
          }
        }
      }

      // Collect nearby items first, then head to tunnel
      let bestItem = null, bestItemDist = Infinity;
      for (const [key, item] of Object.entries(gameState.items)) {
        const [ix, iy] = key.split(",").map(Number);
        const d = Math.abs(ix - me.position[0]) + Math.abs(iy - me.position[1]);
        if (d < bestItemDist && !item.inDangerZone) { bestItemDist = d; bestItem = { x: ix, y: iy }; }
      }
      // Collect items if close enough, otherwise head to tunnel when ready
      const tunnelDx = gameState.tunnel.x - me.position[0];
      const tunnelDy = gameState.tunnel.y - me.position[1];
      const target = (bestItem && bestItemDist < 8 && me.level < 4)
        ? bestItem
        : gameState.tunnel;
      const tdx = target.x - me.position[0];
      const tdy = target.y - me.position[1];
      if (Math.abs(tdx) >= Math.abs(tdy)) return tdx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
      return tdy > 0 ? "MOVE_DOWN" : "MOVE_UP";
    }

    // --- CREEPER DEFENSE: push-kill adjacent creepers for +15 XP! ---
    if (gameState.creepers && gameState.creepers.length > 0) {
      for (const creeper of gameState.creepers) {
        const cdx = creeper.position[0] - me.position[0];
        const cdy = creeper.position[1] - me.position[1];
        // If creeper is exactly 1 cell away, push to kill it!
        if (Math.abs(cdx) + Math.abs(cdy) === 1) {
          if (cdx === 1) return "PUSH_RIGHT";
          if (cdx === -1) return "PUSH_LEFT";
          if (cdy === 1) return "PUSH_DOWN";
          if (cdy === -1) return "PUSH_UP";
        }
        // If creeper is close (2-3 cells) and fuse active, run away!
        if (creeper.fuse >= 0 && Math.abs(cdx) + Math.abs(cdy) <= 3) {
          if (cdx > 0) return "MOVE_LEFT";
          if (cdx < 0) return "MOVE_RIGHT";
          if (cdy > 0) return "MOVE_UP";
          return "MOVE_DOWN";
        }
      }
    }

    // --- DEFAULT: move toward center ---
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
