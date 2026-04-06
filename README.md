# Bot Battle Royale: Grid Runners 

Welcome to the "Grid Runners" competition! This is a fast-paced AI challenge where you will code the "brain" of a bot to compete against others in a shrinking battle arena.

The goal is simple: be the last bot standing.

  <!-- You can replace this with a real screenshot later -->

## How to Get Started

### 1. Installation

You need Python and the Pygame library installed.

```bash
pip install pygame
```

### 2. Understand the Game

*   **The Arena:** A 2D grid with walls for cover.
*   **The Pulse:** A damaging energy pulse expands from the center of the arena every few seconds. Hide behind a wall to survive it!
*   **Shrinking Walls:** The outer walls of the arena will slowly close in, forcing confrontations.
*   **Pushing:** You can push other bots. Pushing a bot into the pulse or a wall is a great strategy.
*   **Health:** Every bot starts with 100 health. The game ends when only one bot has health remaining.

### 3. Code Your Bot

1.  Make a copy of `bot_template.py` and save it in the `bots/` directory (e.g., `bots/my_awesome_bot.py`). **The filename will be your bot's name in the game.**
2.  Open your new file and start coding inside the `Bot` class.
3.  The only method you need to edit is `take_turn(self, game_state)`.
4.  This function receives a `game_state` dictionary on every turn, which contains all the information you need to make a decision.

#### The `game_state` Dictionary

This dictionary is your bot's eyes and ears. Here's what it contains:

```python
game_state = {
    "turn": 150,
    "arena_size": [50, 40],  # [width, height] in grid units
    "walls": [[x1, y1], [x2, y2], ...],  # List of wall coordinates
    "pulse": {
        "active": True,
        "radius": 10,  # Current radius in grid units
        "speed": 0.5, # Radius increase per turn
        "damage": 10
    },
    "my_bot": {
        "id": "my_awesome_bot",
        "position": [25, 20], # [x, y]
        "health": 80,
    },
    "other_bots": [
        {"id": "bot_random", "position": [10, 15], "health": 100},
        {"id": "bot_aggressive", "position": [40, 30], "health": 90},
    ]
}
```

#### Actions

Your `take_turn` function must return one of the following strings:

*   `"MOVE_UP"`, `"MOVE_DOWN"`, `"MOVE_LEFT"`, `"MOVE_RIGHT"`
*   `"PUSH_UP"`, `"PUSH_DOWN"`, `"PUSH_LEFT"`, `"PUSH_RIGHT"`
*   `"STAY"` (do nothing for one turn)

### 4. Run the Battle!

To see the bots fight, simply run the `main.py` file from your terminal.

```bash
python main.py
```

The game will automatically load all bot files from the `/bots` directory and start the battle.

Good luck, and may the best bot win!
