// Strategy: Crowd Avoider
// This bot runs away from wherever the highest concentration of bots is.
// It calculates the center of mass of all other bots and moves in the
// exact opposite direction, always maintaining maximum distance from the
// crowd. It only engages isolated enemies. This strategy avoids chaotic
// multi-bot fights where damage is unpredictable and often fatal.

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
        const others = gameState.otherBots;

        if (others.length === 0) return "STAY";

        let sumX = 0, sumY = 0;
        for (const bot of others) {
            sumX += bot.position[0];
            sumY += bot.position[1];
        }
        const comX = sumX / others.length;
        const comY = sumY / others.length;

        // Push adjacent isolated enemies
        for (const bot of others) {
            const dx = bot.position[0] - mx;
            const dy = bot.position[1] - my;
            if (Math.abs(dx) + Math.abs(dy) === 1) {
                if (dx === 1) return "PUSH_RIGHT";
                if (dx === -1) return "PUSH_LEFT";
                if (dy === 1) return "PUSH_DOWN";
                if (dy === -1) return "PUSH_UP";
            }
        }

        // Move away from crowd center
        const moves = [
            { action: "MOVE_RIGHT", nx: mx + 1, ny: my },
            { action: "MOVE_LEFT", nx: mx - 1, ny: my },
            { action: "MOVE_DOWN", nx: mx, ny: my + 1 },
            { action: "MOVE_UP", nx: mx, ny: my - 1 }
        ];

        const safeMoves = moves.filter(m =>
            m.nx >= bounds.minX && m.nx <= bounds.maxX &&
            m.ny >= bounds.minY && m.ny <= bounds.maxY
        );

        if (safeMoves.length > 0) {
            safeMoves.sort((a, b) => {
                const da = Math.abs(a.nx - comX) + Math.abs(a.ny - comY);
                const db = Math.abs(b.nx - comX) + Math.abs(b.ny - comY);
                return db - da;
            });
            return safeMoves[0].action;
        }

        return "STAY";
    }
}
