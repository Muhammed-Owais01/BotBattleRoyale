// Strategy: Evasive Runner
// This bot avoids all enemies and threats at all costs. It calculates a
// combined threat vector from all nearby bots, spiders, and creepers,
// then moves in the opposite direction. It never engages in combat,
// relying purely on outlasting opponents through superior positioning.
// Effective in late-game when enemies eliminate each other.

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
        const [mx, my] = me.position;

        let threatX = 0;
        let threatY = 0;

        // Add threat from other bots
        for (const bot of gameState.otherBots) {
            const dx = bot.position[0] - mx;
            const dy = bot.position[1] - my;
            const dist = Math.abs(dx) + Math.abs(dy);
            if (dist <= 5 && dist > 0) {
                threatX += dx / dist;
                threatY += dy / dist;
            }
        }

        // Add threat from spiders
        for (const spider of (gameState.spiders || [])) {
            const dx = spider.position[0] - mx;
            const dy = spider.position[1] - my;
            const dist = Math.abs(dx) + Math.abs(dy);
            if (dist <= 4 && dist > 0) {
                threatX += (dx / dist) * 1.5;
                threatY += (dy / dist) * 1.5;
            }
        }

        // Add threat from creepers
        for (const creeper of (gameState.creepers || [])) {
            const dx = creeper.position[0] - mx;
            const dy = creeper.position[1] - my;
            const dist = Math.abs(dx) + Math.abs(dy);
            if (dist <= 5 && dist > 0) {
                const fWeight = creeper.fuse >= 0 ? 3 : 1;
                threatX += (dx / dist) * fWeight;
                threatY += (dy / dist) * fWeight;
            }
        }

        // If threatened, run away (but stay in bounds)
        if (Math.abs(threatX) > 0.1 || Math.abs(threatY) > 0.1) {
            // Move opposite to threat
            if (Math.abs(threatX) > Math.abs(threatY)) {
                const move = threatX > 0 ? "MOVE_LEFT" : "MOVE_RIGHT";
                const newX = mx + (threatX > 0 ? -1 : 1);
                if (newX >= bounds.minX && newX <= bounds.maxX) return move;
            } else {
                const move = threatY > 0 ? "MOVE_UP" : "MOVE_DOWN";
                const newY = my + (threatY > 0 ? -1 : 1);
                if (newY >= bounds.minY && newY <= bounds.maxY) return move;
            }
        }

        // Default: drift toward center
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
