// Strategy: Pulse Surfer
// This bot tracks the periodic pulse wave that radiates from the center
// of the arena. When a pulse is active, it moves away from the center
// to avoid taking pulse damage. When the pulse is inactive, it rushes
// back to center for the best positioning. It "surfs" the pulse wave,
// moving in and out like a tide. Requires good timing awareness.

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
        const pulse = gameState.pulse;
        const [mx, my] = me.position;

        const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
        const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
        const distToCenter = Math.abs(mx - cx) + Math.abs(my - cy);

        // If pulse is active, move away from center (outside pulse radius)
        if (pulse && pulse.active) {
            if (distToCenter <= pulse.radius + 1) {
                // Move away from center
                const dx = mx - cx;
                const dy = my - cy;
                if (Math.abs(dx) >= Math.abs(dy)) {
                    const move = dx >= 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
                    const newX = mx + (dx >= 0 ? 1 : -1);
                    if (newX >= bounds.minX && newX <= bounds.maxX) return move;
                }
                const move = dy >= 0 ? "MOVE_DOWN" : "MOVE_UP";
                const newY = my + (dy >= 0 ? 1 : -1);
                if (newY >= bounds.minY && newY <= bounds.maxY) return move;
            }
            return "STAY";
        }

        // Pulse not active — rush to center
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
