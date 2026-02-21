# bots/bot_wall_hugger.py
"""
The Wall Hugger Bot - Enhanced with obstacle/item awareness.
- Stays near walls for pulse protection
- Picks up nearby items, especially shields
- Avoids obstacles on the way to walls
"""
import math
import random

class Bot:
    def __init__(self, bot_id):
        self.bot_id = bot_id
        self.preferred_wall = None
        self.speed = 1
        self.attack_power = 5
        self.defense = 100

    def take_turn(self, game_state):
        my_bot = game_state["my_bot"]
        my_pos = my_bot["position"]
        walls = game_state["walls"]
        pulse = game_state["pulse"]
        other_bots = game_state["other_bots"]
        items = game_state.get("items", {})
        obstacles = game_state.get("obstacles", {})

        if not walls:
            return "STAY"

        # Push adjacent enemies
        if other_bots:
            for bot in other_bots:
                if self.distance(my_pos, bot["position"]) <= 1.5:
                    dx = bot["position"][0] - my_pos[0]
                    dy = bot["position"][1] - my_pos[1]
                    if abs(dx) > abs(dy):
                        return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
                    else:
                        return "PUSH_DOWN" if dy > 0 else "PUSH_UP"

        # Nearby shield/health items
        for pos_str, item in items.items():
            if item["type"] in ["shield", "health"] and not item.get("in_danger_zone"):
                pos = self._parse_pos(pos_str)
                if pos and self.distance(my_pos, pos) <= 4:
                    return self._safe_move(my_pos, pos, walls, obstacles)

        # Find nearest wall
        nearest_wall = min(walls, key=lambda w: self.distance(my_pos, list(w)))
        wall_dist = self.distance(my_pos, list(nearest_wall))

        if wall_dist > 2:
            return self._safe_move(my_pos, list(nearest_wall), walls, obstacles)
        
        return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

    def _parse_pos(self, pos_str):
        try:
            pos_str = pos_str.strip("()")
            parts = pos_str.split(",")
            return [int(parts[0].strip()), int(parts[1].strip())]
        except:
            return None

    def _safe_move(self, from_pos, to_pos, walls, obstacles):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        
        moves = []
        if abs(dx) > abs(dy):
            if dx > 0: moves.append(("MOVE_RIGHT", from_pos[0]+1, from_pos[1]))
            else: moves.append(("MOVE_LEFT", from_pos[0]-1, from_pos[1]))
        else:
            if dy > 0: moves.append(("MOVE_DOWN", from_pos[0], from_pos[1]+1))
            else: moves.append(("MOVE_UP", from_pos[0], from_pos[1]-1))
        
        for action, nx, ny in moves:
            if (nx, ny) not in walls:
                obs = obstacles.get(str((nx, ny)))
                if obs and obs.get("type") in ["pit", "rock"]:
                    continue
                return action
        
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        return "MOVE_DOWN" if dy > 0 else "MOVE_UP"

    def distance(self, pos1, pos2):
        return math.sqrt((pos1[0] - pos2[0]) ** 2 + (pos1[1] - pos2[1]) ** 2)

    def move_towards(self, from_pos, to_pos):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        return "MOVE_DOWN" if dy > 0 else "MOVE_UP"
