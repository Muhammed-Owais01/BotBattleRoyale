// Strategy: Last Man Standing
// This bot plays ultra-conservatively, focusing 100% on survival. It avoids
// all enemies, stays deep inside the safe zone, and only collects health
// items. It never pushes or attacks — instead relying on zone damage, creepers,
// spiders, and other bots to eliminate opponents. The goal is to be the last
// bot alive by never taking unnecessary risks. Pure passive survival.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const bounds = gameState.arenaBounds;
        const items = gameState.items;
        const [mx, my] = me.position;

        const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
        const cy = Math.floor((bounds.minY + bounds.maxY) / 2);

        // Emergency: get into safe zone
        if (mx < bounds.minX || mx > bounds.maxX || my < bounds.minY || my > bounds.maxY) {
            const dx = cx - mx;
            const dy = cy - my;
            if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
        }

        // Build danger map from enemies
        const others = gameState.otherBots;
        const spiders = gameState.spiders || [];
        const creepers = gameState.creepers || [];
        const allThreats = [
            ...others.map(b => b.position),
            ...spiders.map(s => s.position),
            ...creepers.map(c => c.position)
        ];

        // Evaluate each possible move for safety
        const moves = [
            { action: "MOVE_RIGHT", nx: mx + 1, ny: my },
            { action: "MOVE_LEFT", nx: mx - 1, ny: my },
            { action: "MOVE_DOWN", nx: mx, ny: my + 1 },
            { action: "MOVE_UP", nx: mx, ny: my - 1 },
            { action: "STAY", nx: mx, ny: my }
        ];

        const scored = moves
            .filter(m => m.nx >= bounds.minX && m.nx <= bounds.maxX &&
                         m.ny >= bounds.minY && m.ny <= bounds.maxY)
            .map(m => {
                let minThreatDist = Infinity;
                for (const t of allThreats) {
                    const d = Math.abs(m.nx - t[0]) + Math.abs(m.ny - t[1]);
                    if (d < minThreatDist) minThreatDist = d;
                }
                const centerDist = Math.abs(m.nx - cx) + Math.abs(m.ny - cy);
                // Score: maximize distance from threats, minimize distance from center
                return { ...m, score: minThreatDist * 3 - centerDist };
            });

        // Seek health items if hurt
        if (me.health < 70) {
            for (const key in items) {
                if (items[key].type === "health" && !items[key].inDangerZone) {
                    const [ix, iy] = key.split(",").map(Number);
                    const dist = Math.abs(ix - mx) + Math.abs(iy - my);
                    if (dist <= 8) {
                        const dx = ix - mx;
                        const dy = iy - my;
                        if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
                        if (dy !== 0) return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
                    }
                }
            }
        }

        // Pick the safest move
        if (scored.length > 0) {
            scored.sort((a, b) => b.score - a.score);
            return scored[0].action;
        }

        return "STAY";
    }
}
