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
   *     shieldHp, stunned, itemsCollected, xp, level, armor
   *   },
   *   otherBots: [{ id, position: [x,y], health, buffs, shieldHp }, ...],
   *   creepers: [{ id, position: [x,y], hp, fuse }, ...]   // fuse: -1=idle, 0+=countdown!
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
