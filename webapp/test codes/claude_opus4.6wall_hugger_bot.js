// Strategy: Wall Hugger
// This bot stays close to the walls of the safe zone boundary, using them
// as natural cover so enemies can only approach from limited directions.
// It moves along the perimeter of the safe zone, always keeping one side
// protected. When the zone shrinks, it adjusts inward to stay within bounds.
// Great for defensive play and avoiding being flanked by multiple bots.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
        this.preferredWall = "top"; // cycles: top, right, bottom, left
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const bounds = gameState.arenaBounds;
        const [mx, my] = me.position;

        // Check if we're outside safe zone — get back inside first
        if (mx < bounds.minX) return "MOVE_RIGHT";
        if (mx > bounds.maxX) return "MOVE_LEFT";
        if (my < bounds.minY) return "MOVE_DOWN";
        if (my > bounds.maxY) return "MOVE_UP";

        // Target: stay 1 tile inside whichever wall we prefer
        let tx, ty;
        switch (this.preferredWall) {
            case "top":
                tx = Math.floor((bounds.minX + bounds.maxX) / 2);
                ty = bounds.minY + 1;
                break;
            case "right":
                tx = bounds.maxX - 1;
                ty = Math.floor((bounds.minY + bounds.maxY) / 2);
                break;
            case "bottom":
                tx = Math.floor((bounds.minX + bounds.maxX) / 2);
                ty = bounds.maxY - 1;
                break;
            case "left":
                tx = bounds.minX + 1;
                ty = Math.floor((bounds.minY + bounds.maxY) / 2);
                break;
        }

        const dx = tx - mx;
        const dy = ty - my;

        // If we've reached the wall, rotate to next wall
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) {
            const walls = ["top", "right", "bottom", "left"];
            const idx = walls.indexOf(this.preferredWall);
            this.preferredWall = walls[(idx + 1) % 4];
        }

        if (Math.abs(dx) > Math.abs(dy)) {
            return dx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
        } else if (dy !== 0) {
            return dy > 0 ? "MOVE_DOWN" : "MOVE_UP";
        }

        return "STAY";
    }
}
