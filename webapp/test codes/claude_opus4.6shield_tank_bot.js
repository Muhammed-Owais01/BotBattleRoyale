// Strategy: Shield Tank
// This bot prioritizes collecting shield items to build up maximum shieldHp.
// With high shields, it can absorb hits while engaging enemies aggressively.
// It seeks shield items first, then health items, then attacks the nearest
// enemy. The idea is to become a damage sponge that can trade hits freely.
// Best in arenas with plentiful shield drops.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const items = gameState.items;
        const bounds = gameState.arenaBounds;
        const [mx, my] = me.position;

        // Priority 1: Find shield items
        let targetItem = null;
        let targetDist = Infinity;

        for (const key in items) {
            if (items[key].inDangerZone) continue;
            const [ix, iy] = key.split(",").map(Number);
            const dist = Math.abs(ix - mx) + Math.abs(iy - my);
            const isShield = items[key].type === "shield";
            const isHealth = items[key].type === "health";

            // Prioritize shields, then health
            if (isShield && dist < targetDist) {
                targetDist = dist;
                targetItem = [ix, iy];
            } else if (!targetItem && isHealth && dist < targetDist) {
                targetDist = dist;
                targetItem = [ix, iy];
            }
        }

        if (targetItem) {
            const dx = targetItem[0] - mx;
            const dy = targetItem[1] - my;
            if (Math.abs(dx) > Math.abs(dy)) {
                return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            } else if (dy !== 0) {
                return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
            }
        }

        // If shielded up, go attack nearest enemy
        if (me.shieldHp > 0) {
            let nearest = null;
            let nDist = Infinity;
            for (const bot of gameState.otherBots) {
                const dist = Math.abs(bot.position[0] - mx) + Math.abs(bot.position[1] - my);
                if (dist < nDist) {
                    nDist = dist;
                    nearest = bot;
                }
            }

            if (nearest) {
                const dx = nearest.position[0] - mx;
                const dy = nearest.position[1] - my;
                if (Math.abs(dx) + Math.abs(dy) === 1) {
                    if (dx === 1) return "PUSH_RIGHT";
                    if (dx === -1) return "PUSH_LEFT";
                    if (dy === 1) return "PUSH_DOWN";
                    if (dy === -1) return "PUSH_UP";
                }
                if (Math.abs(dx) > Math.abs(dy)) {
                    return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
                } else if (dy !== 0) {
                    return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
                }
            }
        }

        // Fallback: center
        const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
        const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
        const dx = cx - mx;
        const dy = cy - my;
        if (Math.abs(dx) > Math.abs(dy)) {
            return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
        } else if (dy !== 0) {
            return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
        }

        return "STAY";
    }
}
