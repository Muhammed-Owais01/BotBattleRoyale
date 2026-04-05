// Strategy: Speed Demon
// This bot prioritizes speed boost items above everything else. With a
// speed buff, the bot can move multiple tiles per turn, making it nearly
// impossible to catch or escape from. Once boosted, it aggressively
// chases down enemies. Without speed, it plays conservatively and seeks
// more speed items. Hit-and-run tactics are the core of this strategy.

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
        const hasSpeed = me.buffs && me.buffs.speed > 0;

        // If no speed buff, seek speed items
        if (!hasSpeed) {
            let speedItem = null;
            let speedDist = Infinity;

            for (const key in items) {
                if (items[key].inDangerZone) continue;
                if (items[key].type === "speed") {
                    const [ix, iy] = key.split(",").map(Number);
                    const dist = Math.abs(ix - mx) + Math.abs(iy - my);
                    if (dist < speedDist) {
                        speedDist = dist;
                        speedItem = [ix, iy];
                    }
                }
            }

            if (speedItem) {
                const dx = speedItem[0] - mx;
                const dy = speedItem[1] - my;
                if (Math.abs(dx) > Math.abs(dy)) {
                    return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
                } else if (dy !== 0) {
                    return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
                }
            }

            // No speed items: play safe, move toward center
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

        // Speed buff active: hunt the nearest enemy aggressively
        let nearest = null;
        let nearestDist = Infinity;
        for (const bot of gameState.otherBots) {
            const dist = Math.abs(bot.position[0] - mx) + Math.abs(bot.position[1] - my);
            if (dist < nearestDist) {
                nearestDist = dist;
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

        return "STAY";
    }
}
