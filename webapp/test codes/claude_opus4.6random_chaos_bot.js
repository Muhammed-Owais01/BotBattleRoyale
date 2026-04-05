// Strategy: Random Chaos
// This bot makes random moves each turn, making it completely unpredictable
// to opponents. While it won't win through strategy, its randomness makes
// it impossible for smarter bots to predict or counter. It includes a
// slight bias toward staying within the safe zone to avoid zone damage.
// Useful as a wildcard disruptor or baseline comparison bot.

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

        const allMoves = ["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT", "STAY"];
        const pushMoves = ["PUSH_UP", "PUSH_DOWN", "PUSH_LEFT", "PUSH_RIGHT"];

        // Filter out moves that would take us out of bounds
        const safeMoves = allMoves.filter(move => {
            let nx = mx, ny = my;
            if (move === "MOVE_UP") ny -= 1;
            if (move === "MOVE_DOWN") ny += 1;
            if (move === "MOVE_LEFT") nx -= 1;
            if (move === "MOVE_RIGHT") nx += 1;
            if (move === "STAY") return true;
            return nx >= bounds.minX && nx <= bounds.maxX && ny >= bounds.minY && ny <= bounds.maxY;
        });

        // Small chance to push if someone is adjacent
        const others = gameState.otherBots;
        for (const bot of others) {
            const bx = bot.position[0] - mx;
            const by = bot.position[1] - my;
            if (Math.abs(bx) + Math.abs(by) === 1 && Math.random() < 0.4) {
                if (bx === 1) return "PUSH_RIGHT";
                if (bx === -1) return "PUSH_LEFT";
                if (by === 1) return "PUSH_DOWN";
                if (by === -1) return "PUSH_UP";
            }
        }

        // Pick a random safe move
        return safeMoves[Math.floor(Math.random() * safeMoves.length)];
    }
}
