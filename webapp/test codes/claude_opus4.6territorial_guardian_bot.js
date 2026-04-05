// Strategy: Territorial Guardian
// This bot claims a quadrant of the safe zone and defends it. It picks
// the quadrant with the fewest enemies at the start and stays there,
// pushing out any bot that enters its territory. It also collects any
// items that spawn within its quadrant. Territorial control reduces the
// number of threats it faces simultaneously.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
        this.myQuadrant = null; // "TL", "TR", "BL", "BR"
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const bounds = gameState.arenaBounds;
        const [mx, my] = me.position;
        const others = gameState.otherBots;

        const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
        const cy = Math.floor((bounds.minY + bounds.maxY) / 2);

        // Pick quadrant with fewest enemies (only once, or when zone shrinks a lot)
        if (!this.myQuadrant || this.turnCount % 50 === 0) {
            const quadCounts = { TL: 0, TR: 0, BL: 0, BR: 0 };
            for (const bot of others) {
                const [bx, by] = bot.position;
                if (bx <= cx && by <= cy) quadCounts.TL++;
                else if (bx > cx && by <= cy) quadCounts.TR++;
                else if (bx <= cx && by > cy) quadCounts.BL++;
                else quadCounts.BR++;
            }
            const sorted = Object.entries(quadCounts).sort((a, b) => a[1] - b[1]);
            this.myQuadrant = sorted[0][0];
        }

        // Determine quadrant center
        let qx, qy;
        switch (this.myQuadrant) {
            case "TL":
                qx = Math.floor((bounds.minX + cx) / 2);
                qy = Math.floor((bounds.minY + cy) / 2);
                break;
            case "TR":
                qx = Math.floor((cx + bounds.maxX) / 2);
                qy = Math.floor((bounds.minY + cy) / 2);
                break;
            case "BL":
                qx = Math.floor((bounds.minX + cx) / 2);
                qy = Math.floor((cy + bounds.maxY) / 2);
                break;
            case "BR":
                qx = Math.floor((cx + bounds.maxX) / 2);
                qy = Math.floor((cy + bounds.maxY) / 2);
                break;
        }

        // Push any enemy that's adjacent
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

        // Move toward quadrant center
        const dx = qx - mx;
        const dy = qy - my;
        if (Math.abs(dx) > Math.abs(dy)) {
            return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
        } else if (dy !== 0) {
            return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
        }

        return "STAY";
    }
}
