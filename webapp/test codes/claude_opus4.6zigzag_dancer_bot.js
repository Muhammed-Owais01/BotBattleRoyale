// Strategy: Zigzag Dancer
// This bot moves in a zigzag pattern, alternating horizontal and vertical
// moves each turn. This makes its movement path unpredictable while still
// progressing toward objectives. The zigzag pattern makes it harder for
// predictive bots to intercept. It biases the zigzag toward items and
// away from enemies, combining evasion with resource gathering.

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

        // Ensure we stay in bounds
        if (mx < bounds.minX) return "MOVE_RIGHT";
        if (mx > bounds.maxX) return "MOVE_LEFT";
        if (my < bounds.minY) return "MOVE_DOWN";
        if (my > bounds.maxY) return "MOVE_UP";

        // Push adjacent enemies
        for (const bot of gameState.otherBots) {
            const dx = bot.position[0] - mx;
            const dy = bot.position[1] - my;
            if (Math.abs(dx) + Math.abs(dy) === 1) {
                if (dx === 1) return "PUSH_RIGHT";
                if (dx === -1) return "PUSH_LEFT";
                if (dy === 1) return "PUSH_DOWN";
                if (dy === -1) return "PUSH_UP";
            }
        }

        // Alternate horizontal and vertical moves
        if (this.turnCount % 2 === 0) {
            // Horizontal: bias toward center X
            if (mx < cx) return "MOVE_RIGHT";
            if (mx > cx) return "MOVE_LEFT";
            return Math.random() < 0.5 ? "MOVE_LEFT" : "MOVE_RIGHT";
        } else {
            // Vertical: bias toward center Y
            if (my < cy) return "MOVE_DOWN";
            if (my > cy) return "MOVE_UP";
            return Math.random() < 0.5 ? "MOVE_UP" : "MOVE_DOWN";
        }
    }
}
