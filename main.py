# main.py
import pygame
import os
import sys
import random
import importlib.util
import math
import time

# --- Game Configuration ---
GRID_WIDTH, GRID_HEIGHT = 59, 39
CELL_SIZE = 25
SCREEN_WIDTH = GRID_WIDTH * CELL_SIZE + 400  # Add more space for enhanced scoreboard
SCREEN_HEIGHT = GRID_HEIGHT * CELL_SIZE
FPS = 5

# Colors
COLOR_BACKGROUND = (20, 20, 30)
COLOR_GRID = (40, 40, 50)
COLOR_WALL = (150, 150, 150)
COLOR_PULSE = (255, 0, 100)
COLOR_TEXT = (240, 240, 240)
COLOR_HEALTH_BAR = (0, 200, 0)
COLOR_HEALTH_BAR_BG = (100, 0, 0)
COLOR_GOLD = (255, 215, 0)
COLOR_SILVER = (192, 192, 192)
COLOR_BRONZE = (205, 127, 50)
COLOR_WARNING = (255, 165, 0)
COLOR_DANGER = (255, 50, 50)
COLOR_DEAD_ZONE = (80, 20, 20)  # Color for areas outside safe zone

# Obstacle Colors
COLOR_ROCK = (120, 100, 80)
COLOR_PIT = (30, 10, 40)
COLOR_RAMP = (100, 180, 100)
COLOR_MUD = (101, 67, 33)
COLOR_ICE = (173, 216, 230)

# Item Colors
COLOR_ITEM_SPEED = (0, 150, 255)
COLOR_ITEM_DAMAGE = (255, 60, 60)
COLOR_ITEM_HEALTH = (0, 220, 80)
COLOR_ITEM_SHIELD = (255, 220, 50)
COLOR_ITEM_MAGNET = (200, 50, 255)

# Game Mechanics
BOT_HEALTH = 100
PULSE_START_TURN = 50
PULSE_INTERVAL = 300 # Turns between pulses
PULSE_SPEED = 0.8 # Grid units per turn (fast shockwave)
PULSE_DAMAGE = 0.5 # Damage per turn in pulse
ARENA_SHRINK_START_TURN = 100
ARENA_SHRINK_INTERVAL = 40

# Obstacle Types and their effects
# rock: blocks movement (like mini-wall, but breakable with 3 pushes)
# pit: deals 15 damage when stepped on, bot loses next turn
# ramp: launches bot 2 cells in the direction they entered
# mud: bot gets stuck, cannot move next turn
# ice: bot slides and keeps moving in same direction until blocked
OBSTACLE_TYPES = ["rock", "pit", "ramp", "mud", "ice"]
OBSTACLE_COUNTS = {"rock": 12, "pit": 8, "ramp": 6, "mud": 10, "ice": 8}
PIT_DAMAGE = 15
ROCK_BREAK_HITS = 3

# Item/Buff Configuration
ITEM_TYPES = ["speed", "damage", "health", "shield", "magnet"]
ITEM_SPAWN_INTERVAL = 15  # Spawn new items every N turns
ITEM_MAX_ON_FIELD = 8  # Max items on the field at once
ITEM_DANGER_ZONE_CHANCE = 0.4  # 40% chance item spawns in danger zone
BUFF_DURATION = 12  # Turns a buff lasts
SPEED_BUFF_MOVES = 2  # Extra cell per move
DAMAGE_BUFF_MULTIPLIER = 2.0  # Double push damage
HEALTH_PACK_RESTORE = 30  # HP restored
SHIELD_ABSORB = 25  # Damage absorbed
MAGNET_RANGE = 6  # Pull range for magnet

# Enemy Configuration
ENEMY_SKELETON_HEALTH = 50
ENEMY_SKELETON_DETECT_RANGE = 8  # tiles
ENEMY_SKELETON_FIRE_RATE = 10  # turns between shots
ENEMY_SKELETON_KILL_REWARD = 20  # HP restored

ENEMY_SPIDER_HEALTH = 30
ENEMY_SPIDER_MELEE_DAMAGE = 5
ENEMY_SPIDER_POISON_DURATION = 25  # turns (5 seconds at 5 FPS)
ENEMY_SPIDER_POISON_TICK_INTERVAL = 3  # ~500-600ms between ticks at 5 FPS
ENEMY_SPIDER_POISON_DAMAGE = 2  # HP per tick
ENEMY_SPIDER_BITE_COOLDOWN = 8  # ~1.6s between bites
ENEMY_SPIDER_MOVE_COOLDOWN = 3  # Move every ~0.6s at 5 FPS (slower)
ENEMY_SPIDER_KILL_REWARD = 10  # HP restored

ENEMY_GHAST_HEALTH = 80
ENEMY_GHAST_FIRE_RATE = 8   # ~1600ms between fireballs
ENEMY_GHAST_MOVE_COOLDOWN = 5  # Move slowly but visibly (about 1s per step at 5 FPS)
ENEMY_GHAST_FIREBALL_DAMAGE = 12
ENEMY_GHAST_FIREBALL_SPEED = 6  # pixels per frame
ENEMY_GHAST_KILL_REWARD = 20

ARROW_SPEED = 5  # pixels per frame
ARROW_DAMAGE = 10

ENEMY_SPAWN_INITIAL = {"skeleton": 2, "spider": 2, "ghast": 2}
ENEMY_SPAWN_INTERVAL = 50  # turns between respawns
ENEMY_MAX_COUNT = {"skeleton": 3, "spider": 3, "ghast": 2}

