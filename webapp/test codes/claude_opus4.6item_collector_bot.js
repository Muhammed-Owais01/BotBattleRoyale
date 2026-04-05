// Strategy: Item Collector
// This bot prioritizes gathering items (health packs, shields, speed boosts, etc.)
// over engaging enemies. It scans the map for the nearest available item and
// moves toward it. The idea is to become overpowered through buffs before
// engaging in any combat. It avoids enemies and danger zones while looting.
// Best used in large arenas where items are plentiful.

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

        // Find the nearest item
        let nearestItem = null;
        let nearestDist = Infinity;

        for (const key in items) {
            const [ix, iy] = key.split(",").map(Number);
            // Skip items in the danger zone
            if (items[key].inDangerZone) continue;
            const dist = Math.abs(ix - me.position[0]) + Math.abs(iy - me.position[1]);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearestItem = [ix, iy];
            }
        }

        // Move toward the nearest item
        if (nearestItem) {
            const dx = nearestItem[0] - me.position[0];
            const dy = nearestItem[1] - me.position[1];
            if (Math.abs(dx) > Math.abs(dy)) {
                return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            } else if (dy !== 0) {
                return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
            }
        }

        // Fallback: stay near center of safe zone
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
