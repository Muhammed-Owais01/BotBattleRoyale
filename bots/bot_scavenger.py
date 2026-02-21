# bots/bot_scavenger.py
"""
The Scavenger Bot - Item collector extraordinaire.
- Primary goal: collect as many items as possible
- Prioritizes safe items first, only risks danger zone when buffed or healthy
- Avoids combat entirely - runs from all enemies
- Uses speed buffs to grab multiple items quickly
- Very efficient pathing to nearest items
"""
import math
import random

class Bot:
    def __init__(self, bot_id):
        self.bot_id = bot_id
        self.speed = 1
        self.attack_power = 5
        self.defense = 100
        self.last_pos = None
        self.stuck_count = 0

    def take_turn(self, game_state):
        my_bot = game_state["my_bot"]
        my_pos = my_bot["position"]
        my_health = my_bot["health"]
        my_buffs = my_bot.get("buffs", {})
        other_bots = game_state["other_bots"]
        items = game_state.get("items", {})
        obstacles = game_state.get("obstacles", {})
        walls = game_state["walls"]
        arena_size = game_state["arena_size"]
        arena_bounds = game_state.get("arena_bounds", [0, arena_size[0], 0, arena_size[1]])
        pulse = game_state["pulse"]

        # Anti-stuck
        if self.last_pos == my_pos:
            self.stuck_count += 1
        else:
            self.stuck_count = 0
        self.last_pos = list(my_pos)
        if self.stuck_count > 4:
            self.stuck_count = 0
            return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

        # PRIORITY 1: Flee from adjacent enemies (always!)
        if other_bots:
            for bot in other_bots:
                dist = self.distance(my_pos, bot["position"])
                if dist <= 2:
                    return self.move_away(my_pos, bot["position"], walls, obstacles)

        # PRIORITY 2: Stay in safe zone
        if not self.is_in_bounds(my_pos, arena_bounds):
            center = [arena_size[0] / 2, arena_size[1] / 2]
            return self.safe_move_towards(my_pos, center, walls, obstacles)

        # PRIORITY 3: Collect items! Prioritize by safety then value
        safe_items = []
        danger_items = []
        
        for pos_str, item in items.items():
            pos = self.parse_pos(pos_str)
            if pos is None:
                continue
            dist = self.distance(my_pos, pos)
            
            # Value scoring: health > shield > speed > magnet > damage (scavenger preference)
            value = {"health": 5, "shield": 4, "speed": 3, "magnet": 2, "damage": 1}.get(item["type"], 0)
            
            if item.get("in_danger_zone"):
                danger_items.append((pos, item, dist, value))
            else:
                safe_items.append((pos, item, dist, value))

        # Always prefer safe items - sort by value/distance ratio
        if safe_items:
            safe_items.sort(key=lambda x: -x[3] / max(1, x[2]))
            target = safe_items[0][0]
            return self.safe_move_towards(my_pos, target, walls, obstacles)

        # Only go for danger items if healthy (>60 HP) and has speed buff
        if danger_items and (my_health > 60 or "speed" in my_buffs):
            danger_items.sort(key=lambda x: -x[3] / max(1, x[2]))
            target = danger_items[0][0]
            return self.safe_move_towards(my_pos, target, walls, obstacles)

        # PRIORITY 4: No items available - stay near center and avoid enemies
        center = [arena_size[0] / 2, arena_size[1] / 2]
        
        # If enemies nearby, find the safest spot
        if other_bots:
            # Move away from nearest enemy while staying near center
            nearest = min(other_bots, key=lambda b: self.distance(my_pos, b["position"]))
            if self.distance(my_pos, nearest["position"]) < 8:
                return self.move_away(my_pos, nearest["position"], walls, obstacles)
        
        # Wander near center
        if self.distance(my_pos, center) > 10:
            return self.safe_move_towards(my_pos, center, walls, obstacles)
        
        return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

    def parse_pos(self, pos_str):
        try:
            pos_str = pos_str.strip("()")
            parts = pos_str.split(",")
            return [int(parts[0].strip()), int(parts[1].strip())]
        except:
            return None

    def distance(self, pos1, pos2):
        return abs(pos1[0] - pos2[0]) + abs(pos1[1] - pos2[1])

    def is_in_bounds(self, pos, bounds):
        return bounds[0] <= pos[0] < bounds[1] and bounds[2] <= pos[1] < bounds[3]

    def is_safe_tile(self, x, y, walls, obstacles):
        """Check if a tile is safe to step on"""
        if (x, y) in walls:
            return False
        obs_key = str((x, y))
        if obs_key in obstacles:
            obs_type = obstacles[obs_key].get("type", "")
            if obs_type in ["pit", "rock"]:  # Scavenger avoids pits and rocks
                return False
        return True

    def safe_move_towards(self, from_pos, to_pos, walls, obstacles):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        
        # Try primary direction first, then secondary
        moves = []
        if abs(dx) >= abs(dy):
            if dx > 0: moves.append("MOVE_RIGHT")
            elif dx < 0: moves.append("MOVE_LEFT")
            if dy > 0: moves.append("MOVE_DOWN")
            elif dy < 0: moves.append("MOVE_UP")
        else:
            if dy > 0: moves.append("MOVE_DOWN")
            elif dy < 0: moves.append("MOVE_UP")
            if dx > 0: moves.append("MOVE_RIGHT")
            elif dx < 0: moves.append("MOVE_LEFT")
        
        dir_map = {"MOVE_UP": (0, -1), "MOVE_DOWN": (0, 1), 
                   "MOVE_LEFT": (-1, 0), "MOVE_RIGHT": (1, 0)}
        
        for move in moves:
            ddx, ddy = dir_map[move]
            nx, ny = from_pos[0] + ddx, from_pos[1] + ddy
            if self.is_safe_tile(nx, ny, walls, obstacles):
                return move
        
        # All preferred directions blocked, try any safe direction
        for move, (ddx, ddy) in dir_map.items():
            nx, ny = from_pos[0] + ddx, from_pos[1] + ddy
            if self.is_safe_tile(nx, ny, walls, obstacles):
                return move
        
        return "STAY"

    def move_away(self, from_pos, away_pos, walls, obstacles):
        dx = away_pos[0] - from_pos[0]
        dy = away_pos[1] - from_pos[1]
        
        moves = []
        if dx > 0: moves.append("MOVE_LEFT")
        elif dx < 0: moves.append("MOVE_RIGHT")
        if dy > 0: moves.append("MOVE_UP")
        elif dy < 0: moves.append("MOVE_DOWN")
        
        dir_map = {"MOVE_UP": (0, -1), "MOVE_DOWN": (0, 1),
                   "MOVE_LEFT": (-1, 0), "MOVE_RIGHT": (1, 0)}
        
        for move in moves:
            ddx, ddy = dir_map[move]
            nx, ny = from_pos[0] + ddx, from_pos[1] + ddy
            if self.is_safe_tile(nx, ny, walls, obstacles):
                return move
        
        return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])
