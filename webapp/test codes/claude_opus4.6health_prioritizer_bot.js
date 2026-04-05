// Strategy: Health Prioritizer
// This bot's top priority is always maintaining high health. When health
// drops below 60%, it actively seeks health items. When above 60%, it
// plays normally by moving toward center. It also avoids fights when
// health is low, retreating from nearby enemies instead of engaging.
// A conservative survival-first approach that outlasts reckless bots.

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

        const healthThreshold = 60;
        const isLowHealth = me.health < healthThreshold;

        // If low health, find nearest health item
        if (isLowHealth) {
            let nearestHealth = null;
            let nearestDist = Infinity;

            for (const key in items) {
                if (items[key].type === "health" && !items[key].inDangerZone) {
                    const [ix, iy] = key.split(",").map(Number);
                    const dist = Math.abs(ix - mx) + Math.abs(iy - my);
                    if (dist < nearestDist) {
                        nearestDist = dist;
                        nearestHealth = [ix, iy];
                    }
                }
            }

            if (nearestHealth) {
                const dx = nearestHealth[0] - mx;
                const dy = nearestHealth[1] - my;
                if (Math.abs(dx) > Math.abs(dy)) {
                    return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
                } else if (dy !== 0) {
                    return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
                }
            }

            // Low health & no health item — flee from nearest enemy
            let nearestEnemy = null;
            let enemyDist = Infinity;
            for (const bot of gameState.otherBots) {
                const dist = Math.abs(bot.position[0] - mx) + Math.abs(bot.position[1] - my);
                if (dist < enemyDist) {
                    enemyDist = dist;
                    nearestEnemy = bot;
                }
            }

            if (nearestEnemy && enemyDist <= 4) {
                const edx = nearestEnemy.position[0] - mx;
                const edy = nearestEnemy.position[1] - my;
                if (Math.abs(edx) > Math.abs(edy)) {
                    return edx > 0 ? "MOVE_LEFT" : "MOVE_RIGHT";
                } else {
                    return edy > 0 ? "MOVE_UP" : "MOVE_DOWN";
                }
            }
        }

        // Default: move toward center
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
