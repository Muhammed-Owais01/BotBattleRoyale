// Strategy: Flanker
// This bot tries to approach enemies from behind or the side, never head-on.
// It calculates the direction each enemy is moving (based on their position
// relative to the center) and circles around to attack from the opposite side.
// This minimizes the chance of direct confrontation and maximizes surprise.
// Best against predictable bots that always move toward center.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
        this.lastEnemyPositions = {};
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const bounds = gameState.arenaBounds;
        const [mx, my] = me.position;
        const others = gameState.otherBots;

        const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
        const cy = Math.floor((bounds.minY + bounds.maxY) / 2);

        // Find nearest enemy
        let nearest = null;
        let nearestDist = Infinity;
        for (const bot of others) {
            const dist = Math.abs(bot.position[0] - mx) + Math.abs(bot.position[1] - my);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearest = bot;
            }
        }

        if (nearest) {
            const [ex, ey] = nearest.position;

            // If adjacent, push
            if (nearestDist === 1) {
                const dx = ex - mx;
                const dy = ey - my;
                if (dx === 1) return "PUSH_RIGHT";
                if (dx === -1) return "PUSH_LEFT";
                if (dy === 1) return "PUSH_DOWN";
                if (dy === -1) return "PUSH_UP";
            }

            // Flank: instead of going directly to enemy, circle around
            // Move perpendicular to the line between us and them
            const dx = ex - mx;
            const dy = ey - my;

            if (nearestDist > 3) {
                // Far away: approach but offset perpendicular
                if (Math.abs(dy) > Math.abs(dx)) {
                    // Move horizontally first (perpendicular to vertical gap)
                    const offset = (this.turnCount % 2 === 0) ? 1 : -1;
                    const newX = mx + offset;
                    if (newX >= bounds.minX && newX <= bounds.maxX) {
                        return offset > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
                    }
                } else {
                    const offset = (this.turnCount % 2 === 0) ? 1 : -1;
                    const newY = my + offset;
                    if (newY >= bounds.minY && newY <= bounds.maxY) {
                        return offset > 0 ? "MOVE_DOWN" : "MOVE_UP";
                    }
                }
            }

            // Close enough: approach directly
            if (Math.abs(dx) > Math.abs(dy)) {
                return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            } else if (dy !== 0) {
                return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
            }
        }

        // Default: move toward center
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
