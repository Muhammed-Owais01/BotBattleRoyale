// Strategy: Creeper Dodger
// This bot focuses entirely on survival by detecting and avoiding creepers.
// Creepers have a fuse timer — when fuse >= 0, they're about to explode.
// This bot calculates safe directions away from active creepers and prioritizes
// escaping blast zones. When no creepers threaten, it moves toward the center.
// Ideal for surviving mid-game chaos when creepers flood the arena.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const creepers = gameState.creepers || [];
        const bounds = gameState.arenaBounds;
        const [mx, my] = me.position;

        // Check for dangerous creepers (fuse >= 0 means counting down)
        let dangerX = 0;
        let dangerY = 0;
        let threatened = false;

        for (const creeper of creepers) {
            if (creeper.fuse >= 0) {
                const cdx = creeper.position[0] - mx;
                const cdy = creeper.position[1] - my;
                const dist = Math.abs(cdx) + Math.abs(cdy);
                if (dist <= 4) {
                    // Run away from this creeper
                    dangerX += cdx;
                    dangerY += cdy;
                    threatened = true;
                }
            }
        }

        // If threatened, move away from danger
        if (threatened) {
            // Move opposite to the aggregate danger direction
            if (Math.abs(dangerX) > Math.abs(dangerY)) {
                return dangerX > 0 ? "MOVE_LEFT" : "MOVE_RIGHT";
            } else {
                return dangerY > 0 ? "MOVE_UP" : "MOVE_DOWN";
            }
        }

        // Also avoid idle creepers that are close
        for (const creeper of creepers) {
            const cdx = creeper.position[0] - mx;
            const cdy = creeper.position[1] - my;
            const dist = Math.abs(cdx) + Math.abs(cdy);
            if (dist <= 2) {
                if (Math.abs(cdx) > Math.abs(cdy)) {
                    return cdx > 0 ? "MOVE_LEFT" : "MOVE_RIGHT";
                } else {
                    return cdy > 0 ? "MOVE_UP" : "MOVE_DOWN";
                }
            }
        }

        // Default: move toward center of safe zone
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
