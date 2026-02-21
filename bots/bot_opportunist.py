# bots/bot_opportunist.py
"""
The Opportunist Bot - The vulture of the arena.
- Waits for other bots to fight, then swoops in for the kill
- Targets only weakened enemies (below 40 HP)
- Collects items while waiting for fights to happen
- Stays at medium distance from combat - close enough to engage, far enough to be safe
- Will go to danger zone for items if there's no one weak to hunt
- Excellent at stealing kills from other bots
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
        self.hunt_target = None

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
        turn = game_state["turn"]

        # Anti-stuck
        if self.last_pos == my_pos:
            self.stuck_count += 1
        else:
            self.stuck_count = 0
        self.last_pos = list(my_pos)
        if self.stuck_count > 4:
            self.stuck_count = 0
            return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

        # PRIORITY 1: Stay in safe zone
        if not self.is_in_bounds(my_pos, arena_bounds):
            center = [arena_size[0] / 2, arena_size[1] / 2]
            return self.move_towards(my_pos, center, walls, obstacles)

        # PRIORITY 2: If adjacent to an enemy, push (always fight if cornered)
        for bot in other_bots:
            if self.distance(my_pos, bot["position"]) <= 1.5:
                return self.push_towards(my_pos, bot["position"])

        # PRIORITY 3: Hunt weakened enemies (the opportunist special!)
        weak_enemies = [b for b in other_bots if b["health"] < 40]
        
        if weak_enemies:
            # Go for the weakest
            target = min(weak_enemies, key=lambda b: b["health"])
            dist = self.distance(my_pos, target["position"])
            
            if dist <= 6:
                # Close enough to strike
                return self.move_towards(my_pos, target["position"], walls, obstacles)
            elif dist <= 12:
                # Medium distance, approach cautiously
                return self.move_towards(my_pos, target["position"], walls, obstacles)

        # PRIORITY 4: Collect items while waiting
        target_item = self.find_best_item(my_pos, my_health, items, arena_bounds)
        if target_item:
            return self.move_towards(my_pos, target_item, walls, obstacles)

        # PRIORITY 5: Position near combat zones
        # Find where bots are fighting (2 bots close to each other)
        if len(other_bots) >= 2:
            combat_zone = self.find_combat_zone(other_bots)
            if combat_zone:
                dist_to_combat = self.distance(my_pos, combat_zone)
                # Stay at medium range (5-8 tiles away)
                if dist_to_combat > 8:
                    return self.move_towards(my_pos, combat_zone, walls, obstacles)
                elif dist_to_combat < 4:
                    # Too close, back off slightly
                    return self.move_away(my_pos, combat_zone, walls, obstacles)
                else:
                    # Good distance, collect nearby items or stay
                    pass

        # PRIORITY 6: Orbit the center at medium distance
        center = [arena_size[0] / 2, arena_size[1] / 2]
        dist_to_center = self.distance(my_pos, center)
        
        if dist_to_center > 15:
            return self.move_towards(my_pos, center, walls, obstacles)
        elif dist_to_center < 5:
            # Move to a slightly off-center position
            offset_pos = [center[0] + random.randint(-8, 8), center[1] + random.randint(-8, 8)]
            return self.move_towards(my_pos, offset_pos, walls, obstacles)
        
        # Patrol randomly
        return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

    def find_combat_zone(self, other_bots):
        """Find where combat is happening (2 bots close together)"""
        min_dist = 999
        combat_pos = None
        
        for i, b1 in enumerate(other_bots):
            for b2 in other_bots[i+1:]:
                d = self.distance(b1["position"], b2["position"])
                if d < min_dist and d <= 4:
                    min_dist = d
                    # Midpoint between fighters
                    combat_pos = [
                        (b1["position"][0] + b2["position"][0]) // 2,
                        (b1["position"][1] + b2["position"][1]) // 2
                    ]
        
        return combat_pos

    def find_best_item(self, my_pos, my_health, items, arena_bounds):
        """Find best item, willing to take moderate risks"""
        candidates = []
        
        for pos_str, item in items.items():
            pos = self.parse_pos(pos_str)
            if pos is None:
                continue
            dist = self.distance(my_pos, pos)
            
            # Opportunist values items that help with kill-stealing
            value = {"speed": 40, "damage": 35, "health": 30, "shield": 25, "magnet": 15}.get(item["type"], 0)
            
            in_danger = item.get("in_danger_zone", False)
            if in_danger:
                # Will go into danger zone if healthy and item is worth it
                if my_health > 50 and value >= 30:
                    value -= 15
                else:
                    continue
            
            if dist < 20:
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

    def is_in_bounds(self, pos, bounds):
        return bounds[0] <= pos[0] < bounds[1] and bounds[2] <= pos[1] < bounds[3]

    def push_towards(self, from_pos, to_pos):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        if abs(dx) >= abs(dy):
            return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
        return "PUSH_DOWN" if dy > 0 else "PUSH_UP"

    def move_towards(self, from_pos, to_pos, walls, obstacles):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        
        moves = []
        if abs(dx) >= abs(dy):
            if dx > 0: moves.append(("MOVE_RIGHT", from_pos[0] + 1, from_pos[1]))
            elif dx < 0: moves.append(("MOVE_LEFT", from_pos[0] - 1, from_pos[1]))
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
                if obs and obs.get("type") in ["rock", "pit"]:
                    continue
                return action
        
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        elif dy != 0:
            return "MOVE_DOWN" if dy > 0 else "MOVE_UP"
        return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

    def move_away(self, from_pos, away_pos, walls, obstacles):
        dx = away_pos[0] - from_pos[0]
        dy = away_pos[1] - from_pos[1]
        
        if abs(dx) >= abs(dy):
            return "MOVE_LEFT" if dx > 0 else "MOVE_RIGHT"
        return "MOVE_UP" if dy > 0 else "MOVE_DOWN"
