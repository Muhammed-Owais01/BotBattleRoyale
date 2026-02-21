# bots/bot_hunter.py
"""
The Hunter Bot - Enhanced with obstacle/item awareness.
- Picks the weakest target and chases it down relentlessly
- Tries to push enemies into pits, rocks, and walls
- Grabs damage buffs on the way to boost kill potential
"""
import math
import random

class Bot:
    def __init__(self, bot_id):
        self.bot_id = bot_id
        self.target = None
        self.speed = 1
        self.attack_power = 5
        self.defense = 100

    def take_turn(self, game_state):
        my_bot = game_state["my_bot"]
        my_pos = my_bot["position"]
        my_buffs = my_bot.get("buffs", {})
        other_bots = game_state["other_bots"]
        walls = game_state["walls"]
        items = game_state.get("items", {})
        obstacles = game_state.get("obstacles", {})
        pulse = game_state["pulse"]

        if not other_bots:
            return "STAY"

        # If a damage item is adjacent, grab it first
        for pos_str, item in items.items():
            if item["type"] == "damage":
                pos = self._parse_pos(pos_str)
                if pos and self.distance(my_pos, pos) <= 2:
                    return self._move_towards(my_pos, pos)

        # Target weakest bot
        target = min(other_bots, key=lambda b: b["health"])
        target_pos = target["position"]
        dx = target_pos[0] - my_pos[0]
        dy = target_pos[1] - my_pos[1]
        dist = math.sqrt(dx**2 + dy**2)

        # Adjacent: push (try to push into hazard)
        if dist <= 1.5:
            # Check if pushing would send them into a pit or wall
            push_dx = 1 if dx > 0 else -1 if dx < 0 else 0
            push_dy = 1 if dy > 0 else -1 if dy < 0 else 0
            push_dest = (target_pos[0] + push_dx, target_pos[1] + push_dy)
            
            # Always push - more damage if target hits hazard
            if abs(dx) > abs(dy):
                return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
            else:
                return "PUSH_DOWN" if dy > 0 else "PUSH_UP"
        
        # Move towards target avoiding obstacles
        return self._safe_move_towards(my_pos, target_pos, walls, obstacles)

    def _parse_pos(self, pos_str):
        try:
            pos_str = pos_str.strip("()")
            parts = pos_str.split(",")
            return [int(parts[0].strip()), int(parts[1].strip())]
        except:
            return None

    def _move_towards(self, from_pos, to_pos):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        return "MOVE_DOWN" if dy > 0 else "MOVE_UP"

    def _safe_move_towards(self, from_pos, to_pos, walls, obstacles):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        
        moves = []
        if abs(dx) > abs(dy):
            if dx > 0: moves.append(("MOVE_RIGHT", from_pos[0] + 1, from_pos[1]))
            else: moves.append(("MOVE_LEFT", from_pos[0] - 1, from_pos[1]))
            if dy > 0: moves.append(("MOVE_DOWN", from_pos[0], from_pos[1] + 1))
            elif dy < 0: moves.append(("MOVE_UP", from_pos[0], from_pos[1] - 1))
        else:
            if dy > 0: moves.append(("MOVE_DOWN", from_pos[0], from_pos[1] + 1))
            elif dy < 0: moves.append(("MOVE_UP", from_pos[0], from_pos[1] - 1))
            if dx > 0: moves.append(("MOVE_RIGHT", from_pos[0] + 1, from_pos[1]))
            elif dx < 0: moves.append(("MOVE_LEFT", from_pos[0] - 1, from_pos[1]))
        
        for action, nx, ny in moves:
            if (nx, ny) not in walls:
                obs = obstacles.get(str((nx, ny)))
                if obs and obs.get("type") in ["pit", "rock"]:
                    continue
                return action
        
        # Fallback
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        return "MOVE_DOWN" if dy > 0 else "MOVE_UP"

    def distance(self, pos1, pos2):
        return abs(pos1[0] - pos2[0]) + abs(pos1[1] - pos2[1])
