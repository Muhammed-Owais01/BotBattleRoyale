// Strategy: Aggressive Hunter
// This bot prioritizes hunting down the weakest enemy bot on the field.
// It calculates the health of all visible opponents, identifies the one
// with the lowest HP, and aggressively moves toward them to push/attack.
// If no bots are nearby, it falls back to collecting items for power-ups.
// Best used in early-to-mid game when opponents are already weakened.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const others = gameState.otherBots;
        const bounds = gameState.arenaBounds;

        // Find the weakest bot
        let weakest = null;
        let lowestHp = Infinity;
        for (const bot of others) {
            if (bot.health < lowestHp) {
                lowestHp = bot.health;
                weakest = bot;
            }
        }

        // If a weak bot is adjacent, push them
        if (weakest) {
            const dx = weakest.position[0] - me.position[0];
            const dy = weakest.position[1] - me.position[1];

            // If adjacent, push
            if (Math.abs(dx) + Math.abs(dy) === 1) {
                if (dx === 1) return "PUSH_RIGHT";
                if (dx === -1) return "PUSH_LEFT";
                if (dy === 1) return "PUSH_DOWN";
                if (dy === -1) return "PUSH_UP";
            }

            // Move toward weakest bot
            if (Math.abs(dx) > Math.abs(dy)) {
                return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            } else if (dy !== 0) {
                return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
            }
        }

        // Fallback: move toward center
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
