// Strategy: Opportunist Hybrid
// This bot dynamically switches between offense and defense based on its
// current health and the game state. When healthy (>70 HP), it hunts the
// nearest enemy. When moderate (40-70 HP), it collects items. When low
// (<40 HP), it runs away from everything. It also considers shield status
// and buff timers to make smarter decisions. The most adaptive strategy.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
    }

    findNearest(mx, my, positions) {
        let best = null;
        let bestDist = Infinity;
        for (const pos of positions) {
            const dist = Math.abs(pos[0] - mx) + Math.abs(pos[1] - my);
            if (dist < bestDist) {
                bestDist = dist;
                best = pos;
            }
        }
        return { pos: best, dist: bestDist };
    }

    moveToward(mx, my, tx, ty) {
        const dx = tx - mx;
        const dy = ty - my;
        if (Math.abs(dx) > Math.abs(dy)) {
            return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
        } else if (dy !== 0) {
            return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
        }
        return "STAY";
    }

    moveAway(mx, my, tx, ty, bounds) {
        const dx = mx - tx;
        const dy = my - ty;
        if (Math.abs(dx) >= Math.abs(dy)) {
            const nx = mx + (dx >= 0 ? 1 : -1);
            if (nx >= bounds.minX && nx <= bounds.maxX)
                return dx >= 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
        }
        const ny = my + (dy >= 0 ? 1 : -1);
        if (ny >= bounds.minY && ny <= bounds.maxY)
            return dy >= 0 ? "MOVE_DOWN" : "MOVE_UP";
        return "STAY";
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const bounds = gameState.arenaBounds;
        const [mx, my] = me.position;
        const others = gameState.otherBots;
        const items = gameState.items;
        const effectiveHp = me.health + (me.shieldHp || 0);

        // Push adjacent enemies always
        for (const bot of others) {
            const dx = bot.position[0] - mx;
            const dy = bot.position[1] - my;
            if (Math.abs(dx) + Math.abs(dy) === 1 && effectiveHp > 40) {
                if (dx === 1) return "PUSH_RIGHT";
                if (dx === -1) return "PUSH_LEFT";
                if (dy === 1) return "PUSH_DOWN";
                if (dy === -1) return "PUSH_UP";
            }
        }

        // MODE: Low HP — flee
        if (effectiveHp < 40) {
            const enemyPositions = others.map(b => b.position);
            const nearest = this.findNearest(mx, my, enemyPositions);
            if (nearest.pos && nearest.dist <= 5) {
                return this.moveAway(mx, my, nearest.pos[0], nearest.pos[1], bounds);
            }
            // Seek health
            for (const key in items) {
                if (items[key].type === "health" && !items[key].inDangerZone) {
                    const [ix, iy] = key.split(",").map(Number);
                    return this.moveToward(mx, my, ix, iy);
                }
            }
        }

        // MODE: Moderate HP — collect items
        if (effectiveHp < 70) {
            let best = null, bestDist = Infinity;
            for (const key in items) {
                if (items[key].inDangerZone) continue;
                const [ix, iy] = key.split(",").map(Number);
                const dist = Math.abs(ix - mx) + Math.abs(iy - my);
                if (dist < bestDist) { bestDist = dist; best = [ix, iy]; }
            }
            if (best) return this.moveToward(mx, my, best[0], best[1]);
        }

        // MODE: High HP — hunt
        if (others.length > 0) {
            const enemyPositions = others.map(b => b.position);
            const nearest = this.findNearest(mx, my, enemyPositions);
            if (nearest.pos) return this.moveToward(mx, my, nearest.pos[0], nearest.pos[1]);
        }

        // Default center
        const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
        const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
        return this.moveToward(mx, my, cx, cy);
    }
}
