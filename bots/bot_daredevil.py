# bots/bot_daredevil.py
"""
The Daredevil Bot - Lives for risk and reward.
- Actively seeks items in the DANGER ZONE for maximum buffs
- Goes all-in when buffed, retreats when weak
- Will trade HP for items - the more dangerous, the better
- Aggressive when has damage/speed buffs, reckless by nature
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
        if self.stuck_count > 3:
            self.stuck_count = 0
            return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])

        has_damage = "damage" in my_buffs
        has_speed = "speed" in my_buffs
        is_buffed = has_damage or has_speed

        # PRIORITY 1: If very low health and not buffed, retreat to center
        if my_health < 20 and not is_buffed:
            center = [arena_size[0] / 2, arena_size[1] / 2]
            return self.move_towards(my_pos, center, walls, obstacles)

        # PRIORITY 2: ALWAYS prioritize danger zone items (risk/reward!)
        danger_items = []
        safe_items = []
        for pos_str, item in items.items():
            pos = self.parse_pos(pos_str)
            if pos is None:
                continue
            if item.get("in_danger_zone"):
                danger_items.append((pos, item))
            else:
                safe_items.append((pos, item))

        # Daredevil prefers danger zone items, especially damage and speed
        preferred_types = ["damage", "speed", "health", "shield", "magnet"]
        
        target_item = None
        # Go for danger zone items if health > 30 (risk tolerance!)
        if danger_items and my_health > 30:
            danger_items.sort(key=lambda x: (
                preferred_types.index(x[1]["type"]) if x[1]["type"] in preferred_types else 99,
                self.distance(my_pos, x[0])
            ))
            target_item = danger_items[0]
        elif safe_items:
            safe_items.sort(key=lambda x: (
                preferred_types.index(x[1]["type"]) if x[1]["type"] in preferred_types else 99,
                self.distance(my_pos, x[0])
            ))
            target_item = safe_items[0]

        # PRIORITY 3: If buffed, go AGGRESSIVE on nearest enemy
        if is_buffed and other_bots:
            closest = min(other_bots, key=lambda b: self.distance(my_pos, b["position"]))
            dist = self.distance(my_pos, closest["position"])
            
            if dist <= 1.5:
                dx = closest["position"][0] - my_pos[0]
                dy = closest["position"][1] - my_pos[1]
                if abs(dx) >= abs(dy):
                    return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
                else:
                    return "PUSH_DOWN" if dy > 0 else "PUSH_UP"
            elif dist < 6:
                return self.move_towards(my_pos, closest["position"], walls, obstacles)

        # PRIORITY 4: Go for target item
        if target_item:
            return self.move_towards(my_pos, target_item[0], walls, obstacles)

        # PRIORITY 5: If no items and not buffed, hunt weakest enemy
        if other_bots:
            weakest = min(other_bots, key=lambda b: b["health"])
            if self.distance(my_pos, weakest["position"]) <= 1.5:
                dx = weakest["position"][0] - my_pos[0]
                dy = weakest["position"][1] - my_pos[1]
                if abs(dx) >= abs(dy):
                    return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
                else:
                    return "PUSH_DOWN" if dy > 0 else "PUSH_UP"
            return self.move_towards(my_pos, weakest["position"], walls, obstacles)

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

    def move_towards(self, from_pos, to_pos, walls, obstacles):
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        
        # Avoid rocks and pits if possible
        options = []
        if dx > 0: options.append(("MOVE_RIGHT", from_pos[0] + 1, from_pos[1]))
        elif dx < 0: options.append(("MOVE_LEFT", from_pos[0] - 1, from_pos[1]))
        if dy > 0: options.append(("MOVE_DOWN", from_pos[0], from_pos[1] + 1))
        elif dy < 0: options.append(("MOVE_UP", from_pos[0], from_pos[1] - 1))
        
        for action, nx, ny in options:
            if (nx, ny) not in walls:
                obs = obstacles.get(str((nx, ny)))
                # Daredevil doesn't care about mud/ice, only avoids rocks
                if obs and obs.get("type") == "rock":
                    continue
                return action
        
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        elif dy != 0:
            return "MOVE_DOWN" if dy > 0 else "MOVE_UP"
        return random.choice(["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"])
