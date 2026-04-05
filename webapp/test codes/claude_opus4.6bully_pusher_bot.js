// Strategy: Bully Pusher
// This bot's entire strategy revolves around pushing. It constantly moves
// toward the nearest enemy and pushes them every chance it gets, ideally
// into walls, obstacles, pits, or out of the safe zone. It prioritizes
// enemies near the edge of the safe zone where a single push can send
// them into danger zone damage. Pure aggression through displacement.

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
        const others = gameState.otherBots;

        // Find the best push target: enemy closest to zone edge
        let bestTarget = null;
        let bestScore = -Infinity;

        for (const bot of others) {
            const [bx, by] = bot.position;
            const dist = Math.abs(bx - mx) + Math.abs(by - my);
            // Score: how close to edge (lower = closer to edge = better target)
            const edgeDist = Math.min(
                bx - bounds.minX, bounds.maxX - bx,
                by - bounds.minY, bounds.maxY - by
            );
            const score = (10 - edgeDist) + (10 - dist); // prefer close enemies near edge
            if (score > bestScore) {
                bestScore = score;
                bestTarget = bot;
            }
        }

        if (bestTarget) {
            const dx = bestTarget.position[0] - mx;
            const dy = bestTarget.position[1] - my;

            // If adjacent, push!
            if (Math.abs(dx) + Math.abs(dy) === 1) {
                if (dx === 1) return "PUSH_RIGHT";
                if (dx === -1) return "PUSH_LEFT";
                if (dy === 1) return "PUSH_DOWN";
                if (dy === -1) return "PUSH_UP";
            }

            // Move toward target
            if (Math.abs(dx) > Math.abs(dy)) {
                return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            } else if (dy !== 0) {
                return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
            }
        }

        // No enemies: go to center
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
