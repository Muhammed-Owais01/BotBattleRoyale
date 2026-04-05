// Strategy: Spider Slayer
// This bot targets spiders (melee enemies) as a priority. Spiders give XP
// when killed, so this bot farms them for levels and power. It identifies
// the nearest spider, moves toward it, and pushes it when adjacent.
// After clearing nearby spiders, it resumes collecting items.
// Great for leveling up quickly to gain stat advantages.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const spiders = gameState.spiders || [];
        const bounds = gameState.arenaBounds;
        const [mx, my] = me.position;

        // Find nearest spider
        let nearestSpider = null;
        let nearestDist = Infinity;
        for (const spider of spiders) {
            const dist = Math.abs(spider.position[0] - mx) + Math.abs(spider.position[1] - my);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearestSpider = spider;
            }
        }

        if (nearestSpider) {
            const sdx = nearestSpider.position[0] - mx;
            const sdy = nearestSpider.position[1] - my;

            // If adjacent to spider, push it
            if (Math.abs(sdx) + Math.abs(sdy) === 1) {
                if (sdx === 1) return "PUSH_RIGHT";
                if (sdx === -1) return "PUSH_LEFT";
                if (sdy === 1) return "PUSH_DOWN";
                if (sdy === -1) return "PUSH_UP";
            }

            // Move toward the spider
            if (Math.abs(sdx) > Math.abs(sdy)) {
                return sdx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            } else if (sdy !== 0) {
                return sdy > 0 ? "MOVE_DOWN" : "MOVE_UP";
            }
        }

        // Fallback: move toward center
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
