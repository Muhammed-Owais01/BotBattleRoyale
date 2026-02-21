# bots/bot_survivor.py
"""
The Survivor Bot - Ultra-safe, maximum survival priority.
- NEVER enters danger zone, even for items
- Only collects items that are in the safe zone
- Avoids ALL obstacles (pits, mud, ice, ramps)
- Runs from enemies unless cornered, then fights back
- Prioritizes health packs and shields above all else
- Stays near walls for pulse protection
- The patient turtle - outlasts everyone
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
        self.flee_direction = None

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
        if self.stuck_count > 5:
            self.stuck_count = 0
            self.flee_direction = None
            return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

        # PRIORITY 1: If outside safe zone, GET BACK IMMEDIATELY
        if not self.is_in_safe_bounds(my_pos, arena_bounds, margin=2):
            center = [arena_size[0] / 2, arena_size[1] / 2]
            return self.ultra_safe_move(my_pos, center, walls, obstacles, arena_bounds)

        # PRIORITY 2: Pulse protection - find wall cover
        if pulse["active"]:
            center = [arena_size[0] / 2, arena_size[1] / 2]
            dist_from_center = math.sqrt((my_pos[0] - center[0])**2 + (my_pos[1] - center[1])**2)
            if dist_from_center <= pulse["radius"] + 4:
                # Find nearest wall for cover
                if walls:
                    safe_walls = [w for w in walls if self.is_in_safe_bounds(list(w), arena_bounds, margin=1)]
                    if safe_walls:
                        # Find wall adjacent positions
                        for wall in sorted(safe_walls, key=lambda w: self.distance(my_pos, list(w))):
                            for ddx, ddy in [(-1,0),(1,0),(0,-1),(0,1)]:
                                adj = [wall[0]+ddx, wall[1]+ddy]
                                if (adj[0], adj[1]) not in walls and self.is_safe_tile(adj[0], adj[1], obstacles):
                                    if self.distance(my_pos, adj) <= 1:
                                        return "STAY"  # Already safe!
                                    return self.ultra_safe_move(my_pos, adj, walls, obstacles, arena_bounds)

        # PRIORITY 3: Flee from nearby enemies (survival first!)
        if other_bots:
            threats = [(b, self.distance(my_pos, b["position"])) for b in other_bots]
            close_threats = [(b, d) for b, d in threats if d <= 3]
            
            if close_threats:
                # If cornered (multiple enemies), fight the weakest
                if len(close_threats) >= 2:
                    weakest = min(close_threats, key=lambda x: x[0]["health"])
                    if weakest[1] <= 1.5:
                        return self.push_towards(my_pos, weakest[0]["position"])
                
                # Single threat - push if adjacent, else flee
                nearest = min(close_threats, key=lambda x: x[1])
                if nearest[1] <= 1.5:
                    return self.push_towards(my_pos, nearest[0]["position"])
                else:
                    return self.flee_from(my_pos, nearest[0]["position"], walls, obstacles, arena_bounds)

        # PRIORITY 4: Collect SAFE items only (health/shield preferred)
        safe_target = self.find_safe_item(my_pos, items, arena_bounds)
        if safe_target:
            return self.ultra_safe_move(my_pos, safe_target, walls, obstacles, arena_bounds)

        # PRIORITY 5: Stay near a wall (pulse protection) in the safe zone
        if walls:
            safe_walls = [w for w in walls if self.is_in_safe_bounds(list(w), arena_bounds, margin=2)]
            if safe_walls:
                # Check if already near a wall
                near_wall = any(self.distance(my_pos, list(w)) <= 2 for w in safe_walls)
                if not near_wall:
                    nearest_wall = min(safe_walls, key=lambda w: self.distance(my_pos, list(w)))
                    return self.ultra_safe_move(my_pos, list(nearest_wall), walls, obstacles, arena_bounds)
        
        # Stay put if safe, or move to center
        center = [arena_size[0] / 2, arena_size[1] / 2]
        if self.distance(my_pos, center) > 12:
            return self.ultra_safe_move(my_pos, center, walls, obstacles, arena_bounds)
        
        return "STAY"

    def find_safe_item(self, my_pos, items, arena_bounds):
        """Find best item that's in the safe zone"""
        candidates = []
        for pos_str, item in items.items():
            pos = self.parse_pos(pos_str)
            if pos is None:
                continue
            # NEVER go to danger zone items
            if item.get("in_danger_zone"):
                continue
            # Only if in safe bounds with margin
            if not self.is_in_safe_bounds(pos, arena_bounds, margin=2):
                continue
            
            # Survivor values: health > shield > speed > magnet > damage
            value = {"health": 50, "shield": 40, "speed": 20, "magnet": 10, "damage": 5}.get(item["type"], 0)
            dist = self.distance(my_pos, pos)
            if dist < 15:  # Don't travel too far
                candidates.append((pos, value / max(1, dist)))
        
        if candidates:
            candidates.sort(key=lambda x: -x[1])
            return candidates[0][0]
        return None

    def parse_pos(self, pos_str):
        try:
            pos_str = pos_str.strip("()")
            parts = pos_str.split(",")
            return [int(parts[0].strip()), int(parts[1].strip())]
        except:
            return None

    def distance(self, pos1, pos2):
        return abs(pos1[0] - pos2[0]) + abs(pos1[1] - pos2[1])

    def is_in_safe_bounds(self, pos, bounds, margin=0):
        return (bounds[0] + margin <= pos[0] < bounds[1] - margin and 
                bounds[2] + margin <= pos[1] < bounds[3] - margin)

    def is_safe_tile(self, x, y, obstacles):
        """Survivor avoids ALL obstacle types"""
        obs_key = str((x, y))
        if obs_key in obstacles:
            return False
        return True

    def ultra_safe_move(self, from_pos, to_pos, walls, obstacles, arena_bounds):
        """Move towards target while avoiding ALL hazards"""
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        
        dir_map = {"MOVE_UP": (0, -1), "MOVE_DOWN": (0, 1), 
                   "MOVE_LEFT": (-1, 0), "MOVE_RIGHT": (1, 0)}
        
        # Score all 4 directions
        scored = []
        for move, (ddx, ddy) in dir_map.items():
            nx, ny = from_pos[0] + ddx, from_pos[1] + ddy
            if (nx, ny) in walls:
                continue
            if not self.is_safe_tile(nx, ny, obstacles):
                continue
            if not self.is_in_safe_bounds([nx, ny], arena_bounds, margin=1):
                continue
            
            # Score: closer to target = better
            new_dist = abs(to_pos[0] - nx) + abs(to_pos[1] - ny)
            scored.append((move, -new_dist))
        
        if scored:
            scored.sort(key=lambda x: -x[1])
            return scored[0][0]
        
        # Fallback: any direction that's not a wall
        for move, (ddx, ddy) in dir_map.items():
            nx, ny = from_pos[0] + ddx, from_pos[1] + ddy
            if (nx, ny) not in walls:
                return move
        
        return "STAY"

    def push_towards(self, from_pos, to_pos):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        if abs(dx) >= abs(dy):
            return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
        return "PUSH_DOWN" if dy > 0 else "PUSH_UP"

    def flee_from(self, from_pos, threat_pos, walls, obstacles, arena_bounds):
        dx = threat_pos[0] - from_pos[0]
        dy = threat_pos[1] - from_pos[1]
        
        # Move in opposite direction
        moves = []
        if dx > 0: moves.append(("MOVE_LEFT", from_pos[0] - 1, from_pos[1]))
        elif dx < 0: moves.append(("MOVE_RIGHT", from_pos[0] + 1, from_pos[1]))
        if dy > 0: moves.append(("MOVE_UP", from_pos[0], from_pos[1] - 1))
        elif dy < 0: moves.append(("MOVE_DOWN", from_pos[0], from_pos[1] + 1))
        
        for action, nx, ny in moves:
            if ((nx, ny) not in walls and 
                self.is_safe_tile(nx, ny, obstacles) and 
                self.is_in_safe_bounds([nx, ny], arena_bounds, margin=1)):
                return action
        
        # Can't flee safely, try any perpendicular direction
        perp = []
        if dx != 0:
            perp.append(("MOVE_UP", from_pos[0], from_pos[1] - 1))
            perp.append(("MOVE_DOWN", from_pos[0], from_pos[1] + 1))
        if dy != 0:
            perp.append(("MOVE_LEFT", from_pos[0] - 1, from_pos[1]))
            perp.append(("MOVE_RIGHT", from_pos[0] + 1, from_pos[1]))
        
        for action, nx, ny in perp:
            if (nx, ny) not in walls and self.is_safe_tile(nx, ny, obstacles):
                return action
        
        return "STAY"
