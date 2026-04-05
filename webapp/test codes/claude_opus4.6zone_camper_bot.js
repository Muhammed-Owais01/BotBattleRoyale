// Strategy: Zone Camper
// This bot calculates the exact center of the shrinking safe zone and
// moves there as early as possible, then stays put. The idea is that
// by occupying the center, the bot never takes zone damage and forces
// other bots to come to it. It only moves when the zone shrinks enough
// to shift the center. Minimal movement = minimal risk.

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

        const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
        const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
        const dx = cx - mx;
        const dy = cy - my;

        // If we're already at center, push any adjacent enemy away
        if (dx === 0 && dy === 0) {
            const others = gameState.otherBots;
            for (const bot of others) {
                const bx = bot.position[0] - mx;
                const by = bot.position[1] - my;
                if (Math.abs(bx) + Math.abs(by) === 1) {
                    if (bx === 1) return "PUSH_RIGHT";
                    if (bx === -1) return "PUSH_LEFT";
                    if (by === 1) return "PUSH_DOWN";
                    if (by === -1) return "PUSH_UP";
                }
            }
            return "STAY";
        }

        // Move toward center
        if (Math.abs(dx) > Math.abs(dy)) {
            return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
        } else if (dy !== 0) {
            return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
        }

        return "STAY";
    }
}
