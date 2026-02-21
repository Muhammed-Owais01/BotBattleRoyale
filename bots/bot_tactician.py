# bots/bot_tactician.py
"""
The Tactician Bot - Calculates risk vs reward for every decision.
- Assigns a numerical score to every possible action
- Weighs item value against health cost to reach it
- Will take calculated risks in danger zone IF the expected value is positive
- Uses obstacle awareness to create favorable positions
- Pushes enemies into pits, mud, or ice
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
        turn = game_state["turn"]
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

        # Score all possible actions
        actions = ["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT",
                   "PUSH_UP", "PUSH_DOWN", "PUSH_LEFT", "PUSH_RIGHT", "STAY"]
        
        dir_map = {"UP": (0, -1), "DOWN": (0, 1), "LEFT": (-1, 0), "RIGHT": (1, 0)}
        
        best_action = "STAY"
        best_score = -9999

        for action in actions:
            score = self.score_action(action, my_pos, my_health, my_buffs, 
                                      other_bots, items, obstacles, walls,
                                      arena_bounds, arena_size, pulse, turn)
            if score > best_score:
                best_score = score
                best_action = action

        return best_action

    def score_action(self, action, my_pos, my_health, my_buffs, other_bots, 
                     items, obstacles, walls, arena_bounds, arena_size, pulse, turn):
        score = 0
        dir_map = {"UP": (0, -1), "DOWN": (0, 1), "LEFT": (-1, 0), "RIGHT": (1, 0)}
        
        if action == "STAY":
            return -1  # Slightly penalize staying still

        direction = action.split("_")[1] if "_" in action else None
        if direction not in dir_map:
            return -5
        
        dx, dy = dir_map[direction]
        is_push = "PUSH" in action
        nx, ny = my_pos[0] + dx, my_pos[1] + dy

        # Can't move into walls
        if (nx, ny) in walls:
            return -100
        
        # Can't move out of grid
        if not (0 <= nx < arena_size[0] and 0 <= ny < arena_size[1]):
            return -100

        # Check obstacles at target
        obs_key = str((nx, ny))
        obs = obstacles.get(obs_key)
        
        if not is_push:
            # Movement scoring
            if obs:
                obs_type = obs.get("type", "")
                if obs_type == "rock":
                    return -50  # Can't walk through rock
                elif obs_type == "pit":
                    score -= 30  # Severe penalty but not impossible
                elif obs_type == "mud":
                    score -= 10  # Losing a turn is bad
                elif obs_type == "ice":
                    score -= 5  # Unpredictable
                elif obs_type == "ramp":
                    score += 3  # Ramps can be useful
            
            # Item pickup scoring (high value!)
            item_key = str((nx, ny))
            item = items.get(item_key)
            if item:
                item_value = {"health": 40, "shield": 35, "damage": 30, "speed": 30, "magnet": 15}
                base_val = item_value.get(item["type"], 10)
                
                # If in danger zone, discount by health risk
                if item.get("in_danger_zone"):
                    zone_dmg_per_turn = 10
                    # Calculate how many turns in danger zone
                    center = [arena_size[0] / 2, arena_size[1] / 2]
                    dist_to_safe = max(0, arena_bounds[0] - nx, nx - arena_bounds[1] + 1,
                                       arena_bounds[2] - ny, ny - arena_bounds[3] + 1)
                    expected_cost = dist_to_safe * zone_dmg_per_turn * 2  # Round trip
                    net_value = base_val - expected_cost
                    
                    # Only go if net positive and we have health buffer
                    if net_value > 0 and my_health > expected_cost + 20:
                        score += net_value
                    else:
                        score -= 10
                else:
                    score += base_val  # Safe items are always good
            
            # Arena safety scoring
            in_bounds = (arena_bounds[0] <= nx < arena_bounds[1] and 
                        arena_bounds[2] <= ny < arena_bounds[3])
            if not in_bounds:
                score -= 25  # Penalty for leaving safe zone
            
            # Center preference (scales with game time)
            center = [arena_size[0] / 2, arena_size[1] / 2]
            dist_to_center = math.sqrt((nx - center[0])**2 + (ny - center[1])**2)
            score -= dist_to_center * 0.3
            
            # Enemy proximity scoring
            for bot in other_bots:
                enemy_dist = self.distance([nx, ny], bot["position"])
                if enemy_dist <= 1:
                    score -= 15  # Don't walk into enemies
                elif enemy_dist <= 3:
                    score -= 5
        
        else:
            # Push scoring
            target = None
            for bot in other_bots:
                if bot["position"][0] == nx and bot["position"][1] == ny:
                    target = bot
                    break
            
            if not target:
                return -20  # Pushing nothing
            
            push_dest = (nx + dx, ny + dy)
            
            # Pushing enemy into obstacles
            push_obs_key = str(push_dest)
            push_obs = obstacles.get(push_obs_key)
            
            if push_dest in walls or not (0 <= push_dest[0] < arena_size[0] and 0 <= push_dest[1] < arena_size[1]):
                score += 30  # Push into wall = big damage
            elif push_obs and push_obs.get("type") == "pit":
                score += 35  # Push into pit = damage + stun!
            elif push_obs and push_obs.get("type") == "rock":
                score += 25  # Push into rock = decent
            elif push_obs and push_obs.get("type") == "mud":
                score += 20  # Push into mud = stun
            else:
                score += 10  # Regular push
            
            # More valuable to push low-health enemies
            if target["health"] < 30:
                score += 20
            
            # Damage buff bonus
            if "damage" in my_buffs:
                score += 15

        return score

    def parse_pos(self, pos_str):
        try:
            pos_str = pos_str.strip("()")
            parts = pos_str.split(",")
            return [int(parts[0].strip()), int(parts[1].strip())]
        except:
            return None

    def distance(self, pos1, pos2):
        return abs(pos1[0] - pos2[0]) + abs(pos1[1] - pos2[1])
