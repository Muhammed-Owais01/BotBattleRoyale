"""
Headless Game Engine for Bot Battle Royale Web App.
Runs the same game logic as main.py but without pygame/rendering.
Produces frame-by-frame state data that the frontend can render.
"""
import random
import math
import importlib.util
import sys
import os
import tempfile
import traceback

# --- Game Configuration (same as main.py) ---
GRID_WIDTH, GRID_HEIGHT = 59, 39
BOT_HEALTH = 100
PULSE_START_TURN = 50
PULSE_INTERVAL = 300
PULSE_SPEED = 0.8
PULSE_DAMAGE = 0.5
ARENA_SHRINK_START_TURN = 100
ARENA_SHRINK_INTERVAL = 40

OBSTACLE_TYPES = ["rock", "pit", "ramp", "mud", "ice"]
OBSTACLE_COUNTS = {"rock": 12, "pit": 8, "ramp": 6, "mud": 10, "ice": 8}
PIT_DAMAGE = 15
ROCK_BREAK_HITS = 3

ITEM_TYPES = ["speed", "damage", "health", "shield", "magnet"]
ITEM_SPAWN_INTERVAL = 15
ITEM_MAX_ON_FIELD = 8
ITEM_DANGER_ZONE_CHANCE = 0.4
BUFF_DURATION = 12
SPEED_BUFF_MOVES = 2
DAMAGE_BUFF_MULTIPLIER = 2.0
HEALTH_PACK_RESTORE = 30
SHIELD_ABSORB = 25
MAGNET_RANGE = 6

MAX_TURNS = 2000  # Safety cap


class BotWrapper:
    """Wraps a bot brain for the game."""
    def __init__(self, id, brain, color, pos):
        self.id = id
        self.brain = brain
        self.color = color
        self.x, self.y = pos
        self.health = BOT_HEALTH
        self.action = "STAY"
        self.kills = 0
        self.damage_dealt = 0
        self.pushes = 0
        self.items_collected = 0
        self.elimination_turn = None
        self.placement = None
        self.last_damaged_by = None
        self.buffs = {}
        self.shield_hp = 0
        self.stunned = False
        self.sliding = None

        # Clamp position
        self.x = max(0, min(GRID_WIDTH - 1, self.x))
        self.y = max(0, min(GRID_HEIGHT - 1, self.y))

    def is_alive(self):
        return self.health > 0

    def has_buff(self, buff_type):
        return buff_type in self.buffs and self.buffs[buff_type] > 0

    def apply_damage(self, amount):
        if self.shield_hp > 0:
            absorbed = min(self.shield_hp, amount)
            self.shield_hp -= absorbed
            amount -= absorbed
        self.health -= amount
        return amount

    def to_dict(self):
        return {
            'id': self.id,
            'x': self.x,
            'y': self.y,
            'health': int(self.health),
            'kills': self.kills,
            'damage_dealt': self.damage_dealt,
            'pushes': self.pushes,
            'items_collected': self.items_collected,
            'elimination_turn': self.elimination_turn,
            'placement': self.placement,
            'color': self.color,
            'buffs': dict(self.buffs),
            'shield_hp': self.shield_hp,
            'stunned': self.stunned,
            'alive': self.is_alive(),
        }


def hsv_to_rgb(h, s, v):
    if s == 0.0:
        val = int(v * 255)
        return [val, val, val]
    i = int(h * 6.0)
    f = (h * 6.0) - i
    p = v * (1.0 - s)
    q = v * (1.0 - s * f)
    t = v * (1.0 - s * (1.0 - f))
    i %= 6
    if i == 0: r, g, b = v, t, p
    elif i == 1: r, g, b = q, v, p
    elif i == 2: r, g, b = p, v, t
    elif i == 3: r, g, b = p, q, v
    elif i == 4: r, g, b = t, p, v
    else: r, g, b = v, p, q
    return [int(r * 255), int(g * 255), int(b * 255)]


