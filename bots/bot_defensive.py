# bots/bot_defensive.py
"""
The Defensive Bot - Enhanced with item/obstacle awareness.
- Hides behind walls during pulse
- Stays near center
- Avoids enemies and obstacles (pits, mud)
- Collects health/shield items when safe
"""
import math

class Bot:
    def __init__(self, bot_id):
        self.bot_id = bot_id
        self.speed = 1
        self.attack_power = 5
        self.defense = 100

    def take_turn(self, game_state):
        my_bot = game_state["my_bot"]
        my_pos = my_bot["position"]
        walls = game_state["walls"]
        pulse = game_state["pulse"]
        other_bots = game_state["other_bots"]
        arena_size = game_state["arena_size"]
        items = game_state.get("items", {})
        obstacles = game_state.get("obstacles", {})
        center = [arena_size[0] / 2, arena_size[1] / 2]

        # Pulse active: find wall cover
        if pulse["active"]:
            if walls:
                nearest_wall = min(walls, key=lambda w: self.distance(my_pos, list(w)))
                return self.safe_move_towards(my_pos, list(nearest_wall), walls, obstacles)
        
        # Avoid enemies
        if other_bots:
            closest_enemy = min(other_bots, key=lambda b: self.distance(my_pos, b["position"]))
            if self.distance(my_pos, closest_enemy["position"]) < 5:
                return self.move_away_from(my_pos, closest_enemy["position"])
        
        # Grab nearby health/shield items
        target = self._find_safe_item(my_pos, items, obstacles)
        if target:
            return self.safe_move_towards(my_pos, target, walls, obstacles)
        
        return self.safe_move_towards(my_pos, center, walls, obstacles)

    def _find_safe_item(self, my_pos, items, obstacles):
        for pos_str, item in items.items():
            if item["type"] in ["health", "shield"] and not item.get("in_danger_zone"):
                pos = self._parse_pos(pos_str)
                if pos and self.distance(my_pos, pos) < 10:
                    return pos
        return None

    def _parse_pos(self, pos_str):
        try:
            pos_str = pos_str.strip("()")
            parts = pos_str.split(",")
            return [int(parts[0].strip()), int(parts[1].strip())]
        except:
            return None

    def distance(self, pos1, pos2):
        return math.sqrt((pos1[0] - pos2[0]) ** 2 + (pos1[1] - pos2[1]) ** 2)

    def safe_move_towards(self, from_pos, to_pos, walls, obstacles):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        
        # Try primary dir, avoid pits/mud
        moves = []
        if abs(dx) > abs(dy):
            moves.append(("MOVE_RIGHT" if dx > 0 else "MOVE_LEFT", 
                          from_pos[0] + (1 if dx > 0 else -1), from_pos[1]))
            if dy != 0:
                moves.append(("MOVE_DOWN" if dy > 0 else "MOVE_UP",
                              from_pos[0], from_pos[1] + (1 if dy > 0 else -1)))
        else:
            moves.append(("MOVE_DOWN" if dy > 0 else "MOVE_UP",
                          from_pos[0], from_pos[1] + (1 if dy > 0 else -1)))
            if dx != 0:
                moves.append(("MOVE_RIGHT" if dx > 0 else "MOVE_LEFT",
                              from_pos[0] + (1 if dx > 0 else -1), from_pos[1]))
        
        for action, nx, ny in moves:
            if (nx, ny) not in walls:
                obs = obstacles.get(str((nx, ny)))
                if obs and obs.get("type") in ["pit", "mud", "rock"]:
                    continue
                return action
        
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        return "MOVE_DOWN" if dy > 0 else "MOVE_UP"
    
    def move_away_from(self, from_pos, away_pos):
        dx = away_pos[0] - from_pos[0]
        dy = away_pos[1] - from_pos[1]
        if abs(dx) > abs(dy):
            return "MOVE_LEFT" if dx > 0 else "MOVE_RIGHT"
        return "MOVE_UP" if dy > 0 else "MOVE_DOWN"