# Enemy Textures
SKELETON_TEXTURE_PATH = "assets/textures/skeleton.png"
SPIDER_TEXTURE_PATH = "assets/textures/spider.jpg"
GHAST_TEXTURE_PATH = "assets/textures/NicePng_ghast-png_3709270.png"
FIREBALL_RADIUS = max(6, CELL_SIZE // 3)

# --- Game Classes ---
class Bot:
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
        self.last_damaged_by = None  # Track who last damaged this bot
        
        # Buff system
        self.buffs = {}  # {"speed": turns_remaining, "damage": turns_remaining, ...}
        self.shield_hp = 0  # Shield absorb remaining
        self.stunned = False  # Can't move this turn (from pit/mud)
        self.sliding = None  # Direction of ice slide, None if not sliding
        
        # Validate initial position
        if not (0 <= self.x < GRID_WIDTH and 0 <= self.y < GRID_HEIGHT):
            print(f"Warning: Bot {id} spawned out of bounds at ({self.x}, {self.y})", file=sys.stderr)
            self.x = max(0, min(GRID_WIDTH - 1, self.x))
            self.y = max(0, min(GRID_HEIGHT - 1, self.y))

    def is_alive(self):
        return self.health > 0
    
    def has_buff(self, buff_type):
        return buff_type in self.buffs and self.buffs[buff_type] > 0
    
    def apply_damage(self, amount):
        """Apply damage accounting for shield"""
        if self.shield_hp > 0:
            absorbed = min(self.shield_hp, amount)
            self.shield_hp -= absorbed
            amount -= absorbed
        self.health -= amount
        return amount  # Return actual damage dealt

class BaseEnemy:
    """Base enemy class for AI foes."""
    enemy_counter = 0
    
    def __init__(self, enemy_type, pos, health):
        BaseEnemy.enemy_counter += 1
        self.id = f"{enemy_type}_{BaseEnemy.enemy_counter}"
        self.type = enemy_type
        self.x, self.y = pos
        self.health = health
        self.max_health = health
        self.last_damaged_by = None
        self.target_bot = None
        self.ai_cooldown = 0
    
    def is_alive(self):
        return self.health > 0
    
    def apply_damage(self, amount, attacker_id=None):
        self.health -= amount
        if attacker_id:
            self.last_damaged_by = attacker_id
        return amount
    
    def distance_to(self, x, y):
        return math.sqrt((self.x - x) ** 2 + (self.y - y) ** 2)

class SkeletonEnemy(BaseEnemy):
    def __init__(self, pos):
        super().__init__("skeleton", pos, ENEMY_SKELETON_HEALTH)
        self.patrol_direction = random.choice([(1, 0), (-1, 0), (0, 1), (0, -1)])
    
    def update(self, game, living_bots):
        self.ai_cooldown = max(0, self.ai_cooldown - 1)
        nearest_bot = None
        min_distance = ENEMY_SKELETON_DETECT_RANGE + 1
        
        for bot in living_bots:
            dist = self.distance_to(bot.x, bot.y)
            if dist < min_distance:
                min_distance = dist
                nearest_bot = bot
        
        if nearest_bot and min_distance <= ENEMY_SKELETON_DETECT_RANGE:
            self.target_bot = nearest_bot
            if self.ai_cooldown == 0:
                arrow = Projectile(self.x, self.y, nearest_bot.x, nearest_bot.y, self.id)
                game.projectiles.append(arrow)
                self.ai_cooldown = ENEMY_SKELETON_FIRE_RATE
                game.log_event(f"Skeleton {self.id} shot an arrow at '{nearest_bot.id}'!")
        else:
            self.target_bot = None
            if random.random() < 0.2:
                self.patrol_direction = random.choice([(1, 0), (-1, 0), (0, 1), (0, -1)])
            
            nx = self.x + self.patrol_direction[0]
            ny = self.y + self.patrol_direction[1]
            
            if (0 <= nx < GRID_WIDTH and 0 <= ny < GRID_HEIGHT and
                (nx, ny) not in game.walls and
                (nx, ny) not in game.obstacles):
                self.x, self.y = nx, ny

class PoisonSpider(BaseEnemy):
    def __init__(self, pos):
        super().__init__("spider", pos, ENEMY_SPIDER_HEALTH)
        self.move_cooldown = 0
    
    def update(self, game, living_bots):
        self.ai_cooldown = max(0, self.ai_cooldown - 1)
        self.move_cooldown = max(0, self.move_cooldown - 1)
        nearest_bot = None
        min_distance = float('inf')
        
        for bot in living_bots:
            dist = self.distance_to(bot.x, bot.y)
            if dist < min_distance:
                min_distance = dist
                nearest_bot = bot
        
        if not nearest_bot:
            return
        
        self.target_bot = nearest_bot
        dx = abs(self.x - nearest_bot.x)
        dy = abs(self.y - nearest_bot.y)
        
        if (dx <= 1 and dy == 0) or (dy <= 1 and dx == 0):
            if self.ai_cooldown == 0:
                actual_dmg = nearest_bot.apply_damage(ENEMY_SPIDER_MELEE_DAMAGE)
                nearest_bot.last_damaged_by = self.id
                if not hasattr(nearest_bot, 'status_effects'):
                    nearest_bot.status_effects = {}
                nearest_bot.status_effects['poison'] = {
                    'duration': ENEMY_SPIDER_POISON_DURATION,
                    'tick_interval': ENEMY_SPIDER_POISON_TICK_INTERVAL,
                    'damage': ENEMY_SPIDER_POISON_DAMAGE,
                    'next_tick': ENEMY_SPIDER_POISON_TICK_INTERVAL,
                    'source_id': self.id
                }
                self.ai_cooldown = ENEMY_SPIDER_BITE_COOLDOWN
                game.log_event(f"Spider {self.id} attacked '{nearest_bot.id}' with POISON!")
                game.combat_effects.append({
                    "pos": (self.x, self.y),
                    "time": pygame.time.get_ticks(),
                    "type": "poison",
                    "duration": 700
                })
        else:
            if self.move_cooldown == 0:
                move_x = 1 if nearest_bot.x > self.x else (-1 if nearest_bot.x < self.x else 0)
                move_y = 1 if nearest_bot.y > self.y else (-1 if nearest_bot.y < self.y else 0)
                if move_x != 0 and move_y != 0:
                    if random.random() < 0.5:
                        move_y = 0
                    else:
                        move_x = 0
                if move_x == 0 and move_y == 0:
                    # Nudge toward target if aligned
                    if abs(nearest_bot.x - self.x) > 0:
                        move_x = 1 if nearest_bot.x > self.x else -1
                    elif abs(nearest_bot.y - self.y) > 0:
                        move_y = 1 if nearest_bot.y > self.y else -1
                nx = self.x + move_x
                ny = self.y + move_y
                if (0 <= nx < GRID_WIDTH and 0 <= ny < GRID_HEIGHT and
                    (nx, ny) not in game.walls and
                    (nx, ny) not in game.obstacles):
                    self.x, self.y = nx, ny
                self.move_cooldown = ENEMY_SPIDER_MOVE_COOLDOWN

class Fireball:
    """Fireball projectile fired by Ghasts."""
    def __init__(self, start_x, start_y, target_x, target_y, owner_id):
        self.x = start_x * CELL_SIZE + CELL_SIZE // 2
        self.y = start_y * CELL_SIZE + CELL_SIZE // 2
        self.owner_id = owner_id
        self.damage = ENEMY_GHAST_FIREBALL_DAMAGE
        dx = target_x - start_x
        dy = target_y - start_y
        distance = math.sqrt(dx * dx + dy * dy)
        if distance > 0:
            self.vx = (dx / distance) * ENEMY_GHAST_FIREBALL_SPEED
            self.vy = (dy / distance) * ENEMY_GHAST_FIREBALL_SPEED
        else:
            self.vx = ENEMY_GHAST_FIREBALL_SPEED
            self.vy = 0
        self.angle = math.degrees(math.atan2(dy, dx))
    
    def update(self):
        self.x += self.vx
        self.y += self.vy
    
    def get_grid_pos(self):
        return (int(self.x // CELL_SIZE), int(self.y // CELL_SIZE))
    
    def is_out_of_bounds(self):
        gx, gy = self.get_grid_pos()
        return gx < 0 or gx >= GRID_WIDTH or gy < 0 or gy >= GRID_HEIGHT

class GhastEnemy(BaseEnemy):
    def __init__(self, pos):
        super().__init__("ghast", pos, ENEMY_GHAST_HEALTH)
        self.move_cooldown = 0
    
    def update(self, game, living_bots):
        if not living_bots:
            return
        self.ai_cooldown = max(0, self.ai_cooldown - 1)
        self.move_cooldown = max(0, self.move_cooldown - 1)
        
        # Follow the nearest living bot
        self.target_bot = min(living_bots, key=lambda b: self.distance_to(b.x, b.y))
        
        # Movement: always move toward target, ignoring walls
        if self.move_cooldown == 0:
            dx = self.target_bot.x - self.x
            dy = self.target_bot.y - self.y
            move_x = 0
            move_y = 0
            if abs(dx) >= abs(dy):
                move_x = 1 if dx > 0 else (-1 if dx < 0 else 0)
                move_y = 0 if dx != 0 else (1 if dy > 0 else (-1 if dy < 0 else 0))
            else:
                move_y = 1 if dy > 0 else (-1 if dy < 0 else 0)
                move_x = 0 if dy != 0 else (1 if dx > 0 else (-1 if dx < 0 else 0))
            if move_x == 0 and move_y == 0:
                # Nudge randomly toward target axis if already aligned
                if abs(dx) > abs(dy):
                    move_x = 1 if dx > 0 else -1
                elif abs(dy) > 0:
                    move_y = 1 if dy > 0 else -1
            nx = self.x + move_x
            ny = self.y + move_y
            if 0 <= nx < GRID_WIDTH and 0 <= ny < GRID_HEIGHT:
                self.x, self.y = nx, ny
            self.move_cooldown = ENEMY_GHAST_MOVE_COOLDOWN
        
        # Fireball attack toward the current target snapshot
        if self.ai_cooldown == 0 and self.target_bot and self.target_bot.is_alive():
            target_x, target_y = self.target_bot.x, self.target_bot.y
            fireball = Fireball(self.x, self.y, target_x, target_y, self.id)
            game.fireballs.append(fireball)
            self.ai_cooldown = ENEMY_GHAST_FIRE_RATE
            game.log_event(f"Ghast {self.id} launched a fireball at '{self.target_bot.id}'!")

class Projectile:
    """Arrow projectile fired by Skeletons"""
    def __init__(self, start_x, start_y, target_x, target_y, owner_id):
        self.x = start_x * CELL_SIZE + CELL_SIZE // 2  # Pixel coordinates
        self.y = start_y * CELL_SIZE + CELL_SIZE // 2
        self.owner_id = owner_id
        self.damage = ARROW_DAMAGE
        
        dx = target_x - start_x
        dy = target_y - start_y
        distance = math.sqrt(dx * dx + dy * dy)
        
        if distance > 0:
            self.vx = (dx / distance) * ARROW_SPEED
            self.vy = (dy / distance) * ARROW_SPEED
        else:
            self.vx = ARROW_SPEED
            self.vy = 0
        
        self.angle = math.degrees(math.atan2(dy, dx))
    
    def update(self):
        self.x += self.vx
        self.y += self.vy
    
    def get_grid_pos(self):
        return (int(self.x // CELL_SIZE), int(self.y // CELL_SIZE))
    
    def is_out_of_bounds(self):
        gx, gy = self.get_grid_pos()
        return gx < 0 or gx >= GRID_WIDTH or gy < 0 or gy >= GRID_HEIGHT

class Game:
    def __init__(self):
        pygame.init()
        pygame.font.init()
        pygame.mixer.init()
        self.screen = pygame.display.set_mode((SCREEN_WIDTH, SCREEN_HEIGHT))
        pygame.display.set_caption("Bot Battle Royale: Grid Runners - IEEE & ACM Competition")
        self.clock = pygame.time.Clock()
        self.font_small = pygame.font.SysFont("Consolas", 16)
        self.font_medium = pygame.font.SysFont("Consolas", 20, bold=True)
        self.font_large = pygame.font.SysFont("Consolas", 48, bold=True)
        self.font_title = pygame.font.SysFont("Consolas", 72, bold=True)

        self.bots = []
        self.walls = []
        self.obstacles = {}  # {(x,y): {"type": str, "hp": int (for rocks)}}
        self.items = {}  # {(x,y): {"type": str, "in_danger_zone": bool}}
        self.enemies = []  # List of enemy objects
        self.projectiles = []  # List of Projectile objects (arrows)
        self.fireballs = []  # List of Fireball objects (ghasts)
        self.enemy_sprites = {}  # Cached enemy textures
        self.enemy_spawn_timer = 0  # Timer for enemy respawning
        self.events = []
        self.elimination_messages = []  # For flashing elimination messages
        self.combat_effects = []  # For visual combat effects (position, timestamp, type)
        self.item_effects = []  # For item pickup visual effects
        self.turn = 0
        self.pulse = {"active": False, "radius": 0}
        self.arena_bounds = [0, GRID_WIDTH, 0, GRID_HEIGHT] # min_x, max_x, min_y, max_y
        self.game_state = "INTRO"  # INTRO, COUNTDOWN, PLAYING, GAME_OVER, FINAL_SCORES
        self.countdown_timer = 5
        self.countdown_start_time = None
        self.total_bots = 0
        self.bots_alive = 0
        
        # Load logo and sounds
        self.logo = None
        self.load_logo()
        self.load_sounds()
        self.load_enemy_sprites()
    
    def load_logo(self):
        """Load the competition logo"""
        try:
            logo_path = "assets/logo.png"
            if os.path.exists(logo_path):
                self.logo = pygame.image.load(logo_path)
                print(f"✓ Logo loaded: {logo_path}")
            else:
                print(f"Warning: Logo not found at {logo_path}", file=sys.stderr)
        except Exception as e:
            print(f"Warning: Could not load logo: {e}", file=sys.stderr)
    
    def load_sounds(self):
        """Load sound effects and background music"""
        self.sounds = {
            "kill": None,
            "push": None,
            "background_music": None
        }
        
        try:
            # Load kill sound
            kill_path = "assets/kill_sound.wav"
            if os.path.exists(kill_path):
                self.sounds["kill"] = pygame.mixer.Sound(kill_path)
                self.sounds["kill"].set_volume(0.6)
                print(f"✓ Kill sound loaded: {kill_path}")
        except Exception as e:
            print(f"Warning: Could not load kill sound: {e}", file=sys.stderr)
        
        try:
            # Load push sound
            push_path = "assets/push_sound.wav"
            if os.path.exists(push_path):
                self.sounds["push"] = pygame.mixer.Sound(push_path)
                self.sounds["push"].set_volume(0.4)
                print(f"✓ Push sound loaded: {push_path}")
        except Exception as e:
            print(f"Warning: Could not load push sound: {e}", file=sys.stderr)
        
        try:
            # Load background music
            music_path = "assets/background_music.wav"
            if os.path.exists(music_path):
                pygame.mixer.music.load(music_path)
                pygame.mixer.music.set_volume(0.3)
                print(f"✓ Background music loaded: {music_path}")
        except Exception as e:
            print(f"Warning: Could not load background music: {e}", file=sys.stderr)

    def load_enemy_sprites(self):
        """Load and scale enemy sprites once."""
        def load_sprite(path, scale):
            try:
                if os.path.exists(path):
                    img = pygame.image.load(path).convert_alpha()
                    return pygame.transform.scale(img, scale)
            except Exception as e:
                print(f"Warning: Could not load sprite {path}: {e}", file=sys.stderr)
            return None
        
        self.enemy_sprites["skeleton"] = load_sprite(SKELETON_TEXTURE_PATH, (CELL_SIZE, CELL_SIZE))
        self.enemy_sprites["spider"] = load_sprite(SPIDER_TEXTURE_PATH, (CELL_SIZE, CELL_SIZE))
        ghast_size = (int(CELL_SIZE * 1.5), int(CELL_SIZE * 1.5))
        self.enemy_sprites["ghast"] = load_sprite(GHAST_TEXTURE_PATH, ghast_size)
    
    def play_sound(self, sound_name):
        """Play a sound effect"""
        try:
            if sound_name in self.sounds and self.sounds[sound_name]:
                self.sounds[sound_name].play()
        except Exception as e:
            print(f"Warning: Could not play sound {sound_name}: {e}", file=sys.stderr)
    
    def start_music(self):
        """Start playing background music on loop"""
        try:
            pygame.mixer.music.play(-1)  # -1 means loop indefinitely
        except Exception as e:
            print(f"Warning: Could not start music: {e}", file=sys.stderr)
    
    def stop_music(self):
        """Stop background music"""
        try:
            pygame.mixer.music.stop()
        except Exception as e:
            print(f"Warning: Could not stop music: {e}", file=sys.stderr)

    def load_bots(self):
        """Load all bot files from the bots directory with comprehensive error handling"""
        try:
            bot_files = [f for f in os.listdir("bots") if f.endswith(".py")]
        except FileNotFoundError:
            print("Error: 'bots' directory not found!", file=sys.stderr)
            return
        
        if not bot_files:
            print("Warning: No bot files found in 'bots' directory", file=sys.stderr)
            return
        
        colors = self.generate_bot_colors(len(bot_files))
        spawn_points = self.get_spawn_points(len(bot_files))
        
        if len(spawn_points) < len(bot_files):
            print(f"Warning: Only {len(spawn_points)} spawn points available for {len(bot_files)} bots", file=sys.stderr)
            bot_files = bot_files[:len(spawn_points)]

        for i, filename in enumerate(bot_files):
            bot_id = os.path.splitext(filename)[0]
            try:
                spec = importlib.util.spec_from_file_location(bot_id, os.path.join("bots", filename))
                if spec is None:
                    raise ImportError(f"Could not load module spec for {filename}")
                    
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                
                # Verify the Bot class exists
                if not hasattr(module, 'Bot'):
                    raise AttributeError(f"Bot class not found in {filename}")
                
                # Initialize the bot
                brain = module.Bot(bot_id)
                
                # Verify the bot has take_turn method
                if not hasattr(brain, 'take_turn'):
                    raise AttributeError(f"Bot class in {filename} missing take_turn method")
                
                self.bots.append(Bot(bot_id, brain, colors[i], spawn_points[i]))
                self.log_event(f"'{bot_id}' has entered the arena!")
            except Exception as e:
                print(f"Error loading bot {bot_id}: {e}", file=sys.stderr)
                import traceback
                traceback.print_exc()
        
        self.total_bots = len(self.bots)
        self.bots_alive = self.total_bots
        
        if self.total_bots == 0:
            print("Error: No bots were successfully loaded!", file=sys.stderr)

    def generate_bot_colors(self, n):
        return [self.hsv_to_rgb(i / n, 0.8, 0.9) for i in range(n)]

    def hsv_to_rgb(self, h, s, v):
        if s == 0.0:
            val = int(v * 255)
            return (val, val, val)
        i = int(h*6.0)
        f = (h*6.0) - i
        p = v*(1.0 - s)
        q = v*(1.0 - s*f)
        t = v*(1.0 - s*(1.0 - f))
        i %= 6
        if i == 0:
            r, g, b = v, t, p
        elif i == 1:
            r, g, b = q, v, p
        elif i == 2:
            r, g, b = p, v, t
        elif i == 3:
            r, g, b = p, q, v
        elif i == 4:
            r, g, b = t, p, v
        else:
            r, g, b = v, p, q
        return (int(r * 255), int(g * 255), int(b * 255))

    def hsv_to_rgb_float(self, h, s, v):
        # This method is no longer needed but kept for compatibility
        return self.hsv_to_rgb(h, s, v)

    def get_spawn_points(self, n):
        """Generate spawn points that don't overlap with walls, obstacles, or other spawn points"""
        points = set()
        padding = 5
        max_attempts = 1000  # Prevent infinite loop
        attempts = 0
        
        occupied = set(self.walls) | set(self.obstacles.keys())
        
        while len(points) < n and attempts < max_attempts:
            x = random.randint(padding, GRID_WIDTH - 1 - padding)
            y = random.randint(padding, GRID_HEIGHT - 1 - padding)
            
            # Check if point is not on a wall/obstacle and not already used
            if (x, y) not in occupied and (x, y) not in points:
                points.add((x, y))
            
            attempts += 1
        
        if len(points) < n:
            print(f"Warning: Could only generate {len(points)} spawn points out of {n} requested", file=sys.stderr)
        
        return list(points)
    
    def spawn_enemies(self, skeleton_count=0, spider_count=0, ghast_count=0):
        """Spawn enemies at random valid positions"""
        # Get valid spawn positions (not on walls/obstacles/bots)
        occupied = set(self.walls) | set(self.obstacles.keys())
        occupied |= {(bot.x, bot.y) for bot in self.bots if bot.is_alive()}
        occupied |= {(enemy.x, enemy.y) for enemy in self.enemies if enemy.is_alive()}
        
        padding = 3
        spawn_attempts = 50
        
        # Spawn Skeletons
        for _ in range(skeleton_count):
            for attempt in range(spawn_attempts):
                x = random.randint(padding, GRID_WIDTH - 1 - padding)
                y = random.randint(padding, GRID_HEIGHT - 1 - padding)
                
                if (x, y) not in occupied:
                    skeleton = SkeletonEnemy((x, y))
                    self.enemies.append(skeleton)
                    occupied.add((x, y))
                    self.log_event(f"A Skeleton has appeared at ({x}, {y})!")
                    break
        
        # Spawn Spiders
        for _ in range(spider_count):
            for attempt in range(spawn_attempts):
                x = random.randint(padding, GRID_WIDTH - 1 - padding)
                y = random.randint(padding, GRID_HEIGHT - 1 - padding)
                
                if (x, y) not in occupied:
                    spider = PoisonSpider((x, y))
                    self.enemies.append(spider)
                    occupied.add((x, y))
                    self.log_event(f"A Poisonous Spider has appeared at ({x}, {y})!")
                    break
        
        # Spawn Ghasts
        for _ in range(ghast_count):
            for attempt in range(spawn_attempts):
                x = random.randint(padding, GRID_WIDTH - 1 - padding)
                y = random.randint(padding, GRID_HEIGHT - 1 - padding)
                
                if (x, y) not in occupied:
                    ghast = GhastEnemy((x, y))
                    self.enemies.append(ghast)
                    occupied.add((x, y))
                    self.log_event(f"A Ghast has appeared at ({x}, {y})!")
                    break

    def generate_walls(self, count=20, length=5):
        """Generate walls with validation to ensure they don't block too much space"""
        wall_density_limit = 0.15  # Max 15% of grid can be walls
        max_walls = int(GRID_WIDTH * GRID_HEIGHT * wall_density_limit)
        
        for _ in range(count):
            # Ensure walls stay within bounds with padding
            x = random.randint(5, GRID_WIDTH - 6 - length)
            y = random.randint(5, GRID_HEIGHT - 6 - length)
            
            if random.random() < 0.5:  # Horizontal wall
                for i in range(length):
                    if x + i < GRID_WIDTH - 5:  # Boundary check
                        self.walls.append((x + i, y))
            else:  # Vertical wall
                for i in range(length):
                    if y + i < GRID_HEIGHT - 5:  # Boundary check
                        self.walls.append((x, y + i))
            
            # Stop if we've reached wall density limit
            if len(self.walls) >= max_walls:
                break
        
        # Remove duplicate wall segments
        self.walls = list(set(self.walls))
        print(f"Generated {len(self.walls)} wall segments")

    def generate_obstacles(self):
        """Generate various obstacle types across the map"""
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
        
        print(f"Generated {len(self.obstacles)} obstacles: " + 
              ", ".join(f"{t}={sum(1 for o in self.obstacles.values() if o['type']==t)}" for t in OBSTACLE_TYPES))

    def spawn_items(self):
        """Spawn items on the field, some in danger zone for risk/reward"""
        if len(self.items) >= ITEM_MAX_ON_FIELD:
            return
        
        items_to_spawn = random.randint(1, 3)
        occupied = set(self.walls) | set(self.obstacles.keys()) | set(self.items.keys())
        for b in self.bots:
            if b.is_alive():
                occupied.add((b.x, b.y))
        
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
                    self.log_event(f"{'DANGER ' if in_danger else ''}* {item_type.upper()} item spawned!")
                    break
                attempts += 1

    def apply_item_pickup(self, bot, item):
        """Apply item effect to a bot"""
        item_type = item["type"]
        bot.items_collected += 1
        
        if item_type == "speed":
            bot.buffs["speed"] = BUFF_DURATION
            self.log_event(f"'{bot.id}' got SPEED BOOST!")
        elif item_type == "damage":
            bot.buffs["damage"] = BUFF_DURATION
            self.log_event(f"'{bot.id}' got DAMAGE BOOST!")
        elif item_type == "health":
            bot.health = min(BOT_HEALTH, bot.health + HEALTH_PACK_RESTORE)
            self.log_event(f"'{bot.id}' got HEALTH PACK! +{HEALTH_PACK_RESTORE} HP")
        elif item_type == "shield":
            bot.shield_hp = SHIELD_ABSORB
            bot.buffs["shield"] = BUFF_DURATION
            self.log_event(f"'{bot.id}' got SHIELD! Absorbs {SHIELD_ABSORB} dmg")
        elif item_type == "magnet":
            bot.buffs["magnet"] = BUFF_DURATION
            self.log_event(f"'{bot.id}' got MAGNET! Items attracted!")
        
        self.item_effects.append({
            "pos": (bot.x, bot.y),
            "time": pygame.time.get_ticks(),
            "type": item_type,
            "duration": 800
        })

    def tick_buffs(self):
        """Decrease buff timers each turn"""
        for bot in self.bots:
            if not bot.is_alive():
                continue
            expired = []
            for buff_type, turns in bot.buffs.items():
                bot.buffs[buff_type] = turns - 1
                if bot.buffs[buff_type] <= 0:
                    expired.append(buff_type)
            for buff_type in expired:
                del bot.buffs[buff_type]
                if buff_type == "shield":
                    bot.shield_hp = 0
            bot.stunned = False  # Reset stun each turn (applied fresh by obstacles)

    def apply_magnet_effect(self):
        """Pull items towards bots with magnet buff"""
        for bot in self.bots:
            if not bot.is_alive() or not bot.has_buff("magnet"):
                continue
            if not self.items:
                continue
            nearest_pos = min(self.items.keys(), 
                            key=lambda p: abs(p[0] - bot.x) + abs(p[1] - bot.y))
            dist = abs(nearest_pos[0] - bot.x) + abs(nearest_pos[1] - bot.y)
            if dist <= MAGNET_RANGE and dist > 1:
                item = self.items.pop(nearest_pos)
                dx = 0 if bot.x == nearest_pos[0] else (1 if bot.x > nearest_pos[0] else -1)
                dy = 0 if bot.y == nearest_pos[1] else (1 if bot.y > nearest_pos[1] else -1)
                new_pos = (nearest_pos[0] + dx, nearest_pos[1] + dy)
                if new_pos not in self.walls and new_pos not in self.obstacles and new_pos not in self.items:
                    self.items[new_pos] = item
                else:
                    self.items[nearest_pos] = item

    def handle_obstacle_effect(self, bot, pos):
        """Handle obstacle effects when a bot steps on one"""
        if pos not in self.obstacles:
            return
        obstacle = self.obstacles[pos]
        obs_type = obstacle["type"]
        
        if obs_type == "pit":
            actual_dmg = bot.apply_damage(PIT_DAMAGE)
            bot.stunned = True
            self.log_event(f"'{bot.id}' fell into a PIT! -{PIT_DAMAGE} HP, stunned!")
            self.combat_effects.append({
                "pos": (bot.x, bot.y), "time": pygame.time.get_ticks(),
                "type": "pit_fall", "duration": 600
            })
        elif obs_type == "mud":
            bot.stunned = True
            self.log_event(f"'{bot.id}' got stuck in MUD! Loses next turn!")
            self.combat_effects.append({
                "pos": (bot.x, bot.y), "time": pygame.time.get_ticks(),
                "type": "mud_stuck", "duration": 500
            })
        elif obs_type == "ice":
            bot.sliding = bot.action  # Continue sliding in movement direction
            self.log_event(f"'{bot.id}' is sliding on ICE!")
        elif obs_type == "ramp":
            direction = obstacle["direction"]
            dx, dy = 0, 0
            if direction == "UP": dy = -2
            elif direction == "DOWN": dy = 2
            elif direction == "LEFT": dx = -2
            elif direction == "RIGHT": dx = 2
            
            new_x = max(0, min(GRID_WIDTH - 1, bot.x + dx))
            new_y = max(0, min(GRID_HEIGHT - 1, bot.y + dy))
            
            if (new_x, new_y) not in self.walls:
                target = next((b for b in self.bots if b.is_alive() and b.x == new_x and b.y == new_y and b.id != bot.id), None)
                if not target:
                    bot.x, bot.y = new_x, new_y
                    self.log_event(f"'{bot.id}' launched off a RAMP! -> {direction}")
            self.combat_effects.append({
                "pos": (bot.x, bot.y), "time": pygame.time.get_ticks(),
                "type": "ramp_launch", "duration": 500
            })

    def process_ice_sliding(self):
        """Process bots that are sliding on ice"""
        for bot in self.bots:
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
                (nx, ny) not in self.walls and 
                not any(b.is_alive() and b.x == nx and b.y == ny and b.id != bot.id for b in self.bots)):
                bot.x, bot.y = nx, ny
                # Check if still on ice
                if (nx, ny) in self.obstacles and self.obstacles[(nx, ny)]["type"] == "ice":
                    pass  # Keep sliding
                else:
                    bot.sliding = None
            else:
                bot.sliding = None  # Hit something, stop

    def get_game_state(self, bot):
        """Generate game state dictionary with validation"""
        if bot is None:
            raise ValueError("Bot cannot be None")
        
        # Ensure pulse dictionary has required keys
        if "active" not in self.pulse:
            self.pulse["active"] = False
        if "radius" not in self.pulse:
            self.pulse["radius"] = 0
        
        return {
            "turn": self.turn,
            "arena_size": [GRID_WIDTH, GRID_HEIGHT],
            "walls": list(self.walls) if self.walls else [],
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
                for b in self.bots if b.is_alive() and b.id != bot.id
            ]
        }
    
    def log_event(self, message):
        print(message)
        self.events.append(message)
        if len(self.events) > 5:
            self.events.pop(0)

    def is_obstructed(self, x, y):
        if (x, y) in self.walls: return True
        # Rocks also block movement
        if (x, y) in self.obstacles and self.obstacles[(x, y)]["type"] == "rock":
            return True
        for b in self.bots:
            if b.is_alive() and b.x == x and b.y == y:
                return True
        return False
    
    def update_enemies(self):
        """Update all enemy AI and behavior"""
        living_bots = [b for b in self.bots if b.is_alive()]
        for enemy in [e for e in self.enemies if e.is_alive()]:
            if isinstance(enemy, GhastEnemy):
                # Prevent ghast stacking on bots/enemies; allow wall phasing
                previous_pos = (enemy.x, enemy.y)
                enemy.update(self, living_bots)
                if any(b.is_alive() and b.x == enemy.x and b.y == enemy.y for b in living_bots):
                    enemy.x, enemy.y = previous_pos
                elif any(e != enemy and e.is_alive() and e.x == enemy.x and e.y == enemy.y for e in self.enemies):
                    enemy.x, enemy.y = previous_pos
            else:
                enemy.update(self, living_bots)
    
    def update_projectiles(self):
        """Update all projectiles (arrows)"""
        living_bots = [b for b in self.bots if b.is_alive()]
        projectiles_to_remove = []
        
        for projectile in self.projectiles:
            projectile.update()
            
            # Check if out of bounds
            if projectile.is_out_of_bounds():
                projectiles_to_remove.append(projectile)
                continue
            
            # Check if hit a wall
            gx, gy = projectile.get_grid_pos()
            if (gx, gy) in self.walls:
                projectiles_to_remove.append(projectile)
                continue
            
            # Check if hit a bot
            for bot in living_bots:
                if bot.x == gx and bot.y == gy:
                    actual_dmg = bot.apply_damage(projectile.damage)
                    bot.last_damaged_by = projectile.owner_id
                    self.log_event(f"Arrow hit '{bot.id}' for {actual_dmg} damage!")
                    self.combat_effects.append({
                        "pos": (bot.x, bot.y),
                        "time": pygame.time.get_ticks(),
                        "type": "arrow",
                        "duration": 500
                    })
                    projectiles_to_remove.append(projectile)
                    break
        
        # Remove hit/expired projectiles
        for p in projectiles_to_remove:
            if p in self.projectiles:
                self.projectiles.remove(p)

    def update_fireballs(self):
        """Update ghast fireballs"""
        living_bots = [b for b in self.bots if b.is_alive()]
        fireballs_to_remove = []
        
        for fireball in self.fireballs:
            fireball.update()
            
            if fireball.is_out_of_bounds():
                fireballs_to_remove.append(fireball)
                continue
            
            gx, gy = fireball.get_grid_pos()
            
            if (gx, gy) in self.walls:
                fireballs_to_remove.append(fireball)
                continue
            
            if (gx, gy) in self.obstacles and self.obstacles[(gx, gy)]["type"] == "rock":
                fireballs_to_remove.append(fireball)
                continue
            
            for bot in living_bots:
                if bot.x == gx and bot.y == gy:
                    actual_dmg = bot.apply_damage(fireball.damage)
                    bot.last_damaged_by = fireball.owner_id
                    self.log_event(f"Fireball hit '{bot.id}' for {actual_dmg} damage!")
                    self.combat_effects.append({
                        "pos": (bot.x, bot.y),
                        "time": pygame.time.get_ticks(),
                        "type": "fireball",
                        "duration": 700
                    })
                    fireballs_to_remove.append(fireball)
                    break
        
        for f in fireballs_to_remove:
            if f in self.fireballs:
                self.fireballs.remove(f)

    def update(self):
        self.turn += 1
        living_bots = [b for b in self.bots if b.is_alive()]

        # 0. Tick buffs and spawn items periodically
        self.tick_buffs()
        self.apply_magnet_effect()
        if self.turn % ITEM_SPAWN_INTERVAL == 0:
            self.spawn_items()

        # 1. Get actions from all living bots with enhanced error handling
        for bot in living_bots:
            if bot.stunned:
                bot.action = "STAY"
                self.log_event(f"'{bot.id}' is stunned and can't move!")
                continue
            state = self.get_game_state(bot)
            try:
                action = bot.brain.take_turn(state)
                valid_actions = ["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT",
                               "PUSH_UP", "PUSH_DOWN", "PUSH_LEFT", "PUSH_RIGHT", "STAY"]
                if action not in valid_actions:
                    self.log_event(f"Bot '{bot.id}' returned invalid action '{action}'. Using STAY.")
                    print(f"Warning: Bot {bot.id} returned invalid action: {action}", file=sys.stderr)
                    bot.action = "STAY"
                else:
                    bot.action = action
            except Exception as e:
                self.log_event(f"Bot '{bot.id}' crashed! Action set to STAY.")
                print(f"Error in bot {bot.id}: {e}", file=sys.stderr)
                import traceback
                traceback.print_exc()
                bot.action = "STAY"

        # 2. Execute actions with speed buff support
        moved_bots = set()
        
        for bot in living_bots:
            action = bot.action
            dx, dy = 0, 0
            is_push = "PUSH" in action

            if "UP" in action: dy = -1
            elif "DOWN" in action: dy = 1
            elif "LEFT" in action: dx = -1
            elif "RIGHT" in action: dx = 1

            if dx != 0 or dy != 0:
                # Speed buff: move extra cells
                move_range = 1
                if not is_push and bot.has_buff("speed"):
                    move_range = SPEED_BUFF_MOVES

                for step in range(move_range):
                    nx, ny = bot.x + dx, bot.y + dy

                    if not (self.arena_bounds[0] <= nx < self.arena_bounds[1] and self.arena_bounds[2] <= ny < self.arena_bounds[3]):
                        break
                    if (nx, ny) in self.walls:
                        break

                    # Check for rock obstacle
                    if (nx, ny) in self.obstacles and self.obstacles[(nx, ny)]["type"] == "rock":
                        if is_push:
                            rock = self.obstacles[(nx, ny)]
                            rock["hp"] -= 1
                            if rock["hp"] <= 0:
                                del self.obstacles[(nx, ny)]
                                self.log_event(f"'{bot.id}' broke a ROCK!")
                        break

                    target_bot = next((b for b in living_bots if b.x == nx and b.y == ny), None)
                    target_enemy = next((e for e in self.enemies if e.is_alive() and e.x == nx and e.y == ny), None)

                    if is_push:
                        # Check if pushing an enemy
                        if target_enemy:
                            push_damage = 5
                            if bot.has_buff("damage"):
                                push_damage = int(push_damage * DAMAGE_BUFF_MULTIPLIER)
                            
                            actual_dmg = target_enemy.apply_damage(push_damage, bot.id)
                            bot.pushes += 1
                            bot.damage_dealt += actual_dmg
                            self.play_sound("push")
                            self.combat_effects.append({
                                "pos": (target_enemy.x, target_enemy.y),
                                "time": pygame.time.get_ticks(),
                                "type": "push",
                                "duration": 500
                            })
                            self.log_event(f"'{bot.id}' attacked {target_enemy.type}! -{push_damage} HP" + (" (BOOSTED)" if bot.has_buff("damage") else ""))
                            break  # Push only once
                        elif target_bot:
                            nnx, nny = target_bot.x + dx, target_bot.y + dy
                            push_damage = 5
                            if bot.has_buff("damage"):
                                push_damage = int(push_damage * DAMAGE_BUFF_MULTIPLIER)
                            
                            if not self.is_obstructed(nnx, nny) and (self.arena_bounds[0] <= nnx < self.arena_bounds[1] and self.arena_bounds[2] <= nny < self.arena_bounds[3]):
                                target_bot.x, target_bot.y = nnx, nny
                                bot.pushes += 1
                                moved_bots.add(target_bot.id)
                                actual_dmg = target_bot.apply_damage(push_damage)
                                target_bot.last_damaged_by = bot.id
                                bot.damage_dealt += actual_dmg
                                self.play_sound("push")
                                self.combat_effects.append({
                                    "pos": (target_bot.x, target_bot.y),
                                    "time": pygame.time.get_ticks(),
                                    "type": "push",
                                    "duration": 500
                                })
                                self.log_event(f"'{bot.id}' pushed '{target_bot.id}'! -{push_damage} HP" + (" (BOOSTED)" if bot.has_buff("damage") else ""))
                                # Check if pushed bot lands on obstacle
                                self.handle_obstacle_effect(target_bot, (nnx, nny))
                            elif (nnx, nny) in self.walls or not (self.arena_bounds[0] <= nnx < self.arena_bounds[1] and self.arena_bounds[2] <= nny < self.arena_bounds[3]):
                                wall_damage = 20
                                if bot.has_buff("damage"):
                                    wall_damage = int(wall_damage * DAMAGE_BUFF_MULTIPLIER)
                                actual_dmg = target_bot.apply_damage(wall_damage)
                                target_bot.last_damaged_by = bot.id
                                bot.damage_dealt += actual_dmg
                                self.play_sound("push")
                                self.combat_effects.append({
                                    "pos": (target_bot.x, target_bot.y),
                                    "time": pygame.time.get_ticks(),
                                    "type": "wall_hit",
                                    "duration": 800
                                })
                                self.log_event(f"'{bot.id}' pushed '{target_bot.id}' into a wall! -{wall_damage} HP")
                            elif (nnx, nny) in self.obstacles and self.obstacles[(nnx, nny)]["type"] == "rock":
                                rock_damage = 15
                                if bot.has_buff("damage"):
                                    rock_damage = int(rock_damage * DAMAGE_BUFF_MULTIPLIER)
                                actual_dmg = target_bot.apply_damage(rock_damage)
                                target_bot.last_damaged_by = bot.id
                                bot.damage_dealt += actual_dmg
                                self.log_event(f"'{bot.id}' pushed '{target_bot.id}' into a ROCK! -{rock_damage} HP")
                                rock = self.obstacles[(nnx, nny)]
                                rock["hp"] -= 1
                                if rock["hp"] <= 0:
                                    del self.obstacles[(nnx, nny)]
                        break  # Push only once
                    else:  # Is move
                        if not target_bot:
                            bot.x, bot.y = nx, ny
                            moved_bots.add(bot.id)
                            
                            # Check for item pickup
                            if (nx, ny) in self.items:
                                self.apply_item_pickup(bot, self.items.pop((nx, ny)))
                            
                            # Check for obstacle effects
                            self.handle_obstacle_effect(bot, (nx, ny))
                            
                            # If stunned by obstacle, stop moving further
                            if bot.stunned:
                                break
                        else:
                            break  # Can't move through other bot
        
        # 2.5 Process ice sliding
        self.process_ice_sliding()
        
        # 2.6 Update Enemies and Projectiles
        self.update_enemies()
        self.update_projectiles()
        self.update_fireballs()
        
        # 2.7 Spawn new enemies periodically
        self.enemy_spawn_timer += 1
        if self.enemy_spawn_timer >= ENEMY_SPAWN_INTERVAL:
            self.enemy_spawn_timer = 0
            # Count current enemies
            skeleton_count = sum(1 for e in self.enemies if e.type == "skeleton" and e.is_alive())
            spider_count = sum(1 for e in self.enemies if e.type == "spider" and e.is_alive())
            ghast_count = sum(1 for e in self.enemies if e.type == "ghast" and e.is_alive())
            
            # Spawn if under limit
            spawn_skeleton = 1 if skeleton_count < ENEMY_MAX_COUNT["skeleton"] else 0
            spawn_spider = 1 if spider_count < ENEMY_MAX_COUNT["spider"] else 0
            spawn_ghast = 1 if ghast_count < ENEMY_MAX_COUNT["ghast"] else 0
            
            if spawn_skeleton > 0 or spawn_spider > 0 or spawn_ghast > 0:
                self.spawn_enemies(spawn_skeleton, spawn_spider, spawn_ghast)
        
        # 3. Update Pulse
        # if self.turn > PULSE_START_TURN and self.turn % PULSE_INTERVAL == 0:
        #     self.pulse["active"] = True
        #     self.pulse["radius"] = 0
        #     self.log_event("⚠ PULSE INITIATED! ⚠")

        if (self.turn == PULSE_START_TURN) or \
           (self.turn > PULSE_START_TURN and (self.turn - PULSE_START_TURN) % PULSE_INTERVAL == 0):
            self.pulse["active"] = True
            self.pulse["radius"] = 0
            self.log_event("⚠ PULSE INITIATED! ⚠")

        if self.pulse["active"]:
            self.pulse["radius"] += PULSE_SPEED
            center_x, center_y = GRID_WIDTH / 2, GRID_HEIGHT / 2
            
            for bot in living_bots:
                dist_from_center = math.sqrt((bot.x - center_x)**2 + (bot.y - center_y)**2)
                if dist_from_center <= self.pulse["radius"]:
                    # Improved wall cover check - bot must be directly adjacent to a wall
                    is_safe = False
                    for dx, dy in [(-1,0), (1,0), (0,-1), (0,1)]:
                        if (bot.x + dx, bot.y + dy) in self.walls:
                            is_safe = True
                            break
                    if not is_safe:
                        bot.apply_damage(PULSE_DAMAGE)
                        bot.last_damaged_by = "pulse"  # Track pulse as damage source
                        self.log_event(f"'{bot.id}' was hit by the pulse! -{PULSE_DAMAGE} HP")

            if self.pulse["radius"] > max(GRID_WIDTH, GRID_HEIGHT):
                self.pulse["active"] = False

        # 4. Shrink Arena
        if self.turn > ARENA_SHRINK_START_TURN and self.turn % ARENA_SHRINK_INTERVAL == 0:
            if self.arena_bounds[0] < self.arena_bounds[1] - 2:
                self.arena_bounds[0] += 1
                self.arena_bounds[1] -= 1
                self.log_event("⚠ Arena is shrinking! ⚠")
            if self.arena_bounds[2] < self.arena_bounds[3] - 2:
                self.arena_bounds[2] += 1
                self.arena_bounds[3] -= 1
        
        # Apply damage to bots outside safe zone
        for bot in living_bots:
            if not (self.arena_bounds[0] <= bot.x < self.arena_bounds[1] and 
                    self.arena_bounds[2] <= bot.y < self.arena_bounds[3]):
                zone_damage = 10
                bot.apply_damage(zone_damage)
                self.log_event(f"'{bot.id}' took {zone_damage} damage from the danger zone!")
        
        # 4.5 Process poison status effects
        for bot in living_bots:
            if hasattr(bot, 'status_effects') and 'poison' in bot.status_effects:
                poison = bot.status_effects['poison']
                poison['next_tick'] -= 1
                
                if poison['next_tick'] <= 0:
                    # Apply poison damage
                    actual_dmg = bot.apply_damage(poison['damage'])
                    bot.last_damaged_by = poison['source_id']
                    self.log_event(f"'{bot.id}' took {actual_dmg} poison damage!")
                    poison['next_tick'] = poison['tick_interval']
                
                # Decrement duration
                poison['duration'] -= 1
                if poison['duration'] <= 0:
                    del bot.status_effects['poison']
                    self.log_event(f"'{bot.id}' is no longer poisoned!")
        
        # 4.6 Check for enemy deaths and award rewards
        for enemy in list(self.enemies):
            if enemy.health <= 0:
                # Find the bot that killed this enemy
                if enemy.last_damaged_by:
                    killer_bot = next((b for b in self.bots if b.id == enemy.last_damaged_by and b.is_alive()), None)
                    if killer_bot:
                        # Award HP reward
                        if enemy.type == "skeleton":
                            reward_hp = ENEMY_SKELETON_KILL_REWARD
                        elif enemy.type == "spider":
                            reward_hp = ENEMY_SPIDER_KILL_REWARD
                        else:
                            reward_hp = ENEMY_GHAST_KILL_REWARD
                        killer_bot.health = min(BOT_HEALTH, killer_bot.health + reward_hp)
                        self.log_event(f"'{killer_bot.id}' killed {enemy.type} and gained {reward_hp} HP!")
                        self.play_sound("kill")
                        self.combat_effects.append({
                            "pos": (enemy.x, enemy.y),
                            "time": pygame.time.get_ticks(),
                            "type": "explosion",
                            "duration": 800
                        })
                
                # Remove dead enemy
                self.enemies.remove(enemy)
        
        # 5. Check for deaths and update placements
        for bot in living_bots:
            if bot.health <= 0:
                bot.health = 0
                bot.elimination_turn = self.turn
                bot.placement = self.bots_alive
                self.bots_alive -= 1
                
                # Play kill sound
                self.play_sound("kill")
                
                # Award kill credit to the bot that last damaged this one
                if bot.last_damaged_by:
                    killer = next((b for b in self.bots if b.id == bot.last_damaged_by), None)
                    if killer:
                        killer.kills += 1
                        self.add_elimination_message(f"'{bot.id}' ELIMINATED by '{killer.id}'!")
                        self.log_event(f"💀 '{bot.id}' ELIMINATED by '{killer.id}'! (Rank #{bot.placement})")
                    else:
                        self.add_elimination_message(f"'{bot.id}' has been ELIMINATED!")
                        self.log_event(f"💀 '{bot.id}' ELIMINATED! (Rank #{bot.placement})")
                else:
                    self.add_elimination_message(f"'{bot.id}' has been ELIMINATED!")
                    self.log_event(f"💀 '{bot.id}' ELIMINATED! (Rank #{bot.placement})")
    
    def add_elimination_message(self, message):
        """Add a flashing elimination message"""
        self.elimination_messages.append({
            "message": message,
            "time": pygame.time.get_ticks(),
            "duration": 3000  # 3 seconds
        })

    def draw(self):
        if self.game_state == "INTRO":
            self.draw_intro_screen()
        elif self.game_state == "COUNTDOWN":
            self.draw_countdown_screen()
        elif self.game_state == "PLAYING":
            self.draw_gameplay()
        elif self.game_state == "GAME_OVER":
            self.draw_game_over_screen()
        elif self.game_state == "FINAL_SCORES":
            self.draw_final_scores()
        
        pygame.display.flip()
    
    def draw_intro_screen(self):
        """Draw the introduction screen before the game starts"""
        self.screen.fill(COLOR_BACKGROUND)
        
        # Display logo if available
        if self.logo:
            # Scale logo to fit nicely at the top
            logo_width = min(self.logo.get_width(), SCREEN_WIDTH - 100)
            if logo_width > 0 and self.logo.get_width() > 0:
                logo_height = int(self.logo.get_height() * (logo_width / self.logo.get_width()))
                scaled_logo = pygame.transform.scale(self.logo, (logo_width, logo_height))
                logo_rect = scaled_logo.get_rect(center=(SCREEN_WIDTH / 2, 200))
                self.screen.blit(scaled_logo, logo_rect)
                
                # IEEE & ACM collaboration text
                collab_font = pygame.font.SysFont("Arial", 24, bold=True)
                collab_text = "An IEEE × ACM Collaboration"
                collab_surf = collab_font.render(collab_text, True, COLOR_GOLD)
                collab_rect = collab_surf.get_rect(center=(SCREEN_WIDTH / 2, 380))
                self.screen.blit(collab_surf, collab_rect)
                
                y_start = 430
            else:
                # Logo loaded but invalid dimensions, use fallback
                self.logo = None
        else:
            # Fallback to text-based title if logo not found
            title_surf = self.font_title.render("BOT BATTLE ROYALE", True, COLOR_GOLD)
            title_rect = title_surf.get_rect(center=(SCREEN_WIDTH / 2, 150))
            self.screen.blit(title_surf, title_rect)
            
            subtitle_surf = self.font_large.render("GRID RUNNERS", True, COLOR_TEXT)
            subtitle_rect = subtitle_surf.get_rect(center=(SCREEN_WIDTH / 2, 220))
            self.screen.blit(subtitle_surf, subtitle_rect)
            
            # IEEE & ACM collaboration text
            collab_font = pygame.font.SysFont("Arial", 28, bold=True)
            collab_text = "IEEE × ACM Competition"
            collab_surf = collab_font.render(collab_text, True, COLOR_GOLD)
            collab_rect = collab_surf.get_rect(center=(SCREEN_WIDTH / 2, 270))
            self.screen.blit(collab_surf, collab_rect)
            
            y_start = 320
        
        # Participating bots
        y_offset = y_start
        participants_title = self.font_medium.render("COMPETITORS:", True, COLOR_WARNING)
        self.screen.blit(participants_title, (SCREEN_WIDTH / 2 - 100, y_offset))
        y_offset += 40
        
        for bot in self.bots:
            bot_text = self.font_small.render(f"• {bot.id}", True, bot.color)
            self.screen.blit(bot_text, (SCREEN_WIDTH / 2 - 100, y_offset))
            y_offset += 25
        
        # Instructions
        y_offset += 20
        inst_surf = self.font_medium.render("Press SPACE to Start", True, (100, 255, 100))
        inst_rect = inst_surf.get_rect(center=(SCREEN_WIDTH / 2, y_offset))
        # Blinking effect
        if (pygame.time.get_ticks() // 500) % 2:
            self.screen.blit(inst_surf, inst_rect)
    
    def draw_countdown_screen(self):
        """Draw countdown before battle starts"""
        self.screen.fill(COLOR_BACKGROUND)
        
        if self.countdown_start_time is None:
            self.countdown_start_time = pygame.time.get_ticks()
        
        elapsed = (pygame.time.get_ticks() - self.countdown_start_time) / 1000
        remaining = max(0, self.countdown_timer - int(elapsed))
        
        if remaining > 0:
            countdown_surf = self.font_title.render(str(remaining), True, COLOR_DANGER)
            countdown_rect = countdown_surf.get_rect(center=(SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2))
            self.screen.blit(countdown_surf, countdown_rect)
            
            text_surf = self.font_medium.render("Battle begins in...", True, COLOR_TEXT)
            text_rect = text_surf.get_rect(center=(SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 100))
            self.screen.blit(text_surf, text_rect)
        else:
            fight_surf = self.font_title.render("FIGHT!", True, COLOR_GOLD)
            fight_rect = fight_surf.get_rect(center=(SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2))
            self.screen.blit(fight_surf, fight_rect)
            
            if elapsed > self.countdown_timer + 1:
                self.game_state = "PLAYING"
    
    def draw_gameplay(self):
        """Draw the main gameplay screen"""
        self.screen.fill(COLOR_BACKGROUND)
        self.draw_grid()
        self.draw_obstacles()
        self.draw_walls()
        self.draw_items()
        self.draw_pulse()
        self.draw_combat_effects()
        self.draw_enemies()
        self.draw_projectiles()
        self.draw_fireballs()
        self.draw_item_effects()
        self.draw_bots()
        self.draw_enhanced_scoreboard()
        self.draw_events()
        self.draw_elimination_messages()
        
        # Check for game over
        living_bots = [b for b in self.bots if b.is_alive()]
        if len(living_bots) <= 1:
            if living_bots:
                living_bots[0].placement = 1
            self.game_state = "GAME_OVER"
    
    def draw_game_over_screen(self):
        """Draw the initial game over screen with winner announcement"""
        self.draw_gameplay()  # Keep the game state visible
        
        # Semi-transparent overlay
        s = pygame.Surface((SCREEN_WIDTH, SCREEN_HEIGHT), pygame.SRCALPHA)
        s.fill((10, 10, 20, 200))
        self.screen.blit(s, (0, 0))
        
        living_bots = [b for b in self.bots if b.is_alive()]
        
        if living_bots:
            winner = living_bots[0]
            # Winner announcement
            text = f"🏆 '{winner.id}' WINS! 🏆"
            text_surf = self.font_large.render(text, True, COLOR_GOLD)
            text_rect = text_surf.get_rect(center=(SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 50))
            
            # Pulsing effect
            scale = 1.0 + 0.1 * math.sin(pygame.time.get_ticks() / 200)
            scaled_surf = pygame.transform.scale(text_surf, 
                                                 (int(text_rect.width * scale), 
                                                  int(text_rect.height * scale)))
            scaled_rect = scaled_surf.get_rect(center=(SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 50))
            self.screen.blit(scaled_surf, scaled_rect)
            
            # Stats
            stats_y = SCREEN_HEIGHT / 2 + 50
            stats = [
                f"Final Health: {int(winner.health)}",
                f"Kills: {winner.kills}",
                f"Pushes: {winner.pushes}",
                f"Damage Dealt: {winner.damage_dealt}",
                f"Items Collected: {winner.items_collected}",
                f"Survived: {self.turn} turns"
            ]
            for stat in stats:
                stat_surf = self.font_medium.render(stat, True, COLOR_TEXT)
                stat_rect = stat_surf.get_rect(center=(SCREEN_WIDTH / 2, stats_y))
                self.screen.blit(stat_surf, stat_rect)
                stats_y += 30
        else:
            text_surf = self.font_large.render("NO SURVIVORS", True, COLOR_DANGER)
            text_rect = text_surf.get_rect(center=(SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2))
            self.screen.blit(text_surf, text_rect)
        
        # Instruction
        inst_surf = self.font_small.render("Press SPACE for Final Scores", True, COLOR_WARNING)
        inst_rect = inst_surf.get_rect(center=(SCREEN_WIDTH / 2, SCREEN_HEIGHT - 50))
        if (pygame.time.get_ticks() // 500) % 2:
            self.screen.blit(inst_surf, inst_rect)
    
    def draw_final_scores(self):
        """Draw comprehensive final scores and rankings"""
        self.screen.fill(COLOR_BACKGROUND)
        
        # Title
        title_surf = self.font_large.render("FINAL STANDINGS", True, COLOR_GOLD)
        title_rect = title_surf.get_rect(center=(SCREEN_WIDTH / 2, 50))
        self.screen.blit(title_surf, title_rect)
        
        # Sort bots by placement
        sorted_bots = sorted(self.bots, key=lambda b: b.placement if b.placement else 999)
        
        # Draw rankings
        y_offset = 120
        for i, bot in enumerate(sorted_bots):
            if bot.placement is None:
                continue
                
            # Rank with medal colors
            rank_color = COLOR_TEXT
            rank_text = f"#{bot.placement}"
            if bot.placement == 1:
                rank_color = COLOR_GOLD
                rank_text = "🥇 #1"
            elif bot.placement == 2:
                rank_color = COLOR_SILVER
                rank_text = "🥈 #2"
            elif bot.placement == 3:
                rank_color = COLOR_BRONZE
                rank_text = "🥉 #3"
            
            # Rank
            rank_surf = self.font_medium.render(rank_text, True, rank_color)
            self.screen.blit(rank_surf, (100, y_offset))
            
            # Bot name
            name_surf = self.font_medium.render(bot.id[:20], True, bot.color)
            self.screen.blit(name_surf, (220, y_offset))
            
            # Stats
            stats_text = f"HP: {int(bot.health):3d} | Pushes: {bot.pushes:2d} | Dmg: {bot.damage_dealt:3d} | Kills: {bot.kills} | Items: {bot.items_collected}"
            if bot.elimination_turn:
                stats_text += f" | Elim Turn: {bot.elimination_turn}"
            stats_surf = self.font_small.render(stats_text, True, COLOR_TEXT)
            self.screen.blit(stats_surf, (450, y_offset + 5))
            
            y_offset += 35
        
        # Competition summary
        y_offset += 20
        summary_title = self.font_medium.render("COMPETITION SUMMARY", True, COLOR_WARNING)
        self.screen.blit(summary_title, (100, y_offset))
        y_offset += 35
        
        summary_stats = [
            f"Total Competitors: {self.total_bots}",
            f"Total Turns: {self.turn}",
            f"Pulses Released: {(self.turn - PULSE_START_TURN) // PULSE_INTERVAL if self.turn > PULSE_START_TURN else 0}",
            f"Arena Shrinks: {(self.turn - ARENA_SHRINK_START_TURN) // ARENA_SHRINK_INTERVAL if self.turn > ARENA_SHRINK_START_TURN else 0}"
        ]
        
        for stat in summary_stats:
            stat_surf = self.font_small.render(stat, True, COLOR_TEXT)
            self.screen.blit(stat_surf, (120, y_offset))
            y_offset += 25
        
        # Exit instruction
        exit_surf = self.font_small.render("Press ESC to Exit", True, (150, 150, 150))
        exit_rect = exit_surf.get_rect(center=(SCREEN_WIDTH / 2, SCREEN_HEIGHT - 30))
        self.screen.blit(exit_surf, exit_rect)

    def draw_grid(self):
        # Draw base grid
        for x in range(0, GRID_WIDTH * CELL_SIZE, CELL_SIZE):
            pygame.draw.line(self.screen, COLOR_GRID, (x, 0), (x, SCREEN_HEIGHT))
        for y in range(0, SCREEN_HEIGHT, CELL_SIZE):
            pygame.draw.line(self.screen, COLOR_GRID, (0, y), (GRID_WIDTH * CELL_SIZE, y))
        
        # Draw danger zones (areas outside safe arena bounds) with animated effect
        danger_alpha = int(100 + 50 * abs(pygame.time.get_ticks() % 1000 - 500) / 500)
        
        # Top danger zone
        if self.arena_bounds[2] > 0:
            danger_surf = pygame.Surface((GRID_WIDTH * CELL_SIZE, self.arena_bounds[2] * CELL_SIZE), pygame.SRCALPHA)
            danger_surf.fill(COLOR_DEAD_ZONE + (danger_alpha,))
            self.screen.blit(danger_surf, (0, 0))
            
        # Bottom danger zone
        if self.arena_bounds[3] < GRID_HEIGHT:
            bottom_y = self.arena_bounds[3] * CELL_SIZE
            danger_surf = pygame.Surface((GRID_WIDTH * CELL_SIZE, SCREEN_HEIGHT - bottom_y), pygame.SRCALPHA)
            danger_surf.fill(COLOR_DEAD_ZONE + (danger_alpha,))
            self.screen.blit(danger_surf, (0, bottom_y))
            
        # Left danger zone
        if self.arena_bounds[0] > 0:
            danger_surf = pygame.Surface((self.arena_bounds[0] * CELL_SIZE, SCREEN_HEIGHT), pygame.SRCALPHA)
            danger_surf.fill(COLOR_DEAD_ZONE + (danger_alpha,))
            self.screen.blit(danger_surf, (0, 0))
            
        # Right danger zone
        if self.arena_bounds[1] < GRID_WIDTH:
            right_x = self.arena_bounds[1] * CELL_SIZE
            danger_surf = pygame.Surface((GRID_WIDTH * CELL_SIZE - right_x, SCREEN_HEIGHT), pygame.SRCALPHA)
            danger_surf.fill(COLOR_DEAD_ZONE + (danger_alpha,))
            self.screen.blit(danger_surf, (right_x, 0))
        
        # Draw shrinking arena bounds with glowing animated border
        bounds_rect = pygame.Rect(self.arena_bounds[0] * CELL_SIZE, self.arena_bounds[2] * CELL_SIZE,
                                  (self.arena_bounds[1] - self.arena_bounds[0]) * CELL_SIZE,
                                  (self.arena_bounds[3] - self.arena_bounds[2]) * CELL_SIZE)
        
        # Animated pulsing border
        pulse_intensity = int(200 + 55 * abs(pygame.time.get_ticks() % 1000 - 500) / 500)
        border_color = (pulse_intensity, int(pulse_intensity * 0.4), 0)
        
        # Draw multiple border lines for glow effect
        for i in range(3):
            pygame.draw.rect(self.screen, border_color, bounds_rect, 3 - i)
        
        # Add corner markers for better visibility
        corner_size = 20
        corner_thickness = 4
        # Top-left corner
        pygame.draw.line(self.screen, COLOR_WARNING, 
                        (bounds_rect.left, bounds_rect.top), 
                        (bounds_rect.left + corner_size, bounds_rect.top), corner_thickness)
        pygame.draw.line(self.screen, COLOR_WARNING, 
                        (bounds_rect.left, bounds_rect.top), 
                        (bounds_rect.left, bounds_rect.top + corner_size), corner_thickness)
        # Top-right corner
        pygame.draw.line(self.screen, COLOR_WARNING, 
                        (bounds_rect.right, bounds_rect.top), 
                        (bounds_rect.right - corner_size, bounds_rect.top), corner_thickness)
        pygame.draw.line(self.screen, COLOR_WARNING, 
                        (bounds_rect.right, bounds_rect.top), 
                        (bounds_rect.right, bounds_rect.top + corner_size), corner_thickness)
        # Bottom-left corner
        pygame.draw.line(self.screen, COLOR_WARNING, 
                        (bounds_rect.left, bounds_rect.bottom), 
                        (bounds_rect.left + corner_size, bounds_rect.bottom), corner_thickness)
        pygame.draw.line(self.screen, COLOR_WARNING, 
                        (bounds_rect.left, bounds_rect.bottom), 
                        (bounds_rect.left, bounds_rect.bottom - corner_size), corner_thickness)
        # Bottom-right corner
        pygame.draw.line(self.screen, COLOR_WARNING, 
                        (bounds_rect.right, bounds_rect.bottom), 
                        (bounds_rect.right - corner_size, bounds_rect.bottom), corner_thickness)
        pygame.draw.line(self.screen, COLOR_WARNING, 
                        (bounds_rect.right, bounds_rect.bottom), 
                        (bounds_rect.right, bounds_rect.bottom - corner_size), corner_thickness)


    def draw_walls(self):
        for x, y in self.walls:
            pygame.draw.rect(self.screen, COLOR_WALL, (x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE))

    def draw_obstacles(self):
        """Draw obstacles with distinct, intuitive visuals per type"""
        for (x, y), obs in self.obstacles.items():
            px, py = x * CELL_SIZE, y * CELL_SIZE
            cx, cy = px + CELL_SIZE // 2, py + CELL_SIZE // 2
            obs_type = obs["type"]
            
            if obs_type == "rock":
                hp = obs.get("hp", ROCK_BREAK_HITS)
                # Shadow beneath
                pygame.draw.ellipse(self.screen, (40, 35, 30), (px + 3, py + CELL_SIZE - 6, CELL_SIZE - 6, 6))
                # Main rock body - irregular polygon
                rock_points = [
                    (px + 5, py + CELL_SIZE - 4), (px + 2, py + 12),
                    (px + 6, py + 4), (px + 13, py + 2),
                    (px + CELL_SIZE - 5, py + 3), (px + CELL_SIZE - 2, py + 10),
                    (px + CELL_SIZE - 3, py + CELL_SIZE - 4), (px + 12, py + CELL_SIZE - 2)
                ]
                pygame.draw.polygon(self.screen, COLOR_ROCK, rock_points)
                pygame.draw.polygon(self.screen, (90, 75, 60), rock_points, 2)
                # Highlight edge
                pygame.draw.line(self.screen, (160, 140, 120), (px + 6, py + 5), (px + 13, py + 3), 2)
                # Crack marks based on damage
                if hp < ROCK_BREAK_HITS:
                    for i in range(ROCK_BREAK_HITS - hp):
                        crack_x = px + 7 + i * 6
                        pygame.draw.lines(self.screen, (50, 40, 30), False, [
                            (crack_x, py + 6), (crack_x + 2, py + 12),
                            (crack_x - 1, py + 18), (crack_x + 3, py + CELL_SIZE - 5)
                        ], 2)
            
            elif obs_type == "pit":
                # Deep hole with concentric depth rings
                pygame.draw.rect(self.screen, (25, 8, 35), (px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2))
                pygame.draw.ellipse(self.screen, (60, 25, 70), (px + 2, py + 2, CELL_SIZE - 4, CELL_SIZE - 4))
                pygame.draw.ellipse(self.screen, (40, 15, 50), (px + 5, py + 5, CELL_SIZE - 10, CELL_SIZE - 10))
                pygame.draw.ellipse(self.screen, (10, 2, 15), (px + 8, py + 8, CELL_SIZE - 16, CELL_SIZE - 16))
                # Danger spokes
                for angle in range(0, 360, 45):
                    rad = math.radians(angle)
                    ex = cx + int(10 * math.cos(rad))
                    ey = cy + int(10 * math.sin(rad))
                    ix = cx + int(6 * math.cos(rad))
                    iy = cy + int(6 * math.sin(rad))
                    pygame.draw.line(self.screen, (180, 50, 60), (ix, iy), (ex, ey), 1)
            
            elif obs_type == "ramp":
                # Green ramp with thick directional chevrons
                pygame.draw.rect(self.screen, (80, 150, 80), (px + 2, py + 2, CELL_SIZE - 4, CELL_SIZE - 4))
                pygame.draw.rect(self.screen, (60, 120, 60), (px + 2, py + 2, CELL_SIZE - 4, CELL_SIZE - 4), 2)
                direction = obs.get("direction", "UP")
                if direction == "UP":
                    for off in [0, 6]:
                        pygame.draw.lines(self.screen, (255, 255, 255), False, [
                            (px + 6, cy + 2 + off), (cx, py + 5 + off), (px + CELL_SIZE - 6, cy + 2 + off)
                        ], 3)
                elif direction == "DOWN":
                    for off in [0, -6]:
                        pygame.draw.lines(self.screen, (255, 255, 255), False, [
                            (px + 6, cy - 2 + off), (cx, py + CELL_SIZE - 5 + off), (px + CELL_SIZE - 6, cy - 2 + off)
                        ], 3)
                elif direction == "LEFT":
                    for off in [0, 6]:
                        pygame.draw.lines(self.screen, (255, 255, 255), False, [
                            (cx + 2 + off, py + 6), (px + 5 + off, cy), (cx + 2 + off, py + CELL_SIZE - 6)
                        ], 3)
                elif direction == "RIGHT":
                    for off in [0, -6]:
                        pygame.draw.lines(self.screen, (255, 255, 255), False, [
                            (cx - 2 + off, py + 6), (px + CELL_SIZE - 5 + off, cy), (cx - 2 + off, py + CELL_SIZE - 6)
                        ], 3)
            
            elif obs_type == "mud":
                # Brown muddy area with streaks and bubbles
                pygame.draw.rect(self.screen, COLOR_MUD, (px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2))
                pygame.draw.line(self.screen, (80, 50, 25), (px + 3, py + 8), (px + CELL_SIZE - 3, py + 10), 2)
                pygame.draw.line(self.screen, (80, 50, 25), (px + 5, py + 16), (px + CELL_SIZE - 5, py + 15), 2)
                for bx, by in [(px + 7, py + 6), (px + 16, py + 12), (px + 10, py + 19), (px + 19, py + 7)]:
                    pygame.draw.circle(self.screen, (130, 90, 50), (bx, by), 3)
                    pygame.draw.circle(self.screen, (150, 110, 70), (bx - 1, by - 1), 1)
                pygame.draw.rect(self.screen, (80, 50, 25), (px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2), 2)
            
            elif obs_type == "ice":
                # Crystalline ice tile with facets and sparkles
                pygame.draw.rect(self.screen, COLOR_ICE, (px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2))
                # Crystal facet lines from corners to center
                pygame.draw.line(self.screen, (200, 230, 255), (px + 3, py + 3), (cx, cy), 1)
                pygame.draw.line(self.screen, (200, 230, 255), (px + CELL_SIZE - 3, py + 3), (cx, cy), 1)
                pygame.draw.line(self.screen, (200, 230, 255), (px + 3, py + CELL_SIZE - 3), (cx, cy), 1)
                pygame.draw.line(self.screen, (200, 230, 255), (px + CELL_SIZE - 3, py + CELL_SIZE - 3), (cx, cy), 1)
                # Bright sparkle dots
                for sx, sy in [(px + 7, py + 7), (px + 18, py + 10), (px + 10, py + 18)]:
                    pygame.draw.circle(self.screen, (240, 250, 255), (sx, sy), 2)
                pygame.draw.rect(self.screen, (200, 230, 255), (px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2), 2)

    def draw_items(self):
        """Draw collectible items with glowing effect and intuitive icons"""
        current_time = pygame.time.get_ticks()
        glow_phase = math.sin(current_time / 300) * 0.3 + 0.7
        bob = int(math.sin(current_time / 400) * 2)
        
        item_colors = {
            "speed": COLOR_ITEM_SPEED,
            "damage": COLOR_ITEM_DAMAGE,
            "health": COLOR_ITEM_HEALTH,
            "shield": COLOR_ITEM_SHIELD,
            "magnet": COLOR_ITEM_MAGNET,
        }
        
        for (x, y), item in self.items.items():
            px, py = x * CELL_SIZE, y * CELL_SIZE
            ix = px + CELL_SIZE // 2
            iy = py + CELL_SIZE // 2 + bob
            color = item_colors.get(item["type"], (255, 255, 255))
            gr = int(min(255, color[0] * glow_phase))
            gg = int(min(255, color[1] * glow_phase))
            gb = int(min(255, color[2] * glow_phase))
            gc = (gr, gg, gb)
            
            # Outer glow
            glow_surf = pygame.Surface((CELL_SIZE + 12, CELL_SIZE + 12), pygame.SRCALPHA)
            pygame.draw.circle(glow_surf, gc + (50,),
                             (CELL_SIZE // 2 + 6, CELL_SIZE // 2 + 6), CELL_SIZE // 2 + 4)
            self.screen.blit(glow_surf, (px - 6, py - 6 + bob))
            
            itype = item["type"]
            if itype == "speed":
                # Lightning bolt
                bolt = [
                    (ix + 2, iy - 9), (ix - 3, iy - 1),
                    (ix + 1, iy - 1), (ix - 3, iy + 9),
                    (ix + 3, iy + 1), (ix - 1, iy + 1)
                ]
                pygame.draw.polygon(self.screen, gc, bolt)
                pygame.draw.polygon(self.screen, (255, 255, 255), bolt, 2)
            elif itype == "damage":
                # Sword shape
                pygame.draw.line(self.screen, gc, (ix, iy - 9), (ix, iy + 5), 3)
                pygame.draw.line(self.screen, gc, (ix - 5, iy - 2), (ix + 5, iy - 2), 3)
                pygame.draw.line(self.screen, (255, 255, 255), (ix, iy + 5), (ix, iy + 9), 2)
                pygame.draw.circle(self.screen, (255, 255, 255), (ix, iy - 9), 2)
            elif itype == "health":
                # Red cross
                pygame.draw.rect(self.screen, gc, (ix - 2, iy - 8, 5, 16))
                pygame.draw.rect(self.screen, gc, (ix - 8, iy - 2, 16, 5))
                pygame.draw.rect(self.screen, (255, 255, 255), (ix - 2, iy - 8, 5, 16), 1)
                pygame.draw.rect(self.screen, (255, 255, 255), (ix - 8, iy - 2, 16, 5), 1)
            elif itype == "shield":
                # Shield crest
                pts = [
                    (ix, iy - 9), (ix + 8, iy - 5),
                    (ix + 7, iy + 2), (ix, iy + 9),
                    (ix - 7, iy + 2), (ix - 8, iy - 5)
                ]
                pygame.draw.polygon(self.screen, gc, pts)
                pygame.draw.polygon(self.screen, (255, 255, 255), pts, 2)
                pygame.draw.line(self.screen, (255, 255, 200), (ix, iy - 5), (ix, iy + 4), 2)
            elif itype == "magnet":
                # Horseshoe magnet
                pygame.draw.arc(self.screen, gc,
                               (ix - 7, iy - 8, 14, 14), 0, math.pi, 4)
                pygame.draw.line(self.screen, (255, 80, 80), (ix - 7, iy - 1), (ix - 7, iy + 7), 4)
                pygame.draw.line(self.screen, (80, 80, 255), (ix + 7, iy - 1), (ix + 7, iy + 7), 4)
            
            # Danger zone indicator
            if item.get("in_danger_zone"):
                pygame.draw.rect(self.screen, COLOR_DANGER, (px, py, CELL_SIZE, CELL_SIZE), 2)

    def draw_item_effects(self):
        """Draw visual effects when items are picked up"""
        current_time = pygame.time.get_ticks()
        self.item_effects = [e for e in self.item_effects if current_time - e["time"] < e["duration"]]
        
        item_colors = {
            "speed": COLOR_ITEM_SPEED, "damage": COLOR_ITEM_DAMAGE,
            "health": COLOR_ITEM_HEALTH, "shield": COLOR_ITEM_SHIELD,
            "magnet": COLOR_ITEM_MAGNET,
        }
        
        for effect in self.item_effects:
            elapsed = current_time - effect["time"]
            x, y = effect["pos"]
            px = x * CELL_SIZE + CELL_SIZE // 2
            py = y * CELL_SIZE + CELL_SIZE // 2
            alpha = int(255 * (1 - elapsed / effect["duration"]))
            radius = int(CELL_SIZE * (1 + elapsed / effect["duration"] * 2))
            color = item_colors.get(effect["type"], (255, 255, 255))
            
            effect_surf = pygame.Surface((radius * 2, radius * 2), pygame.SRCALPHA)
            pygame.draw.circle(effect_surf, color + (alpha,), (radius, radius), radius, 3)
            self.screen.blit(effect_surf, (px - radius, py - radius))

    def draw_pulse(self):
        if self.pulse["active"]:
            center_px = int(GRID_WIDTH / 2 * CELL_SIZE)
            center_py = int(GRID_HEIGHT / 2 * CELL_SIZE)
            radius_px = int(self.pulse["radius"] * CELL_SIZE)
            
            if radius_px < 2:
                return
            
            size = radius_px * 2 + 20
            pulse_surface = pygame.Surface((size, size), pygame.SRCALPHA)
            pcx, pcy = size // 2, size // 2
            
            # Outer faint fill
            if radius_px > 10:
                pygame.draw.circle(pulse_surface, (255, 50, 120, 25), (pcx, pcy), radius_px)
            # Main bright ring
            pygame.draw.circle(pulse_surface, (255, 0, 100, 180), (pcx, pcy), radius_px, 5)
            # Secondary inner ring
            inner_r = max(2, radius_px - 10)
            pygame.draw.circle(pulse_surface, (255, 80, 150, 120), (pcx, pcy), inner_r, 3)
            # Tertiary faint ring
            third_r = max(2, radius_px - 20)
            if third_r > 2:
                pygame.draw.circle(pulse_surface, (255, 150, 200, 50), (pcx, pcy), third_r, 2)
            # Center flash
            flash = max(4, min(20, radius_px // 4))
            pygame.draw.circle(pulse_surface, (255, 200, 220, 100), (pcx, pcy), flash)
            pygame.draw.circle(pulse_surface, (255, 255, 255, 150), (pcx, pcy), max(2, flash // 2))
            
            self.screen.blit(pulse_surface, (center_px - size // 2, center_py - size // 2))
    
    def draw_combat_effects(self):
        """Draw visual effects for combat actions"""
        current_time = pygame.time.get_ticks()
        valid_effects = []
        for effect in self.combat_effects:
            if not isinstance(effect, dict):
                continue
            if current_time - effect.get("time", 0) < effect.get("duration", 0):
                valid_effects.append(effect)
        self.combat_effects = valid_effects
        
        for effect in self.combat_effects:
            elapsed = current_time - effect["time"]
            x, y = effect["pos"]
            px, py = x * CELL_SIZE + CELL_SIZE // 2, y * CELL_SIZE + CELL_SIZE // 2
            
            # Calculate alpha based on time elapsed
            alpha = int(255 * (1 - elapsed / effect["duration"]))
            
            if effect["type"] == "push":
                # Orange impact circle
                radius = int(CELL_SIZE * (1 + elapsed / effect["duration"]))
                impact_surf = pygame.Surface((radius * 2, radius * 2), pygame.SRCALPHA)
                pygame.draw.circle(impact_surf, (255, 165, 0, alpha), (radius, radius), radius, 3)
                self.screen.blit(impact_surf, (px - radius, py - radius))
            elif effect["type"] == "wall_hit":
                # Red explosion effect
                radius = int(CELL_SIZE * (1.5 + elapsed / effect["duration"]))
                explosion_surf = pygame.Surface((radius * 2, radius * 2), pygame.SRCALPHA)
                pygame.draw.circle(explosion_surf, (255, 0, 0, alpha), (radius, radius), radius, 4)
                pygame.draw.circle(explosion_surf, (255, 100, 0, alpha // 2), (radius, radius), radius // 2)
                self.screen.blit(explosion_surf, (px - radius, py - radius))
            elif effect["type"] == "fireball":
                radius = int(FIREBALL_RADIUS * 2)
                fb_surf = pygame.Surface((radius * 2, radius * 2), pygame.SRCALPHA)
                pygame.draw.circle(fb_surf, (255, 120, 40, alpha), (radius, radius), radius, 4)
                pygame.draw.circle(fb_surf, (255, 200, 80, max(0, alpha - 40)), (radius, radius), radius // 2)
                self.screen.blit(fb_surf, (px - radius, py - radius))

    def draw_enemies(self):
        """Draw all enemies with sprites and health bars."""
        for enemy in self.enemies:
            if not enemy.is_alive():
                continue
            px, py = enemy.x * CELL_SIZE, enemy.y * CELL_SIZE
            sprite = self.enemy_sprites.get(enemy.type)
            draw_x, draw_y = px, py
            bar_width = CELL_SIZE
            if sprite:
                ox = px
                oy = py
                if enemy.type == "ghast":
                    ox -= (sprite.get_width() - CELL_SIZE) // 2
                    oy -= (sprite.get_height() - CELL_SIZE) // 2
                draw_x, draw_y = ox, oy
                bar_width = sprite.get_width()
                self.screen.blit(sprite, (draw_x, draw_y))
            else:
                color = (255, 255, 255)
                if enemy.type == "skeleton":
                    color = (200, 200, 220)
                elif enemy.type == "spider":
                    color = (120, 20, 20)
                elif enemy.type == "ghast":
                    color = (230, 230, 240)
                size = CELL_SIZE if enemy.type != "ghast" else int(CELL_SIZE * 1.5)
                bar_width = size
                if enemy.type == "ghast":
                    draw_x = px - (size - CELL_SIZE) // 2
                    draw_y = py - (size - CELL_SIZE) // 2
                else:
                    draw_x, draw_y = px, py
                pygame.draw.rect(self.screen, color, (draw_x + 4, draw_y + 4, size - 8, size - 8), border_radius=4)
            
            # Health bar
            health_ratio = max(0, enemy.health / enemy.max_health)
            hb_x = draw_x
            hb_y = draw_y - 6
            pygame.draw.rect(self.screen, COLOR_HEALTH_BAR_BG, (hb_x, hb_y, bar_width, 4))
            pygame.draw.rect(self.screen, COLOR_HEALTH_BAR, (hb_x, hb_y, int(bar_width * health_ratio), 4))
            pygame.draw.rect(self.screen, (255, 255, 255), (hb_x, hb_y, bar_width, 4), 1)

    def draw_projectiles(self):
        """Draw skeleton arrows."""
        for projectile in self.projectiles:
            px, py = projectile.x, projectile.y
            arrow_rect = pygame.Rect(px - 4, py - 2, 8, 4)
            pygame.draw.rect(self.screen, (200, 200, 200), arrow_rect)
            head_points = [
                (px + 4, py),
                (px + 8, py - 3),
                (px + 8, py + 3)
            ]
            pygame.draw.polygon(self.screen, (255, 255, 255), head_points)

    def draw_fireballs(self):
        """Draw ghast fireballs as glowing orbs."""
        for fireball in self.fireballs:
            px, py = int(fireball.x), int(fireball.y)
            radius = FIREBALL_RADIUS
            fb_surf = pygame.Surface((radius * 4, radius * 4), pygame.SRCALPHA)
            center = (radius * 2, radius * 2)
            pygame.draw.circle(fb_surf, (255, 180, 80, 160), center, radius * 2)
            pygame.draw.circle(fb_surf, (255, 90, 30, 220), center, radius)
            pygame.draw.circle(fb_surf, (255, 230, 160, 255), center, max(2, radius // 2))
            self.screen.blit(fb_surf, (px - radius * 2, py - radius * 2))

    def draw_bots(self):
        """Draw bots with unique visuals per personality type and clear buff indicators"""
        current_time = pygame.time.get_ticks()
        
        def get_bot_style(bot_id):
            bid = bot_id.lower()
            if "aggressive" in bid or "berserker" in bid:
                return "aggressive"
            elif "defensive" in bid or "survivor" in bid:
                return "defensive"
            elif "hunter" in bid:
                return "hunter"
            elif "champion" in bid or "tactician" in bid:
                return "champion"
            elif "daredevil" in bid:
                return "daredevil"
            elif "scavenger" in bid:
                return "scavenger"
            elif "opportunist" in bid:
                return "opportunist"
            elif "random" in bid:
                return "random"
            elif "wall" in bid:
                return "wall_hugger"
            else:
                return "default"
        
        for bot in self.bots:
            if bot.is_alive():
                x, y = bot.x * CELL_SIZE, bot.y * CELL_SIZE
                cx, cy = x + CELL_SIZE // 2, y + CELL_SIZE // 2
                style = get_bot_style(bot.id)
                poisoned = hasattr(bot, "status_effects") and "poison" in bot.status_effects
                
                if poisoned:
                    poison_surf = pygame.Surface((CELL_SIZE + 10, CELL_SIZE + 10), pygame.SRCALPHA)
                    pygame.draw.rect(poison_surf, (60, 200, 60, 70), (5, 5, CELL_SIZE, CELL_SIZE), border_radius=8)
                    pygame.draw.rect(poison_surf, (120, 255, 120, 120), (5, 5, CELL_SIZE, CELL_SIZE), 2, border_radius=8)
                    self.screen.blit(poison_surf, (x - 5, y - 5))
                
                # --- Buff auras BEHIND the bot ---
                if bot.has_buff("magnet"):
                    mag_surf = pygame.Surface((CELL_SIZE + 16, CELL_SIZE + 16), pygame.SRCALPHA)
                    pr = 14 + int(math.sin(current_time / 200) * 3)
                    pygame.draw.circle(mag_surf, (200, 50, 255, 60), (CELL_SIZE // 2 + 8, CELL_SIZE // 2 + 8), pr, 2)
                    self.screen.blit(mag_surf, (x - 8, y - 8))
                
                if bot.has_buff("speed"):
                    trail_surf = pygame.Surface((CELL_SIZE + 12, CELL_SIZE + 12), pygame.SRCALPHA)
                    for i in range(3):
                        lx = 3 + i * 3
                        pygame.draw.line(trail_surf, (0, 150, 255, 100 - i * 30),
                                         (lx, 4), (lx, CELL_SIZE + 8), 2)
                    self.screen.blit(trail_surf, (x - 6, y - 6))
                
                # --- Bot body based on style ---
                if style == "aggressive":
                    body_pts = [
                        (cx, y + 1), (x + CELL_SIZE - 3, y + 3),
                        (x + CELL_SIZE - 1, cy), (x + CELL_SIZE - 3, y + CELL_SIZE - 3),
                        (cx, y + CELL_SIZE - 1), (x + 3, y + CELL_SIZE - 3),
                        (x + 1, cy), (x + 3, y + 3)
                    ]
                    pygame.draw.polygon(self.screen, bot.color, body_pts)
                    pygame.draw.polygon(self.screen, (255, 255, 255), body_pts, 2)
                    # Angry eyes
                    pygame.draw.line(self.screen, (255, 50, 50), (cx - 5, cy - 3), (cx - 2, cy - 1), 2)
                    pygame.draw.line(self.screen, (255, 50, 50), (cx + 2, cy - 1), (cx + 5, cy - 3), 2)
                
                elif style == "defensive":
                    pygame.draw.rect(self.screen, bot.color, (x + 3, y + 3, CELL_SIZE - 6, CELL_SIZE - 6), border_radius=6)
                    pygame.draw.rect(self.screen, (255, 255, 255), (x + 3, y + 3, CELL_SIZE - 6, CELL_SIZE - 6), 2, border_radius=6)
                    pygame.draw.arc(self.screen, (200, 200, 255), (cx - 4, cy - 4, 8, 8), 0.5, 2.6, 2)
                
                elif style == "hunter":
                    diamond = [(cx, y + 2), (x + CELL_SIZE - 2, cy), (cx, y + CELL_SIZE - 2), (x + 2, cy)]
                    pygame.draw.polygon(self.screen, bot.color, diamond)
                    pygame.draw.polygon(self.screen, (255, 255, 255), diamond, 2)
                    pygame.draw.line(self.screen, (255, 0, 0), (cx - 4, cy), (cx + 4, cy), 1)
                    pygame.draw.line(self.screen, (255, 0, 0), (cx, cy - 4), (cx, cy + 4), 1)
                
                elif style == "champion":
                    pygame.draw.rect(self.screen, bot.color, (x + 2, y + 4, CELL_SIZE - 4, CELL_SIZE - 6))
                    pygame.draw.rect(self.screen, (255, 215, 0), (x + 2, y + 4, CELL_SIZE - 4, CELL_SIZE - 6), 2)
                    crown_y = y + 2
                    pygame.draw.polygon(self.screen, (255, 215, 0), [
                        (x + 4, y + 6), (x + 7, crown_y), (cx - 1, y + 5),
                        (cx, crown_y - 1), (cx + 1, y + 5), (x + CELL_SIZE - 7, crown_y),
                        (x + CELL_SIZE - 4, y + 6)
                    ])
                
                elif style == "daredevil":
                    flame = [
                        (cx, y + 1), (x + CELL_SIZE - 3, y + 5),
                        (x + CELL_SIZE - 2, cy + 2), (x + CELL_SIZE - 4, y + CELL_SIZE - 3),
                        (cx + 2, y + CELL_SIZE - 1), (cx - 2, y + CELL_SIZE - 1),
                        (x + 4, y + CELL_SIZE - 3), (x + 2, cy + 2), (x + 3, y + 5)
                    ]
                    pygame.draw.polygon(self.screen, bot.color, flame)
                    pygame.draw.polygon(self.screen, (255, 165, 0), flame, 2)
                    pygame.draw.circle(self.screen, (255, 200, 100), (cx, cy + 1), 4)
                
                elif style == "scavenger":
                    pygame.draw.circle(self.screen, bot.color, (cx, cy), CELL_SIZE // 2 - 2)
                    pygame.draw.polygon(self.screen, COLOR_BACKGROUND, [
                        (cx, cy), (cx + 12, cy - 6), (cx + 12, cy + 6)
                    ])
                    pygame.draw.circle(self.screen, (255, 255, 255), (cx, cy), CELL_SIZE // 2 - 2, 2)
                    pygame.draw.circle(self.screen, (255, 255, 255), (cx + 1, cy - 5), 3)
                    pygame.draw.circle(self.screen, (0, 0, 0), (cx + 2, cy - 5), 1)
                
                elif style == "opportunist":
                    tri = [(cx, y + 2), (x + CELL_SIZE - 2, y + CELL_SIZE - 2), (x + 2, y + CELL_SIZE - 2)]
                    pygame.draw.polygon(self.screen, bot.color, tri)
                    pygame.draw.polygon(self.screen, (255, 255, 255), tri, 2)
                    pygame.draw.circle(self.screen, (255, 255, 255), (cx - 3, cy - 1), 3)
                    pygame.draw.circle(self.screen, (255, 255, 255), (cx + 3, cy - 1), 3)
                    ed = int(math.sin(current_time / 500) * 2)
                    pygame.draw.circle(self.screen, (0, 0, 0), (cx - 3 + ed, cy - 1), 1)
                    pygame.draw.circle(self.screen, (0, 0, 0), (cx + 3 + ed, cy - 1), 1)
                
                elif style == "wall_hugger":
                    pygame.draw.rect(self.screen, bot.color, (x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4))
                    pygame.draw.rect(self.screen, (180, 180, 180), (x + 1, y + 1, CELL_SIZE - 2, CELL_SIZE - 2), 3)
                    pygame.draw.line(self.screen, (200, 200, 200), (x + 2, cy), (x + CELL_SIZE - 2, cy), 1)
                    pygame.draw.line(self.screen, (200, 200, 200), (cx, y + 2), (cx, cy), 1)
                    pygame.draw.line(self.screen, (200, 200, 200), (cx - 5, cy), (cx - 5, y + CELL_SIZE - 2), 1)
                
                elif style == "random":
                    pygame.draw.circle(self.screen, bot.color, (cx, cy), CELL_SIZE // 2 - 2)
                    pygame.draw.circle(self.screen, (255, 255, 255), (cx, cy), CELL_SIZE // 2 - 2, 2)
                    pygame.draw.arc(self.screen, (255, 255, 255), (cx - 4, cy - 7, 8, 8), 0.5, 3.5, 2)
                    pygame.draw.circle(self.screen, (255, 255, 255), (cx, cy + 4), 1)
                
                else:
                    pygame.draw.rect(self.screen, bot.color, (x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4))
                    pygame.draw.rect(self.screen, (255, 255, 255), (x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4), 2)
                
                # --- Buff overlay indicators ---
                if bot.has_buff("damage"):
                    dmg_surf = pygame.Surface((CELL_SIZE + 4, CELL_SIZE + 4), pygame.SRCALPHA)
                    pygame.draw.rect(dmg_surf, (255, 60, 60, 100), (0, 0, CELL_SIZE + 4, CELL_SIZE + 4), 3)
                    self.screen.blit(dmg_surf, (x - 2, y - 2))
                    # Tiny sword icon top-right
                    pygame.draw.line(self.screen, (255, 80, 80), (x + CELL_SIZE - 4, y + 2), (x + CELL_SIZE - 4, y + 8), 2)
                    pygame.draw.line(self.screen, (255, 80, 80), (x + CELL_SIZE - 6, y + 4), (x + CELL_SIZE - 2, y + 4), 2)
                
                if bot.has_buff("shield") and bot.shield_hp > 0:
                    shield_surf = pygame.Surface((CELL_SIZE + 12, CELL_SIZE + 12), pygame.SRCALPHA)
                    pygame.draw.circle(shield_surf, (255, 220, 50, 70),
                                       (CELL_SIZE // 2 + 6, CELL_SIZE // 2 + 6), CELL_SIZE // 2 + 4, 3)
                    self.screen.blit(shield_surf, (x - 6, y - 6))
                
                # Stunned indicator
                if bot.stunned:
                    for i in range(3):
                        sx = cx - 8 + i * 8
                        sy = y - 4 + int(math.sin(current_time / 150 + i) * 2)
                        pygame.draw.circle(self.screen, (255, 255, 100), (sx, sy), 2)
                
                # Health bar
                bar_width = CELL_SIZE
                bar_height = 5
                pygame.draw.rect(self.screen, COLOR_HEALTH_BAR_BG, (x, y - 10, bar_width, bar_height))
                health_ratio = bot.health / BOT_HEALTH
                health_color = COLOR_HEALTH_BAR
                if health_ratio < 0.3:
                    health_color = COLOR_DANGER
                elif health_ratio < 0.6:
                    health_color = COLOR_WARNING
                pygame.draw.rect(self.screen, health_color, (x, y - 10, int(bar_width * health_ratio), bar_height))
                pygame.draw.rect(self.screen, (255, 255, 255), (x, y - 10, bar_width, bar_height), 1)
                
                # Shield bar
                if bot.shield_hp > 0:
                    shield_ratio = bot.shield_hp / SHIELD_ABSORB
                    pygame.draw.rect(self.screen, COLOR_ITEM_SHIELD, (x, y - 4, int(bar_width * shield_ratio), 3))
                
                # Name
                name_display = bot.id[:8] if len(bot.id) > 8 else bot.id
                name_surf = self.font_small.render(name_display, True, COLOR_TEXT)
                name_x = x + (CELL_SIZE - name_surf.get_width()) // 2
                self.screen.blit(name_surf, (name_x, y - 26))
    
    def draw_elimination_messages(self):
        """Draw flashing elimination messages"""
        current_time = pygame.time.get_ticks()
        # Remove expired messages
        self.elimination_messages = [msg for msg in self.elimination_messages 
                                     if current_time - msg["time"] < msg["duration"]]
        
        # Draw active messages
        y_offset = 100
        for msg in self.elimination_messages:
            elapsed = current_time - msg["time"]
            # Fade out effect
            alpha = 255 - int((elapsed / msg["duration"]) * 255)
            # Flash effect
            if (elapsed // 200) % 2:
                text_surf = self.font_large.render(msg["message"], True, COLOR_DANGER)
                text_surf.set_alpha(alpha)
                text_rect = text_surf.get_rect(center=(GRID_WIDTH * CELL_SIZE / 2, y_offset))
                
                # Background for better visibility
                bg_surf = pygame.Surface((text_rect.width + 20, text_rect.height + 10), pygame.SRCALPHA)
                bg_surf.fill((0, 0, 0, 150))
                bg_rect = bg_surf.get_rect(center=text_rect.center)
                self.screen.blit(bg_surf, bg_rect)
                
                self.screen.blit(text_surf, text_rect)
            y_offset += 60

    def draw_enhanced_scoreboard(self):
        """Draw enhanced scoreboard with detailed buff indicators"""
        sb_x = GRID_WIDTH * CELL_SIZE + 20
        sb_width = 360
        
        # Title
        title_surf = self.font_medium.render("═══ SCOREBOARD ═══", True, COLOR_GOLD)
        self.screen.blit(title_surf, (sb_x, 20))
        
        # Game info
        turn_surf = self.font_small.render(f"Turn: {self.turn}", True, COLOR_TEXT)
        self.screen.blit(turn_surf, (sb_x, 50))
        
        alive_surf = self.font_small.render(f"Alive: {self.bots_alive}/{self.total_bots}", True, COLOR_TEXT)
        self.screen.blit(alive_surf, (sb_x, 70))
        
        # Pulse warning
        if self.pulse["active"]:
            pulse_text = f"⚠ PULSE ACTIVE ⚠"
            pulse_surf = self.font_small.render(pulse_text, True, COLOR_DANGER)
            self.screen.blit(pulse_surf, (sb_x, 90))
            radius_text = f"Radius: {int(self.pulse['radius'])}"
            radius_surf = self.font_small.render(radius_text, True, COLOR_WARNING)
            self.screen.blit(radius_surf, (sb_x, 105))
        else:
            next_pulse = PULSE_START_TURN + ((self.turn - PULSE_START_TURN) // PULSE_INTERVAL + 1) * PULSE_INTERVAL
            if self.turn < PULSE_START_TURN:
                next_pulse = PULSE_START_TURN
            if next_pulse - self.turn <= 20 and self.turn >= PULSE_START_TURN - 20:
                warning_text = f"Next Pulse: {next_pulse - self.turn}"
                warning_surf = self.font_small.render(warning_text, True, COLOR_WARNING)
                self.screen.blit(warning_surf, (sb_x, 90))
        
        # Bot rankings
        rankings_y = 140
        rankings_title = self.font_small.render("Rankings:", True, COLOR_TEXT)
        self.screen.blit(rankings_title, (sb_x, rankings_y))
        rankings_y += 25
        
        sorted_bots = sorted(self.bots, key=lambda b: (not b.is_alive(), -b.health))
        
        buff_labels = {"speed": ("SPD", COLOR_ITEM_SPEED), "damage": ("DMG", COLOR_ITEM_DAMAGE),
                       "shield": ("SHD", COLOR_ITEM_SHIELD), "magnet": ("MAG", COLOR_ITEM_MAGNET)}
        
        for i, bot in enumerate(sorted_bots[:10]):
            color = bot.color if bot.is_alive() else (100, 100, 100)
            
            # Rank
            rank_surf = self.font_small.render(f"{i+1}.", True, color)
            self.screen.blit(rank_surf, (sb_x, rankings_y))
            
            # Bot name
            name_display = bot.id[:12] if len(bot.id) > 12 else bot.id
            name_surf = self.font_small.render(f"{name_display}", True, color)
            self.screen.blit(name_surf, (sb_x + 30, rankings_y))
            
            # Health number
            health_text = f"{int(bot.health):3d}"
            health_surf = self.font_small.render(health_text, True, color)
            self.screen.blit(health_surf, (sb_x + 180, rankings_y))
            
            # Mini health bar
            bar_x = sb_x + 220
            bar_width = 100
            bar_height = 10
            pygame.draw.rect(self.screen, COLOR_HEALTH_BAR_BG, (bar_x, rankings_y + 3, bar_width, bar_height))
            if bot.is_alive():
                health_ratio = bot.health / BOT_HEALTH
                health_color = COLOR_HEALTH_BAR
                if health_ratio < 0.3:
                    health_color = COLOR_DANGER
                elif health_ratio < 0.6:
                    health_color = COLOR_WARNING
                pygame.draw.rect(self.screen, health_color, (bar_x, rankings_y + 3, int(bar_width * health_ratio), bar_height))
            pygame.draw.rect(self.screen, (255, 255, 255), (bar_x, rankings_y + 3, bar_width, bar_height), 1)
            
            # Buff tags on the next line (under the bot name)
            if bot.is_alive():
                active_buffs = [(label, clr) for btype, (label, clr) in buff_labels.items() if bot.has_buff(btype)]
                if active_buffs:
                    buff_draw_x = sb_x + 30
                    for label, clr in active_buffs:
                        # Colored tag background
                        tag_w = 32
                        tag_h = 12
                        tag_surf = pygame.Surface((tag_w, tag_h), pygame.SRCALPHA)
                        pygame.draw.rect(tag_surf, clr + (120,), (0, 0, tag_w, tag_h), border_radius=3)
                        pygame.draw.rect(tag_surf, clr + (200,), (0, 0, tag_w, tag_h), 1, border_radius=3)
                        self.screen.blit(tag_surf, (buff_draw_x, rankings_y + 17))
                        # Label text
                        tag_text = self.font_small.render(label, True, (255, 255, 255))
                        self.screen.blit(tag_text, (buff_draw_x + 3, rankings_y + 15))
                        buff_draw_x += tag_w + 4
                    rankings_y += 16  # Extra space for buff row
            
            rankings_y += 22
        
        # Legend at bottom
        if len(self.bots) > 10:
            more_text = f"... and {len(self.bots) - 10} more"
            more_surf = self.font_small.render(more_text, True, (150, 150, 150))
            self.screen.blit(more_surf, (sb_x, rankings_y))
            rankings_y += 25
        
        # Obstacle & Item Legend
        legend_y = max(rankings_y + 10, SCREEN_HEIGHT - 260)
        legend_title = self.font_small.render("── Legend ──", True, COLOR_GOLD)
        self.screen.blit(legend_title, (sb_x, legend_y))
        legend_y += 20
        
        obstacles_legend = [
            (COLOR_ROCK, "Rock (breakable)"),
            (COLOR_PIT, "Pit (damage+stun)"),
            (COLOR_RAMP, "Ramp (launch)"),
            (COLOR_MUD, "Mud (sticky)"),
            (COLOR_ICE, "Ice (sliding)"),
        ]
        for clr, txt in obstacles_legend:
            pygame.draw.rect(self.screen, clr, (sb_x, legend_y + 1, 12, 12))
            pygame.draw.rect(self.screen, (255, 255, 255), (sb_x, legend_y + 1, 12, 12), 1)
            lbl = self.font_small.render(txt, True, (200, 200, 200))
            self.screen.blit(lbl, (sb_x + 16, legend_y))
            legend_y += 18
        
        legend_y += 6
        items_legend = [
            (COLOR_ITEM_SPEED, "⚡ Speed Buff"),
            (COLOR_ITEM_DAMAGE, "⚔ Damage Buff"),
            (COLOR_ITEM_HEALTH, "✚ Health Pack"),
            (COLOR_ITEM_SHIELD, "◇ Shield"),
            (COLOR_ITEM_MAGNET, "◎ Magnet"),
        ]
        for clr, txt in items_legend:
            pygame.draw.circle(self.screen, clr, (sb_x + 6, legend_y + 7), 5)
            pygame.draw.circle(self.screen, (255, 255, 255), (sb_x + 6, legend_y + 7), 5, 1)
            lbl = self.font_small.render(txt, True, (200, 200, 200))
            self.screen.blit(lbl, (sb_x + 16, legend_y))
            legend_y += 18

    def draw_scoreboard(self):
        """Legacy scoreboard method - redirects to enhanced version"""
        self.draw_enhanced_scoreboard()

    def draw_events(self):
        """Draw recent events log"""
        ev_x = 20
        ev_y = GRID_HEIGHT * CELL_SIZE - 120
        
        # Background for better visibility
        bg_rect = pygame.Rect(ev_x - 5, ev_y - 5, 600, 115)
        bg_surf = pygame.Surface((bg_rect.width, bg_rect.height), pygame.SRCALPHA)
        bg_surf.fill((0, 0, 0, 180))
        self.screen.blit(bg_surf, bg_rect)
        
        title_surf = self.font_small.render("═══ Recent Events ═══", True, COLOR_WARNING)
        self.screen.blit(title_surf, (ev_x, ev_y))
        for i, event in enumerate(self.events[-5:]):  # Show last 5 events
            event_surf = self.font_small.render(event, True, (200, 200, 200))
            self.screen.blit(event_surf, (ev_x, ev_y + 20 + i * 18))

    def run(self):
        # Generate walls FIRST, then obstacles, then spawn bots to avoid conflicts
        self.generate_walls()
        self.generate_obstacles()
        self.load_bots()
        # Spawn initial items
        self.spawn_items()
        # Spawn initial enemies
        self.spawn_enemies(
            skeleton_count=ENEMY_SPAWN_INITIAL["skeleton"],
            spider_count=ENEMY_SPAWN_INITIAL["spider"],
            ghast_count=ENEMY_SPAWN_INITIAL.get("ghast", 0)
        )
        
        if not self.bots:
            print("No bots found in the 'bots' directory. Exiting.", file=sys.stderr)
            return

        running = True
        game_over_timer = 0
        music_started = False
        
        while running:
            for event in pygame.event.get():
                if event.type == pygame.QUIT:
                    running = False
                elif event.type == pygame.KEYDOWN:
                    if event.key == pygame.K_ESCAPE:
                        running = False
                    elif event.key == pygame.K_SPACE:
                        if self.game_state == "INTRO":
                            self.game_state = "COUNTDOWN"
                            # Start background music when game starts
                            if not music_started:
                                self.start_music()
                                music_started = True
                        elif self.game_state == "GAME_OVER":
                            self.game_state = "FINAL_SCORES"
            
            # Update game logic based on state
            if self.game_state == "PLAYING":
                self.update()
            
            # Draw current state
            self.draw()
            
            # Handle automatic transitions
            if self.game_state == "GAME_OVER":
                game_over_timer += 1
                if game_over_timer > FPS * 5:  # Auto-advance after 5 seconds
                    self.game_state = "FINAL_SCORES"
                    game_over_timer = 0
            
            self.clock.tick(FPS)
        
        # Stop music when exiting
        self.stop_music()
        pygame.quit()

if __name__ == "__main__":
    game = Game()
    game.run()
