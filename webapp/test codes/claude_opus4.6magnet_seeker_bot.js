// Strategy: Magnet Seeker
// This bot specifically looks for magnet items, which pull nearby items
// toward the bot, allowing rapid resource collection without moving.
// After obtaining a magnet, it positions itself near clusters of items
// to maximize the magnet's effect. If no magnet is available, it collects
// damage boost items to deal more harm when pushing enemies.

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

        // Count items in a radius around each position to find item clusters
        let bestClusterPos = null;
        let bestClusterCount = 0;

        // First, seek magnet or damage boost items
        let priorityItem = null;
        let priorityDist = Infinity;

        for (const key in items) {
            if (items[key].inDangerZone) continue;
            const [ix, iy] = key.split(",").map(Number);
            const dist = Math.abs(ix - mx) + Math.abs(iy - my);
            const type = items[key].type;

            if ((type === "magnet" || type === "damage") && dist < priorityDist) {
                priorityDist = dist;
                priorityItem = [ix, iy];
            }
        }

        if (priorityItem) {
            const dx = priorityItem[0] - mx;
            const dy = priorityItem[1] - my;
            if (Math.abs(dx) > Math.abs(dy)) {
                return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            } else if (dy !== 0) {
                return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
            }
        }

        // If we have magnet buff, move to highest item density area
        if (me.buffs && me.buffs.magnet > 0) {
            const itemPositions = [];
            for (const key in items) {
                if (!items[key].inDangerZone) {
                    const [ix, iy] = key.split(",").map(Number);
                    itemPositions.push([ix, iy]);
                }
            }

            if (itemPositions.length > 0) {
                // Find centroid of all items
                let sumX = 0, sumY = 0;
                for (const [ix, iy] of itemPositions) {
                    sumX += ix;
                    sumY += iy;
                }
                const avgX = Math.floor(sumX / itemPositions.length);
                const avgY = Math.floor(sumY / itemPositions.length);

                const dx = avgX - mx;
                const dy = avgY - my;
                if (Math.abs(dx) > Math.abs(dy)) {
                    return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
                } else if (dy !== 0) {
                    return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
                }
            }
        }

        // Default: collect any nearby item or go to center
        let nearestItem = null;
        let nearestDist = Infinity;
        for (const key in items) {
            if (items[key].inDangerZone) continue;
            const [ix, iy] = key.split(",").map(Number);
            const dist = Math.abs(ix - mx) + Math.abs(iy - my);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearestItem = [ix, iy];
            }
        }

        if (nearestItem && nearestDist <= 5) {
            const dx = nearestItem[0] - mx;
            const dy = nearestItem[1] - my;
            if (Math.abs(dx) > Math.abs(dy)) {
                return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
            } else if (dy !== 0) {
                return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
            }
        }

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
