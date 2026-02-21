# bots/bot_berserker.py
"""
The Berserker Bot - Gets stronger the more buffs it has.
- Actively seeks DAMAGE and SPEED buffs above all else
- When buffed: becomes ultra-aggressive, chases and pushes enemies relentlessly
- When not buffed: plays moderately, looks for items to power up
- Will go into danger zone for damage buffs specifically
- Pushes preferentially into obstacles for bonus damage
- Berserker rage: gets more aggressive at low health instead of retreating!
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
        self.rage_mode = False  # Activates below 40 HP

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
        if self.stuck_count > 3:
            self.stuck_count = 0
            return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

        has_damage = "damage" in my_buffs
        has_speed = "speed" in my_buffs
        is_buffed = has_damage or has_speed
        buff_count = len(my_buffs)
        
        # BERSERKER RAGE at low health!
        self.rage_mode = my_health < 40
        
        # When in rage mode or buffed: FULL AGGRESSION
        if (self.rage_mode or is_buffed) and other_bots:
            return self.aggressive_action(my_pos, my_health, my_buffs, other_bots, 
                                         obstacles, walls, arena_size, arena_bounds)

        # PRIORITY 1: Seek damage/speed buffs (berserker's bread and butter)
        target_item = self.find_best_combat_item(my_pos, my_health, items, arena_bounds)
        if target_item:
            return self.move_towards_safe(my_pos, target_item, walls, obstacles)

        # PRIORITY 2: Stay in safe zone
        if not self.is_in_bounds(my_pos, arena_bounds):
            center = [arena_size[0] / 2, arena_size[1] / 2]
            return self.move_towards_safe(my_pos, center, walls, obstacles)

        # PRIORITY 3: Hunt enemies (moderate aggression when unbuffed)
        if other_bots:
            weakest = min(other_bots, key=lambda b: b["health"])
            dist = self.distance(my_pos, weakest["position"])
            
            if dist <= 1.5:
                return self.push_towards(my_pos, weakest["position"])
            elif dist < 10:
                return self.move_towards_safe(my_pos, weakest["position"], walls, obstacles)

        return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

    def aggressive_action(self, my_pos, my_health, my_buffs, other_bots, 
                          obstacles, walls, arena_size, arena_bounds):
        """Full aggression mode - chase and destroy"""
        # Find best target: prioritize low health enemies
        targets = sorted(other_bots, key=lambda b: b["health"])
        target = targets[0]
        target_pos = target["position"]
        dist = self.distance(my_pos, target_pos)

        # If adjacent, try to push into hazard
        if dist <= 1.5:
            dx = target_pos[0] - my_pos[0]
            dy = target_pos[1] - my_pos[1]
            
            # Check what's behind the target
            push_dest = (target_pos[0] + (1 if dx > 0 else -1 if dx < 0 else 0),
                        target_pos[1] + (1 if dy > 0 else -1 if dy < 0 else 0))
            
            # Prioritize pushing into walls/pits
            if push_dest in walls or str(push_dest) in obstacles:
                if abs(dx) >= abs(dy):
                    return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
                else:
                    return "PUSH_DOWN" if dy > 0 else "PUSH_UP"
            
            # Push anyway
            if abs(dx) >= abs(dy):
                return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
            else:
                return "PUSH_DOWN" if dy > 0 else "PUSH_UP"

        # Chase target
        return self.move_towards_safe(my_pos, target_pos, walls, obstacles)

    def find_best_combat_item(self, my_pos, my_health, items, arena_bounds):
        """Find the best damage/speed item to chase"""
        combat_items = []
        
        for pos_str, item in items.items():
            pos = self.parse_pos(pos_str)
            if pos is None:
                continue
            
            item_type = item["type"]
            # Berserker values: damage > speed > health > shield > magnet
            value = {"damage": 50, "speed": 40, "health": 25, "shield": 15, "magnet": 5}.get(item_type, 0)
            dist = self.distance(my_pos, pos)
            
            # Will go into danger zone for damage/speed buffs if healthy
            in_danger = item.get("in_danger_zone", False)
            if in_danger:
                if item_type in ["damage", "speed"] and my_health > 35:
                    value -= 10  # Small discount for risk
                elif my_health > 50:
                    value -= 20  # Bigger discount for non-combat items
                else:
                    continue  # Skip danger items when low health (unless we're in rage)
            
            if value > 0:
                combat_items.append((pos, value / max(1, dist)))
        
        if combat_items:
            combat_items.sort(key=lambda x: -x[1])
            return combat_items[0][0]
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

    def move_towards_safe(self, from_pos, to_pos, walls, obstacles):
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
                if obs and obs.get("type") == "rock":
                    continue
                return action
        
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        elif dy != 0:
            return "MOVE_DOWN" if dy > 0 else "MOVE_UP"
        return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])
