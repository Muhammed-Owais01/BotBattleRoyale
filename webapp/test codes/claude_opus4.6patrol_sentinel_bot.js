// Strategy: Patrol Sentinel
// This bot patrols a fixed loop around the safe zone's inner perimeter,
// moving clockwise. It collects items along its path and pushes any enemy
// it encounters during patrol. The predictable path ensures full map
// coverage for item collection, while the constant movement makes it
// harder to pin down. It re-calculates its patrol when the zone shrinks.

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
    constructor(botId) {
        this.botId = botId;
        this.turnCount = 0;
        this.patrolState = 0; // 0=right, 1=down, 2=left, 3=up
    }

    takeTurn(gameState) {
        this.turnCount++;
        const me = gameState.myBot;
        const bounds = gameState.arenaBounds;
        const [mx, my] = me.position;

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

        // Stay in bounds
        if (mx <= bounds.minX) this.patrolState = 0;
        if (mx >= bounds.maxX) this.patrolState = 1;
        if (my >= bounds.maxY) this.patrolState = 2;
        if (my <= bounds.minY) this.patrolState = 3;

        // Patrol clockwise: right -> down -> left -> up
        const margin = 2;
        switch (this.patrolState) {
            case 0: // Move right
                if (mx >= bounds.maxX - margin) { this.patrolState = 1; return "MOVE_DOWN"; }
                return "MOVE_RIGHT";
            case 1: // Move down
                if (my >= bounds.maxY - margin) { this.patrolState = 2; return "MOVE_LEFT"; }
                return "MOVE_DOWN";
            case 2: // Move left
                if (mx <= bounds.minX + margin) { this.patrolState = 3; return "MOVE_UP"; }
                return "MOVE_LEFT";
            case 3: // Move up
                if (my <= bounds.minY + margin) { this.patrolState = 0; return "MOVE_RIGHT"; }
                return "MOVE_UP";
        }

        return "STAY";
    }
}
