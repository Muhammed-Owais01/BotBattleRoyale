# bots/bot_random.py
"""
The Random Bot - Pure chaos.
- Randomly moves or pushes each turn
- Will accidentally pick up items sometimes
- No strategy, just vibes
"""
import random

class Bot:
    def __init__(self, bot_id):
        self.bot_id = bot_id
        self.speed = 1
        self.attack_power = 5
        self.defense = 100

    def take_turn(self, game_state):
        """This bot is very simple. It just chooses a random action every turn."""
        # 50% chance to move, 50% chance to push
        if random.random() < 0.5:
            actions = ["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"]
        else:
            actions = ["PUSH_UP", "PUSH_DOWN", "PUSH_LEFT", "PUSH_RIGHT"]
        return random.choice(actions)