def load_bot_from_code(code_str, bot_id):
    """Safely load a bot from a code string using a temp file."""
    tmp_dir = tempfile.mkdtemp()
    tmp_path = os.path.join(tmp_dir, f"{bot_id}.py")
    try:
        with open(tmp_path, 'w') as f:
            f.write(code_str)
        spec = importlib.util.spec_from_file_location(bot_id, tmp_path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        if not hasattr(module, 'Bot'):
            raise AttributeError(f"No Bot class found in code for {bot_id}")
        brain = module.Bot(bot_id)
        if not hasattr(brain, 'take_turn'):
            raise AttributeError(f"Bot class missing take_turn method for {bot_id}")
        return brain
    finally:
        try:
            os.remove(tmp_path)
            os.rmdir(tmp_dir)
        except:
            pass


def load_bot_from_file(filepath, bot_id):
    """Load a bot from a file path."""
    spec = importlib.util.spec_from_file_location(bot_id, filepath)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    if not hasattr(module, 'Bot'):
        raise AttributeError(f"No Bot class found in {filepath}")
    brain = module.Bot(bot_id)
    if not hasattr(brain, 'take_turn'):
        raise AttributeError(f"Bot class missing take_turn method in {filepath}")
    return brain


class HeadlessGame:
    """Runs the game without any rendering. Returns state data for each frame."""

    def __init__(self):
        self.bots = []
        self.walls = []
        self.obstacles = {}
        self.items = {}
        self.events = []
        self.turn = 0
        self.pulse = {"active": False, "radius": 0}
        self.arena_bounds = [0, GRID_WIDTH, 0, GRID_HEIGHT]
        self.total_bots = 0
        self.bots_alive = 0
        self.frames = []  # Stores all frame snapshots
        self.eliminations = []

    def add_bot_from_code(self, code_str, bot_id, color=None):
        """Add a bot from code string."""
        brain = load_bot_from_code(code_str, bot_id)
        if color is None:
            color = hsv_to_rgb(random.random(), 0.8, 0.9)
        # Position will be assigned in setup
        self.bots.append({"brain": brain, "id": bot_id, "color": color})

    def add_bot_from_file(self, filepath, bot_id=None, color=None):
        """Add a bot from a file."""
        if bot_id is None:
            bot_id = os.path.splitext(os.path.basename(filepath))[0]
        brain = load_bot_from_file(filepath, bot_id)
        if color is None:
            color = hsv_to_rgb(random.random(), 0.8, 0.9)
        self.bots.append({"brain": brain, "id": bot_id, "color": color})

    def add_default_bots(self, count=3):
        """Add some default opponent bots from the bots directory."""
        bots_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'bots')
        if not os.path.exists(bots_dir):
            # Fallback: add simple random bots
            for i in range(count):
                code = '''
import random
class Bot:
    def __init__(self, bot_id):
        self.bot_id = bot_id
    def take_turn(self, game_state):
        actions = ["MOVE_UP","MOVE_DOWN","MOVE_LEFT","MOVE_RIGHT",
                    "PUSH_UP","PUSH_DOWN","PUSH_LEFT","PUSH_RIGHT","STAY"]
        return random.choice(actions)
'''
                self.add_bot_from_code(code, f"random_bot_{i+1}")
            return

        bot_files = [f for f in os.listdir(bots_dir) if f.endswith('.py') and not f.startswith('__')]
        random.shuffle(bot_files)
        for f in bot_files[:count]:
            try:
                filepath = os.path.join(bots_dir, f)
                bot_id = os.path.splitext(f)[0]
                self.add_bot_from_file(filepath, bot_id)
            except Exception as e:
                print(f"Error loading default bot {f}: {e}", file=sys.stderr)

    def generate_walls(self, count=20, length=5):
        wall_density_limit = 0.15
        max_walls = int(GRID_WIDTH * GRID_HEIGHT * wall_density_limit)
        for _ in range(count):
            x = random.randint(5, GRID_WIDTH - 6 - length)
            y = random.randint(5, GRID_HEIGHT - 6 - length)
            if random.random() < 0.5:
                for i in range(length):
                    if x + i < GRID_WIDTH - 5:
                        self.walls.append((x + i, y))
            else:
                for i in range(length):
                    if y + i < GRID_HEIGHT - 5:
                        self.walls.append((x, y + i))
            if len(self.walls) >= max_walls:
                break
        self.walls = list(set(self.walls))

    def generate_obstacles(self):
        occupied = set(self.walls)
        padding = 3
        for obs_type, count in OBSTACLE_COUNTS.items():
            placed = 0
            attempts = 0
            while placed < count and attempts < count * 10:
                x = random.randint(padding, GRID_WIDTH - 1 - padding)
                y = random.randint(padding, GRID_HEIGHT - 1 - padding)
                if (x, y) not in occupied and (x, y) not in self.obstacles:
                    obstacle_data = {"type": obs_type}
                    if obs_type == "rock":
                        obstacle_data["hp"] = ROCK_BREAK_HITS
                    elif obs_type == "ramp":
                        obstacle_data["direction"] = random.choice(["UP", "DOWN", "LEFT", "RIGHT"])
                    self.obstacles[(x, y)] = obstacle_data
                    placed += 1
                attempts += 1

    def get_spawn_points(self, n):
        points = set()
        padding = 5
        occupied = set(self.walls) | set(self.obstacles.keys())
        attempts = 0
        while len(points) < n and attempts < 1000:
            x = random.randint(padding, GRID_WIDTH - 1 - padding)
            y = random.randint(padding, GRID_HEIGHT - 1 - padding)
            if (x, y) not in occupied and (x, y) not in points:
                points.add((x, y))
            attempts += 1
        return list(points)

    def spawn_items(self):
        if len(self.items) >= ITEM_MAX_ON_FIELD:
            return
        items_to_spawn = random.randint(1, 3)
        occupied = set(self.walls) | set(self.obstacles.keys()) | set(self.items.keys())
        for bw in self.bot_wrappers:
            if bw.is_alive():
                occupied.add((bw.x, bw.y))
        for _ in range(items_to_spawn):
            if len(self.items) >= ITEM_MAX_ON_FIELD:
                break
            item_type = random.choice(ITEM_TYPES)
            in_danger = random.random() < ITEM_DANGER_ZONE_CHANCE
            attempts = 0
            while attempts < 50:
                if in_danger and (self.arena_bounds[0] > 0 or self.arena_bounds[1] < GRID_WIDTH or
                                  self.arena_bounds[2] > 0 or self.arena_bounds[3] < GRID_HEIGHT):
                    zone = random.choice(["top", "bottom", "left", "right"])
                    if zone == "top" and self.arena_bounds[2] > 0:
                        x = random.randint(1, GRID_WIDTH - 2)
                        y = random.randint(0, max(0, self.arena_bounds[2] - 1))
                    elif zone == "bottom" and self.arena_bounds[3] < GRID_HEIGHT:
                        x = random.randint(1, GRID_WIDTH - 2)
                        y = random.randint(min(GRID_HEIGHT - 1, self.arena_bounds[3]), GRID_HEIGHT - 1)
                    elif zone == "left" and self.arena_bounds[0] > 0:
                        x = random.randint(0, max(0, self.arena_bounds[0] - 1))
                        y = random.randint(1, GRID_HEIGHT - 2)
                    elif zone == "right" and self.arena_bounds[1] < GRID_WIDTH:
                        x = random.randint(min(GRID_WIDTH - 1, self.arena_bounds[1]), GRID_WIDTH - 1)
                        y = random.randint(1, GRID_HEIGHT - 2)
                    else:
                        in_danger = False
                        x = random.randint(2, GRID_WIDTH - 3)
                        y = random.randint(2, GRID_HEIGHT - 3)
                else:
                    x = random.randint(self.arena_bounds[0] + 1, max(self.arena_bounds[0] + 2, self.arena_bounds[1] - 2))
                    y = random.randint(self.arena_bounds[2] + 1, max(self.arena_bounds[2] + 2, self.arena_bounds[3] - 2))
                if (x, y) not in occupied and 0 <= x < GRID_WIDTH and 0 <= y < GRID_HEIGHT:
                    self.items[(x, y)] = {"type": item_type, "in_danger_zone": in_danger}
                    occupied.add((x, y))
                    break
                attempts += 1

    def apply_item_pickup(self, bot, item):
        item_type = item["type"]
        bot.items_collected += 1
        if item_type == "speed":
            bot.buffs["speed"] = BUFF_DURATION
        elif item_type == "damage":
            bot.buffs["damage"] = BUFF_DURATION
        elif item_type == "health":
            bot.health = min(BOT_HEALTH, bot.health + HEALTH_PACK_RESTORE)
        elif item_type == "shield":
            bot.shield_hp = SHIELD_ABSORB
            bot.buffs["shield"] = BUFF_DURATION
        elif item_type == "magnet":
            bot.buffs["magnet"] = BUFF_DURATION
        self.log_event(f"'{bot.id}' picked up {item_type.upper()}!")

    def tick_buffs(self):
        for bot in self.bot_wrappers:
            if not bot.is_alive():
                continue
            expired = []
            for bt, turns in bot.buffs.items():
                bot.buffs[bt] = turns - 1
                if bot.buffs[bt] <= 0:
                    expired.append(bt)
            for bt in expired:
                del bot.buffs[bt]
                if bt == "shield":
                    bot.shield_hp = 0
            bot.stunned = False

    def apply_magnet_effect(self):
        for bot in self.bot_wrappers:
            if not bot.is_alive() or not bot.has_buff("magnet"):
                continue
            if not self.items:
                continue
            nearest_pos = min(self.items.keys(), key=lambda p: abs(p[0] - bot.x) + abs(p[1] - bot.y))
            dist = abs(nearest_pos[0] - bot.x) + abs(nearest_pos[1] - bot.y)
            if dist <= MAGNET_RANGE and dist > 1:
                item = self.items.pop(nearest_pos)
                dx = 0 if bot.x == nearest_pos[0] else (1 if bot.x > nearest_pos[0] else -1)
                dy = 0 if bot.y == nearest_pos[1] else (1 if bot.y > nearest_pos[1] else -1)
                new_pos = (nearest_pos[0] + dx, nearest_pos[1] + dy)
                if new_pos not in set(self.walls) and new_pos not in self.obstacles and new_pos not in self.items:
                    self.items[new_pos] = item
                else:
                    self.items[nearest_pos] = item

    def handle_obstacle_effect(self, bot, pos):
        if pos not in self.obstacles:
            return
        obstacle = self.obstacles[pos]
        obs_type = obstacle["type"]
        if obs_type == "pit":
            bot.apply_damage(PIT_DAMAGE)
            bot.stunned = True
        elif obs_type == "mud":
            bot.stunned = True
        elif obs_type == "ice":
            bot.sliding = bot.action
        elif obs_type == "ramp":
            direction = obstacle["direction"]
            dx, dy = 0, 0
            if direction == "UP": dy = -2
            elif direction == "DOWN": dy = 2
            elif direction == "LEFT": dx = -2
            elif direction == "RIGHT": dx = 2
            new_x = max(0, min(GRID_WIDTH - 1, bot.x + dx))
            new_y = max(0, min(GRID_HEIGHT - 1, bot.y + dy))
            if (new_x, new_y) not in set(self.walls):
                target = next((b for b in self.bot_wrappers if b.is_alive() and b.x == new_x and b.y == new_y and b.id != bot.id), None)
                if not target:
                    bot.x, bot.y = new_x, new_y

    def process_ice_sliding(self):
        for bot in self.bot_wrappers:
            if not bot.is_alive() or not bot.sliding:
                continue
            dx, dy = 0, 0
            action = bot.sliding
            if "UP" in action: dy = -1
            elif "DOWN" in action: dy = 1
            elif "LEFT" in action: dx = -1
            elif "RIGHT" in action: dx = 1
            nx, ny = bot.x + dx, bot.y + dy
            if (0 <= nx < GRID_WIDTH and 0 <= ny < GRID_HEIGHT and
                (nx, ny) not in set(self.walls) and
                not any(b.is_alive() and b.x == nx and b.y == ny and b.id != bot.id for b in self.bot_wrappers)):
                bot.x, bot.y = nx, ny
                if (nx, ny) in self.obstacles and self.obstacles[(nx, ny)]["type"] == "ice":
                    pass
                else:
                    bot.sliding = None
            else:
                bot.sliding = None

    def get_game_state(self, bot):
        return {
            "turn": self.turn,
            "arena_size": [GRID_WIDTH, GRID_HEIGHT],
            "walls": list(self.walls),
            "obstacles": {str(k): v for k, v in self.obstacles.items()},
            "items": {str(k): v for k, v in self.items.items()},
            "arena_bounds": list(self.arena_bounds),
            "pulse": {
                "active": bool(self.pulse["active"]),
                "radius": float(self.pulse["radius"]),
                "speed": PULSE_SPEED,
                "damage": PULSE_DAMAGE
            },
            "my_bot": {
                "id": str(bot.id),
                "position": [int(bot.x), int(bot.y)],
                "health": int(bot.health),
                "buffs": dict(bot.buffs),
                "shield_hp": int(bot.shield_hp),
                "stunned": bool(bot.stunned),
                "items_collected": int(bot.items_collected),
            },
            "other_bots": [
                {"id": str(b.id), "position": [int(b.x), int(b.y)], "health": int(b.health),
                 "buffs": dict(b.buffs), "shield_hp": int(b.shield_hp)}
                for b in self.bot_wrappers if b.is_alive() and b.id != bot.id
            ]
        }

    def log_event(self, message):
        self.events.append(message)
        if len(self.events) > 10:
            self.events.pop(0)

    def is_obstructed(self, x, y):
        if (x, y) in set(self.walls):
            return True
        if (x, y) in self.obstacles and self.obstacles[(x, y)]["type"] == "rock":
            return True
        for b in self.bot_wrappers:
            if b.is_alive() and b.x == x and b.y == y:
                return True
        return False

    def capture_frame(self):
        """Capture current game state as a frame."""
        frame = {
            'turn': self.turn,
            'bots': [b.to_dict() for b in self.bot_wrappers],
            'walls': [[x, y] for x, y in self.walls],
            'obstacles': {f"{k[0]},{k[1]}": v for k, v in self.obstacles.items()},
            'items': {f"{k[0]},{k[1]}": v for k, v in self.items.items()},
            'arena_bounds': list(self.arena_bounds),
            'pulse': dict(self.pulse),
            'events': list(self.events),
            'bots_alive': sum(1 for b in self.bot_wrappers if b.is_alive()),
        }
        return frame

    def update(self):
        self.turn += 1
        living_bots = [b for b in self.bot_wrappers if b.is_alive()]

        self.tick_buffs()
        self.apply_magnet_effect()
        if self.turn % ITEM_SPAWN_INTERVAL == 0:
            self.spawn_items()

        # Get actions
        for bot in living_bots:
            if bot.stunned:
                bot.action = "STAY"
                continue
            state = self.get_game_state(bot)
            try:
                action = bot.brain.take_turn(state)
                valid = ["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT",
                         "PUSH_UP", "PUSH_DOWN", "PUSH_LEFT", "PUSH_RIGHT", "STAY"]
                if action not in valid:
                    bot.action = "STAY"
                else:
                    bot.action = action
            except Exception:
                bot.action = "STAY"

        # Execute actions
        for bot in living_bots:
            action = bot.action
            dx, dy = 0, 0
            is_push = "PUSH" in action
            if "UP" in action: dy = -1
            elif "DOWN" in action: dy = 1
            elif "LEFT" in action: dx = -1
            elif "RIGHT" in action: dx = 1

            if dx != 0 or dy != 0:
                move_range = 1
                if not is_push and bot.has_buff("speed"):
                    move_range = SPEED_BUFF_MOVES

                for step in range(move_range):
                    nx, ny = bot.x + dx, bot.y + dy
                    if not (self.arena_bounds[0] <= nx < self.arena_bounds[1] and
                            self.arena_bounds[2] <= ny < self.arena_bounds[3]):
                        break
                    if (nx, ny) in set(self.walls):
                        break
                    if (nx, ny) in self.obstacles and self.obstacles[(nx, ny)]["type"] == "rock":
                        if is_push:
                            rock = self.obstacles[(nx, ny)]
                            rock["hp"] -= 1
                            if rock["hp"] <= 0:
                                del self.obstacles[(nx, ny)]
                        break

                    target_bot = next((b for b in living_bots if b.x == nx and b.y == ny), None)

                    if is_push:
                        if target_bot:
                            nnx, nny = target_bot.x + dx, target_bot.y + dy
                            push_damage = 5
                            if bot.has_buff("damage"):
                                push_damage = int(push_damage * DAMAGE_BUFF_MULTIPLIER)
                            if not self.is_obstructed(nnx, nny) and (
                                self.arena_bounds[0] <= nnx < self.arena_bounds[1] and
                                self.arena_bounds[2] <= nny < self.arena_bounds[3]
                            ):
                                target_bot.x, target_bot.y = nnx, nny
                                bot.pushes += 1
                                actual_dmg = target_bot.apply_damage(push_damage)
                                target_bot.last_damaged_by = bot.id
                                bot.damage_dealt += actual_dmg
                                self.handle_obstacle_effect(target_bot, (nnx, nny))
                            elif (nnx, nny) in set(self.walls) or not (
                                self.arena_bounds[0] <= nnx < self.arena_bounds[1] and
                                self.arena_bounds[2] <= nny < self.arena_bounds[3]
                            ):
                                wall_damage = 20
                                if bot.has_buff("damage"):
                                    wall_damage = int(wall_damage * DAMAGE_BUFF_MULTIPLIER)
                                actual_dmg = target_bot.apply_damage(wall_damage)
                                target_bot.last_damaged_by = bot.id
                                bot.damage_dealt += actual_dmg
                                self.log_event(f"'{bot.id}' pushed '{target_bot.id}' into a wall!")
                            elif (nnx, nny) in self.obstacles and self.obstacles[(nnx, nny)]["type"] == "rock":
                                rock_damage = 15
                                if bot.has_buff("damage"):
                                    rock_damage = int(rock_damage * DAMAGE_BUFF_MULTIPLIER)
                                actual_dmg = target_bot.apply_damage(rock_damage)
                                target_bot.last_damaged_by = bot.id
                                bot.damage_dealt += actual_dmg
                                rock = self.obstacles[(nnx, nny)]
                                rock["hp"] -= 1
                                if rock["hp"] <= 0:
                                    del self.obstacles[(nnx, nny)]
                        break
                    else:
                        if not target_bot:
                            bot.x, bot.y = nx, ny
                            if (nx, ny) in self.items:
                                self.apply_item_pickup(bot, self.items.pop((nx, ny)))
                            self.handle_obstacle_effect(bot, (nx, ny))
                            if bot.stunned:
                                break
                        else:
                            break

        self.process_ice_sliding()

        # Pulse
        if (self.turn == PULSE_START_TURN) or \
           (self.turn > PULSE_START_TURN and (self.turn - PULSE_START_TURN) % PULSE_INTERVAL == 0):
            self.pulse["active"] = True
            self.pulse["radius"] = 0
            self.log_event("PULSE INITIATED!")

        if self.pulse["active"]:
            self.pulse["radius"] += PULSE_SPEED
            center_x, center_y = GRID_WIDTH / 2, GRID_HEIGHT / 2
            for bot in living_bots:
                dist = math.sqrt((bot.x - center_x) ** 2 + (bot.y - center_y) ** 2)
                if dist <= self.pulse["radius"]:
                    is_safe = False
                    for ddx, ddy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                        if (bot.x + ddx, bot.y + ddy) in set(self.walls):
                            is_safe = True
                            break
                    if not is_safe:
                        bot.apply_damage(PULSE_DAMAGE)
                        bot.last_damaged_by = "pulse"
            if self.pulse["radius"] > max(GRID_WIDTH, GRID_HEIGHT):
                self.pulse["active"] = False

        # Shrink arena
        if self.turn > ARENA_SHRINK_START_TURN and self.turn % ARENA_SHRINK_INTERVAL == 0:
            if self.arena_bounds[0] < self.arena_bounds[1] - 2:
                self.arena_bounds[0] += 1
                self.arena_bounds[1] -= 1
            if self.arena_bounds[2] < self.arena_bounds[3] - 2:
                self.arena_bounds[2] += 1
                self.arena_bounds[3] -= 1
            self.log_event("Arena is shrinking!")

        # Damage outside safe zone
        for bot in living_bots:
            if not (self.arena_bounds[0] <= bot.x < self.arena_bounds[1] and
                    self.arena_bounds[2] <= bot.y < self.arena_bounds[3]):
                bot.apply_damage(10)

        # Check deaths
        for bot in living_bots:
            if bot.health <= 0:
                bot.health = 0
                bot.elimination_turn = self.turn
                bot.placement = self.bots_alive
                self.bots_alive -= 1
                killer_name = None
                if bot.last_damaged_by and bot.last_damaged_by != "pulse":
                    killer = next((b for b in self.bot_wrappers if b.id == bot.last_damaged_by), None)
                    if killer:
                        killer.kills += 1
                        killer_name = killer.id
                self.eliminations.append({
                    'bot': bot.id,
                    'turn': self.turn,
                    'killer': killer_name,
                    'placement': bot.placement,
                })
                self.log_event(f"'{bot.id}' ELIMINATED!" + (f" by '{killer_name}'" if killer_name else ""))

    def setup(self):
        """Initialize the game world."""
        self.generate_walls()
        self.generate_obstacles()

        # Create actual BotWrapper objects
        colors = [hsv_to_rgb(i / max(len(self.bots), 1), 0.8, 0.9) for i in range(len(self.bots))]
        spawn_points = self.get_spawn_points(len(self.bots))

        self.bot_wrappers = []
        for i, bot_data in enumerate(self.bots):
            if i >= len(spawn_points):
                break
            bw = BotWrapper(
                bot_data["id"],
                bot_data["brain"],
                bot_data.get("color", colors[i]),
                spawn_points[i]
            )
            self.bot_wrappers.append(bw)

        self.total_bots = len(self.bot_wrappers)
        self.bots_alive = self.total_bots
        self.spawn_items()

    def run_full(self, capture_every=1):
        """Run the entire game and return all frames."""
        self.setup()
        self.frames = [self.capture_frame()]  # Initial frame

        while self.bots_alive > 1 and self.turn < MAX_TURNS:
            self.update()
            if self.turn % capture_every == 0:
                self.frames.append(self.capture_frame())

        # Set winner
        living = [b for b in self.bot_wrappers if b.is_alive()]
        if living:
            living[0].placement = 1

        # Final frame
        self.frames.append(self.capture_frame())

        # Build results
        sorted_bots = sorted(self.bot_wrappers, key=lambda b: b.placement if b.placement else 999)
        results = []
        for b in sorted_bots:
            results.append({
                'id': b.id,
                'placement': b.placement,
                'health': int(b.health),
                'kills': b.kills,
                'damage_dealt': b.damage_dealt,
                'pushes': b.pushes,
                'items_collected': b.items_collected,
                'elimination_turn': b.elimination_turn,
                'color': b.color,
            })

        return {
            'frames': self.frames,
            'results': results,
            'total_turns': self.turn,
            'eliminations': self.eliminations,
            'grid_width': GRID_WIDTH,
            'grid_height': GRID_HEIGHT,
        }

    def run_quick(self):
        """Run the game quickly and return just the results (no frames for competition)."""
        self.setup()

        while self.bots_alive > 1 and self.turn < MAX_TURNS:
            self.update()

        living = [b for b in self.bot_wrappers if b.is_alive()]
        if living:
            living[0].placement = 1

        sorted_bots = sorted(self.bot_wrappers, key=lambda b: b.placement if b.placement else 999)
        results = []
        for b in sorted_bots:
            results.append({
                'id': b.id,
                'placement': b.placement,
                'health': int(b.health),
                'kills': b.kills,
                'damage_dealt': b.damage_dealt,
                'pushes': b.pushes,
                'items_collected': b.items_collected,
                'elimination_turn': b.elimination_turn,
                'color': b.color,
            })

        # Only capture key frames for competition replay
        final_frame = self.capture_frame()

        return {
            'frames': [final_frame],
            'results': results,
            'total_turns': self.turn,
            'eliminations': self.eliminations,
            'grid_width': GRID_WIDTH,
            'grid_height': GRID_HEIGHT,
        }
