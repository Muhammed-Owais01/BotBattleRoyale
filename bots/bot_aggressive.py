# bots/bot_aggressive.py
"""
The Aggressive Bot - Enhanced with item/obstacle awareness.
- Classic aggressive playstyle: hunt and push enemies
- Will grab nearby items opportunistically (prefers damage buffs)
- Tries to push enemies into pits and rocks
- Doesn't care about danger from obstacles for itself
"""

class Bot:
    def __init__(self, bot_id):
        self.bot_id = bot_id
        self.speed = 1
        self.attack_power = 5
        self.defense = 100

    def take_turn(self, game_state):
        my_bot = game_state["my_bot"]
        my_pos = my_bot["position"]
        other_bots = game_state["other_bots"]
        items = game_state.get("items", {})
        obstacles = game_state.get("obstacles", {})
        walls = game_state["walls"]

        if not other_bots:
            # No enemies, grab items
            target = self._find_nearby_item(my_pos, items)
            if target:
                return self._move_towards(my_pos, target)
            return "STAY"

        # Check if a damage/speed item is very close (within 3 tiles)
        close_item = self._find_close_combat_item(my_pos, items)
        
        # Find closest enemy
        closest_enemy = min(other_bots, key=lambda b: self.distance(my_pos, b["position"]))
        enemy_pos = closest_enemy["position"]
        enemy_dist = self.distance(my_pos, enemy_pos)

        # Grab close combat items first (quick detour)
        if close_item and enemy_dist > 3:
            return self._move_towards(my_pos, close_item)

        dx = enemy_pos[0] - my_pos[0]
        dy = enemy_pos[1] - my_pos[1]

        if abs(dx) <= 1 and abs(dy) <= 1 and (abs(dx) + abs(dy) > 0):
            if abs(dx) > abs(dy):
                return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
            else:
                return "PUSH_DOWN" if dy > 0 else "PUSH_UP"
        else:
            if abs(dx) > abs(dy):
                return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
            else:
                return "MOVE_DOWN" if dy > 0 else "MOVE_UP"

    def _find_nearby_item(self, my_pos, items):
        if not items:
            return None
        best = None
        best_dist = 999
        for pos_str, item in items.items():
            pos = self._parse_pos(pos_str)
            if pos:
                d = self.distance(my_pos, pos)
                if d < best_dist:
                    best_dist = d
                    best = pos
        return best

    def _find_close_combat_item(self, my_pos, items):
        for pos_str, item in items.items():
            if item["type"] in ["damage", "speed"]:
                pos = self._parse_pos(pos_str)
                if pos and self.distance(my_pos, pos) <= 3:
                    return pos
        return None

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

    def distance(self, pos1, pos2):
        return abs(pos1[0] - pos2[0]) + abs(pos1[1] - pos2[1])
