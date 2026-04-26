# bot_template.py
# Make a copy of this file in the 'bots/' directory and rename it to your bot's name.
# Example: bots/my_cool_bot.py

class Bot:
    """
    This is the template for your bot.
    """
    def __init__(self, bot_id):
        """
        Initialize your bot here. The bot_id is the name of your file.
        You can set up any variables you want to use during the game.
        """
        self.bot_id = bot_id
        self.turn_count = 0

    def take_turn(self, game_state):
        """
        This function is called by the game engine on every turn.

        game_state: A dictionary containing all information about the game.
        
        game_state structure:
        {
            "turn": int,                   # Current turn number
            "arena_size": [width, height], # Grid dimensions
            "arena_bounds": [min_x, max_x, min_y, max_y],  # Current safe zone (shrinks over time)
            "walls": [(x,y), ...],         # Wall positions
            "obstacles": {                 # Obstacles on the map
                "(x,y)": {
                    "type": "rock"|"pit"|"ramp"|"mud"|"ice",
                    "hp": int (rocks only),
                    "direction": "UP"|"DOWN"|"LEFT"|"RIGHT" (ramps only)
                }
            },
            "items": {                     # Collectible items on the map
                "(x,y)": {
                    "type": "speed"|"damage"|"health"|"shield"|"magnet",
                    "in_danger_zone": bool  # True if item is outside safe bounds
                }
            },
            "pulse": {                     # Energy pulse that fires periodically
                "active": bool,
                "radius": float,
                "speed": float,
                "damage": float
            },
            "my_bot": {
                "id": str,
                "position": [x, y],
                "health": int,
                "spirit_bomb": bool,
                "buffs": {"speed": turns_remaining, "damage": turns_remaining, ...},
                "shield_hp": int,         # Shield absorption remaining
                "stunned": bool,          # True if bot can't act this turn
                "items_collected": int
            },
            "other_bots": [
                {
                    "id": str, "position": [x,y], "health": int,
                    "buffs": {...}, "shield_hp": int
                }, ...
            ]
        }
        
        OBSTACLES: rock, pit, ramp, mud, ice — each has different effects.
        ITEMS: speed, damage, health, shield, magnet — collect them by moving onto them.
        PUSH: Push adjacent bots in a direction. Damage varies based on what they hit.
        PULSE: Periodic energy wave from center. Find ways to survive it.
        ZONE: The safe area shrinks. Being outside it is dangerous.

        Returns:
        A string representing your bot's action.
        Possible actions:
        - "MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"
        - "PUSH_UP", "PUSH_DOWN", "PUSH_LEFT", "PUSH_RIGHT"
        - "STAY"
        """
        self.turn_count += 1

        # Your strategy goes here!
        # Use game_state to read the current situation and return an action string.
        # Example: return "MOVE_UP"

        return "STAY"
