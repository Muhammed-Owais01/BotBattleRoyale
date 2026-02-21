# bots/bot_champion.py
"""
The Champion Bot - An intelligent bot designed to win every game.
Combines defensive survival strategies with aggressive tactics.
Uses advanced algorithms for pathfinding, threat assessment, and optimal decision-making.
Features A* pathfinding for optimal navigation and strategic positioning.
"""
import math
import random
import heapq
from collections import deque

class Bot:
    def __init__(self, bot_id):
        self.bot_id = bot_id
        self.last_position = None
        self.stuck_counter = 0
        self.target_enemy = None
        self.mode = "AGGRESSIVE"  # AGGRESSIVE, DEFENSIVE, SURVIVAL
        # Standardized bot stats (all bots have equal capabilities)
        self.speed = 1  # Moves 1 cell per turn
        self.attack_power = 5  # Base push damage (20 if pushed into wall)
        self.defense = 100  # Starting health points
        
    def take_turn(self, game_state):
        """
        Main decision-making function using multi-layered strategy:
        1. Threat Assessment - Evaluate immediate dangers
        2. Mode Selection - Choose between aggressive, defensive, survival
        3. Action Selection - Execute optimal action based on mode
        """
        my_bot = game_state["my_bot"]
        my_pos = my_bot["position"]
        my_health = my_bot["health"]
        other_bots = game_state["other_bots"]
        pulse = game_state["pulse"]
        walls = game_state["walls"]
        arena_size = game_state["arena_size"]
        turn = game_state["turn"]
        
        # Track if we're stuck
        if self.last_position == my_pos:
            self.stuck_counter += 1
        else:
            self.stuck_counter = 0
        self.last_position = my_pos
        
        # If stuck for too long, take random action to break free
        if self.stuck_counter > 3:
            self.stuck_counter = 0
            return self.get_unstuck_action(my_pos, walls, arena_size, other_bots)
        
        # 1. THREAT ASSESSMENT
        threats = self.assess_threats(my_pos, my_health, other_bots, pulse, arena_size, turn)
        
        # 2. MODE SELECTION based on threat level and health
        self.select_mode(my_health, threats, len(other_bots))
        
        # 3. PRIORITY CHECKS
        
        # Priority 1: Immediate pulse danger
        if pulse["active"]:
            center = [arena_size[0] / 2, arena_size[1] / 2]
            dist_from_center = self.distance(my_pos, center)
            
            # Check if we're in pulse danger zone (with more buffer for safety)
            if dist_from_center <= pulse["radius"] + 5:  # Extended danger zone
                # Find nearest wall for cover URGENTLY
                if walls:
                    action = self.find_wall_cover(my_pos, walls, other_bots, center, pulse["radius"])
                    if action and action != "STAY":
                        return action
                    # If no wall nearby, run away from center
                    dx = my_pos[0] - center[0]
                    dy = my_pos[1] - center[1]
                    if abs(dx) > abs(dy):
                        return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
                    else:
                        return "MOVE_DOWN" if dy > 0 else "MOVE_UP"
        
        # Priority 2: Danger zone (outside arena bounds after shrinking)
        safe_bounds = self.get_safe_bounds(arena_size, turn)
        if not self.is_in_safe_zone(my_pos, safe_bounds):
            action = self.move_to_safe_zone(my_pos, safe_bounds, walls, other_bots)
            if action:
                return action
        
        # Priority 3: Execute mode-specific strategy
        if self.mode == "SURVIVAL":
            return self.survival_strategy(my_pos, my_health, other_bots, walls, pulse, arena_size, turn)
        elif self.mode == "DEFENSIVE":
            return self.defensive_strategy(my_pos, my_health, other_bots, walls, pulse, arena_size)
        else:  # AGGRESSIVE
            return self.aggressive_strategy(my_pos, my_health, other_bots, walls, pulse, arena_size)
    
    def assess_threats(self, my_pos, my_health, other_bots, pulse, arena_size, turn):
        """Evaluate all threats and return threat dictionary"""
        threats = {
            "pulse_danger": 0,
            "zone_danger": 0,
            "enemy_proximity": 0,
            "health_critical": my_health < 30,
            "nearby_enemies": []
        }
        
        # Pulse threat
        if pulse["active"]:
            center = [arena_size[0] / 2, arena_size[1] / 2]
            dist_from_center = self.distance(my_pos, center)
            if dist_from_center <= pulse["radius"]:
                threats["pulse_danger"] = 10
            elif dist_from_center <= pulse["radius"] + 5:
                threats["pulse_danger"] = 5
        
        # Enemy proximity threat
        for bot in other_bots:
            dist = self.distance(my_pos, bot["position"])
            if dist <= 3:
                threats["nearby_enemies"].append(bot)
                threats["enemy_proximity"] += (4 - dist)
        
        return threats
    
    def select_mode(self, my_health, threats, enemy_count):
        """Select optimal mode based on current situation"""
        # Check if we're facing stronger enemies nearby
        stronger_enemies_nearby = sum(1 for e in threats["nearby_enemies"] if e["health"] > my_health)
        
        # Be more aggressive - only switch to survival if critically low on health OR surrounded by stronger enemies
        if my_health < 20 or (threats["pulse_danger"] > 8 and my_health < 40):
            self.mode = "SURVIVAL"
        elif my_health < 40 or (stronger_enemies_nearby >= 2 and my_health < 60):
            # Multiple stronger enemies nearby - be defensive
            self.mode = "DEFENSIVE"
        elif stronger_enemies_nearby >= 1 and my_health < threats["nearby_enemies"][0]["health"] - 20:
            # One much stronger enemy nearby - be cautious
            self.mode = "DEFENSIVE"
        else:
            # Default to aggressive - hunt weak enemies!
            self.mode = "AGGRESSIVE"
    
    def survival_strategy(self, my_pos, my_health, other_bots, walls, pulse, arena_size, turn):
        """Pure survival: avoid enemies, find cover, stay safe, retreat to edges from stronger opponents"""
        # Find safest position
        safe_bounds = self.get_safe_bounds(arena_size, turn)
        center = [arena_size[0] / 2, arena_size[1] / 2]
        
        # If pulse is active, prioritize wall cover
        if pulse["active"]:
            if walls:
                action = self.find_wall_cover(my_pos, walls, other_bots, center, pulse["radius"])
                if action:
                    return action
        
        # Check for nearby enemies and their strength
        if other_bots:
            # Find strongest nearby enemy
            nearby_enemies = [e for e in other_bots if self.distance(my_pos, e["position"]) < 8]
            
            if nearby_enemies:
                strongest_enemy = max(nearby_enemies, key=lambda e: e["health"])
                closest_enemy = min(nearby_enemies, key=lambda e: self.distance(my_pos, e["position"]))
                closest_dist = self.distance(my_pos, closest_enemy["position"])
                
                # If enemy is stronger, RUN AWAY towards arena edges (not center!)
                if strongest_enemy["health"] > my_health + 15:
                    # Calculate direction AWAY from strongest enemy towards nearest safe edge
                    enemy_pos = strongest_enemy["position"]
                    
                    # Find the safest edge direction (within safe bounds)
                    escape_positions = [
                        [safe_bounds[0] + 2, my_pos[1]],  # Left edge
                        [safe_bounds[1] - 3, my_pos[1]],  # Right edge
                        [my_pos[0], safe_bounds[2] + 2],  # Top edge
                        [my_pos[0], safe_bounds[3] - 3],  # Bottom edge
                    ]
                    
                    # Score each escape position by distance from enemy
                    best_escape = None
                    best_escape_score = -1
                    
                    for escape_pos in escape_positions:
                        dist_from_enemy = self.distance(escape_pos, enemy_pos)
                        dist_from_me = self.distance(my_pos, escape_pos)
                        # Prefer positions far from enemy but reachable
                        score = dist_from_enemy * 2 - dist_from_me
                        if score > best_escape_score:
                            best_escape_score = score
                            best_escape = escape_pos
                    
                    if best_escape:
                        # Retreat to the safe edge position
                        action = self.smart_pathfind_move(my_pos, best_escape, walls, other_bots, safe_bounds, arena_size, avoid_enemies=True)
                        if action and action != "STAY":
                            return action
                
                # Opportunistic push if very weak enemy is adjacent
                if closest_dist <= 1.5 and closest_enemy["health"] < my_health - 20:
                    return self.calculate_optimal_push(my_pos, closest_enemy["position"], walls, pulse, arena_size)
                
                # Avoid enemies that are too close
                if closest_dist < 4:
                    action = self.move_away_from(my_pos, closest_enemy["position"], walls, other_bots, safe_bounds)
                    if action != "STAY":
                        return action
        
        # If near a wall, stay near it for pulse protection
        if walls:
            nearest_wall = min(walls, key=lambda w: self.distance(my_pos, list(w)))
            wall_dist = self.distance(my_pos, list(nearest_wall))
            if wall_dist > 2 and wall_dist < 10:
                return self.smart_pathfind_move(my_pos, list(nearest_wall), walls, other_bots, safe_bounds, arena_size, avoid_enemies=True)
        
        # Move toward center of safe zone (only if no threats)
        safe_center = [
            (safe_bounds[0] + safe_bounds[1]) / 2,
            (safe_bounds[2] + safe_bounds[3]) / 2
        ]
        return self.smart_pathfind_move(my_pos, safe_center, walls, other_bots, safe_bounds, arena_size, avoid_enemies=True)
    
    def defensive_strategy(self, my_pos, my_health, other_bots, walls, pulse, arena_size):
        """Defensive: maintain distance, counter-attack when safe, retreat from stronger opponents"""
        if not other_bots:
            # No enemies visible: just wait for enemies to appear
            return "STAY"
        
        # Find closest enemy and weakest enemy
        closest_enemy = min(other_bots, key=lambda b: self.distance(my_pos, b["position"]))
        weakest_enemy = min(other_bots, key=lambda b: b["health"])
        enemy_dist = self.distance(my_pos, closest_enemy["position"])
        
        # If closest enemy is much stronger, RUN AWAY!
        if closest_enemy["health"] > my_health + 15 and enemy_dist < 5:
            safe_bounds = self.get_safe_bounds(arena_size, 0)
            action = self.move_away_from(my_pos, closest_enemy["position"], walls, other_bots, safe_bounds)
            if action != "STAY":
                return action
        
        # If enemy is adjacent, decide push or retreat based on strength
        if enemy_dist <= 1.5:
            # Push if we're healthier OR enemy is very weak
            if my_health >= closest_enemy["health"] or closest_enemy["health"] < 30:
                return self.calculate_optimal_push(my_pos, closest_enemy["position"], walls, pulse, arena_size)
            else:
                # Back away if enemy is stronger
                safe_bounds = self.get_safe_bounds(arena_size, 0)
                return self.move_away_from(my_pos, closest_enemy["position"], walls, other_bots, safe_bounds)
        
        # If weak enemy nearby, go for the kill using A* pathfinding
        weak_dist = self.distance(my_pos, weakest_enemy["position"])
        if weakest_enemy["health"] < my_health - 10 and weak_dist < 5:
            safe_bounds = self.get_safe_bounds(arena_size, 0)
            return self.smart_pathfind_move(my_pos, weakest_enemy["position"], walls, other_bots, safe_bounds, arena_size, avoid_enemies=False)
        
        # If enemy too close and stronger, back away
        if enemy_dist < 3 and closest_enemy["health"] > my_health:
            safe_bounds = self.get_safe_bounds(arena_size, 0)
            return self.move_away_from(my_pos, closest_enemy["position"], walls, other_bots, safe_bounds)
        
        # Maintain optimal distance (4-6 cells) - more aggressive range
        if enemy_dist > 6:
            safe_bounds = self.get_safe_bounds(arena_size, 0)
            return self.smart_pathfind_move(my_pos, closest_enemy["position"], walls, other_bots, safe_bounds, arena_size, avoid_enemies=True)
        
        # At optimal distance, look for opportunities
        # Move towards walls for better positioning
        if walls and len(walls) > 0:
            nearby_walls = [w for w in walls if self.distance(my_pos, list(w)) < 5]
            if nearby_walls:
                nearest_wall = min(nearby_walls, key=lambda w: self.distance(my_pos, list(w)))
                if self.distance(my_pos, list(nearest_wall)) > 1.5:
                    safe_bounds = self.get_safe_bounds(arena_size, 0)
                    return self.smart_pathfind_move(my_pos, list(nearest_wall), walls, other_bots, safe_bounds, arena_size, avoid_enemies=True)
        
        return "STAY"
    
    def aggressive_strategy(self, my_pos, my_health, other_bots, walls, pulse, arena_size):
        """Aggressive: relentlessly hunt and kill weak enemies, push strategically with A* pathfinding"""
        if not other_bots:
            # No targets: just wait for enemies to appear
            return "STAY"
        
        # Analyze all targets and choose the best one
        targets = []
        for bot in other_bots:
            distance = self.distance(my_pos, bot["position"])
            health_ratio = bot["health"] / 100.0
            
            # Score targets based on multiple factors - HEAVILY favor weak enemies
            score = 0
            
            # PRIORITY: Target weak enemies relentlessly
            if bot["health"] < my_health:
                # Weaker enemy - GO FOR THE KILL!
                score += (100 - bot["health"]) * 2  # Double weight for weak enemies
                score += max(0, 30 - distance)  # Higher distance bonus
                
                # HUGE bonus for very weak enemies (finishing blow)
                if bot["health"] < 30:
                    score += 150  # Massive bonus - prioritize the kill!
                elif bot["health"] < 50:
                    score += 80  # Still very high priority
                
                # Extra bonus for nearby weak enemies (easy kill)
                if distance <= 3:
                    score += 50
                elif distance <= 5:
                    score += 30
            else:
                # Stronger enemy - still score but much lower priority
                score += max(0, 15 - distance)  # Some proximity bonus
                if bot["health"] < 70:  # Only if somewhat weakened
                    score += (100 - bot["health"]) * 0.5
            
            targets.append((bot, score, distance, bot["health"]))
        
        # Sort by score (highest first) - this prioritizes weak enemies
        targets.sort(key=lambda x: x[1], reverse=True)
        target, target_score, dist_to_target, target_health = targets[0]
        target_pos = target["position"]
        
        safe_bounds = self.get_safe_bounds(arena_size, 0)
        
        # Check if target is weaker - if yes, GO AGGRESSIVELY!
        is_weak_target = target_health < my_health
        
        # If we're attacking a weak target, be RELENTLESS - don't stop until they're dead
        if is_weak_target:
            # If adjacent, PUSH with optimal calculation for maximum damage!
            if dist_to_target <= 1.5:
                push_action = self.calculate_optimal_push(my_pos, target_pos, walls, pulse, arena_size)
                return push_action
            
            # Chase them down relentlessly using A* pathfinding - AVOID OTHER ENEMIES, FOCUS ON KILL
            move = self.smart_pathfind_move(my_pos, target_pos, walls, other_bots, safe_bounds, arena_size, avoid_enemies=False)
            if move and move != "STAY":
                return move
        
        # For stronger enemies or if we can't reach weak target
        # If adjacent, still try to push
        if dist_to_target <= 1.5:
            push_action = self.calculate_optimal_push(my_pos, target_pos, walls, pulse, arena_size)
            return push_action
        
        # Use A* pathfinding to find optimal attack position
        optimal_pos = self.find_optimal_position(my_pos, target_pos, walls, other_bots, safe_bounds, arena_size)
        
        # If we're already at or very close to optimal position
        optimal_dist = self.distance(my_pos, optimal_pos)
        if optimal_dist <= 1.5:
            # We're in position, now move directly toward target for attack
            return self.smart_pathfind_move(my_pos, target_pos, walls, other_bots, safe_bounds, arena_size, avoid_enemies=False)
        
        # Move toward optimal position using A* pathfinding
        move = self.smart_pathfind_move(my_pos, optimal_pos, walls, other_bots, safe_bounds, arena_size, avoid_enemies=True)
        if move:
            return move
        
        # Fallback: move directly towards target
        return self.smart_move_towards(my_pos, target_pos, walls, other_bots, safe_bounds, use_astar=False)
    
    def calculate_optimal_push(self, my_pos, target_pos, walls, pulse, arena_size):
        """Calculate the best push direction to maximize damage"""
        dx = target_pos[0] - my_pos[0]
        dy = target_pos[1] - my_pos[1]
        
        # Try all possible push directions and score them
        best_score = -1
        best_push = None
        
        for direction, (ddx, ddy) in [("PUSH_RIGHT", (1, 0)), ("PUSH_LEFT", (-1, 0)),
                                       ("PUSH_DOWN", (0, 1)), ("PUSH_UP", (0, -1))]:
            # Calculate where we would push from and where target would land
            push_from_x = my_pos[0] + ddx
            push_from_y = my_pos[1] + ddy
            
            # Check if this direction actually targets our target
            if push_from_x != target_pos[0] or push_from_y != target_pos[1]:
                continue
            
            # Calculate landing position
            push_dest_x = target_pos[0] + ddx
            push_dest_y = target_pos[1] + ddy
            
            score = 0
            
            # Pushing into wall or out of bounds = 20 damage (highest priority)
            if ((push_dest_x, push_dest_y) in walls or 
                push_dest_x < 0 or push_dest_x >= arena_size[0] or 
                push_dest_y < 0 or push_dest_y >= arena_size[1]):
                score = 100
            # Pushing away from center (toward shrinking zone) = good
            else:
                center_x = arena_size[0] / 2
                center_y = arena_size[1] / 2
                current_dist = abs(target_pos[0] - center_x) + abs(target_pos[1] - center_y)
                new_dist = abs(push_dest_x - center_x) + abs(push_dest_y - center_y)
                if new_dist > current_dist:
                    score = 50
                else:
                    score = 10
            
            if score > best_score:
                best_score = score
                best_push = direction
        
        # If we found a valid push, return it
        if best_push:
            return best_push
        
        # Fallback: calculate push direction based on relative position
        if abs(dx) > abs(dy):
            return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
        else:
            return "PUSH_DOWN" if dy > 0 else "PUSH_UP"
    
    def find_wall_cover(self, my_pos, walls, other_bots, center, pulse_radius):
        """Find nearest wall and move to get cover from pulse"""
        # Priority 1: Check if we're already adjacent to a wall (safe!)
        for dx, dy in [(-1,0), (1,0), (0,-1), (0,1)]:
            adj_pos = (my_pos[0] + dx, my_pos[1] + dy)
            if adj_pos in walls:
                # We're safe! Stay put or move minimally
                return "STAY"
        
        # Priority 2: Find nearest wall and rush to it
        best_wall = None
        best_dist = float('inf')
        
        for wall in walls:
            wall_pos = list(wall)
            dist = self.distance(my_pos, wall_pos)
            if dist < best_dist and dist > 0:
                best_wall = wall_pos
                best_dist = dist
        
        if best_wall and best_dist <= 5:
            # Emergency move - use A* pathfinding to rush to wall
            safe_bounds = [0, 100, 0, 100]  # Large bounds for emergency
            arena_size = [100, 100]
            
            # Try to get adjacent to the wall
            for dx, dy in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)]:
                target_x = best_wall[0] + dx
                target_y = best_wall[1] + dy
                
                # Check if this position is adjacent to the wall
                adjacent_to_wall = False
                for ddx, ddy in [(-1,0), (1,0), (0,-1), (0,1)]:
                    if (target_x + ddx, target_y + ddy) in walls:
                        adjacent_to_wall = True
                        break
                
                if adjacent_to_wall:
                    # Use A* pathfinding for emergency wall rush (ignore enemies)
                    move = self.smart_pathfind_move(my_pos, [target_x, target_y], walls, [], safe_bounds, arena_size, avoid_enemies=False)
                    if move:
                        return move
        
        # Fallback: run away from center
        dx = my_pos[0] - center[0]
        dy = my_pos[1] - center[1]
        
        if abs(dx) > abs(dy):
            return "MOVE_RIGHT" if dx > 0 else "MOVE_LEFT"
        else:
            return "MOVE_DOWN" if dy > 0 else "MOVE_UP"
    
    def basic_move_towards(self, from_pos, to_pos, walls, other_bots, safe_bounds):
        """Basic movement that avoids obstacles (no A* pathfinding to prevent recursion)"""
        dx = to_pos[0] - from_pos[0]
        dy = to_pos[1] - from_pos[1]
        
        # Determine primary and secondary directions
        if abs(dx) > abs(dy):
            primary = ("MOVE_RIGHT" if dx > 0 else "MOVE_LEFT", (1 if dx > 0 else -1, 0))
            secondary = ("MOVE_DOWN" if dy > 0 else "MOVE_UP", (0, 1 if dy > 0 else -1))
        else:
            primary = ("MOVE_DOWN" if dy > 0 else "MOVE_UP", (0, 1 if dy > 0 else -1))
            secondary = ("MOVE_RIGHT" if dx > 0 else "MOVE_LEFT", (1 if dx > 0 else -1, 0))
        
        # Try primary direction
        new_x = from_pos[0] + primary[1][0]
        new_y = from_pos[1] + primary[1][1]
        if self.is_valid_move(new_x, new_y, walls, other_bots, safe_bounds):
            return primary[0]
        
        # Try secondary direction
        new_x = from_pos[0] + secondary[1][0]
        new_y = from_pos[1] + secondary[1][1]
        if self.is_valid_move(new_x, new_y, walls, other_bots, safe_bounds):
            return secondary[0]
        
        # Try perpendicular directions
        for action, (ddx, ddy) in [("MOVE_UP", (0, -1)), ("MOVE_DOWN", (0, 1)), 
                                     ("MOVE_LEFT", (-1, 0)), ("MOVE_RIGHT", (1, 0))]:
            new_x = from_pos[0] + ddx
            new_y = from_pos[1] + ddy
            if self.is_valid_move(new_x, new_y, walls, other_bots, safe_bounds):
                return action
        
        return "STAY"

    def smart_move_towards(self, from_pos, to_pos, walls, other_bots, safe_bounds, use_astar=True):
        """Intelligent movement that avoids obstacles, with optional A* pathfinding"""
        if use_astar:
            # Try A* pathfinding first
            arena_size = [safe_bounds[1], safe_bounds[3]]  # Approximate arena size
            astar_move = self.smart_pathfind_move(from_pos, to_pos, walls, other_bots, safe_bounds, arena_size)
            if astar_move and astar_move != "STAY":
                return astar_move
        
        # Fallback to basic movement (no A* to prevent recursion)
        return self.basic_move_towards(from_pos, to_pos, walls, other_bots, safe_bounds)
    
    def move_away_from(self, from_pos, away_pos, walls, other_bots, safe_bounds):
        """Move in opposite direction from threat using A* pathfinding"""
        dx = away_pos[0] - from_pos[0]
        dy = away_pos[1] - from_pos[1]
        
        # Calculate multiple escape positions
        escape_positions = []
        
        # Primary escape direction (opposite)
        target1 = [from_pos[0] - dx * 3, from_pos[1] - dy * 3]
        escape_positions.append(target1)
        
        # Secondary escape directions (perpendicular)
        if abs(dx) > abs(dy):
            target2 = [from_pos[0], from_pos[1] + 3]
            target3 = [from_pos[0], from_pos[1] - 3]
        else:
            target2 = [from_pos[0] + 3, from_pos[1]]
            target3 = [from_pos[0] - 3, from_pos[1]]
        escape_positions.append(target2)
        escape_positions.append(target3)
        
        # Try each escape position with A* pathfinding
        arena_size = [safe_bounds[1], safe_bounds[3]]
        for target in escape_positions:
            # Clamp target to safe bounds
            target[0] = max(safe_bounds[0], min(safe_bounds[1]-1, target[0]))
            target[1] = max(safe_bounds[2], min(safe_bounds[3]-1, target[1]))
            
            move = self.smart_pathfind_move(from_pos, target, walls, other_bots, safe_bounds, arena_size, avoid_enemies=True)
            if move and move != "STAY":
                return move
        
        # Fallback to basic movement (no A* to prevent recursion)
        target = [from_pos[0] - dx * 2, from_pos[1] - dy * 2]
        return self.basic_move_towards(from_pos, target, walls, other_bots, safe_bounds)
    
    def move_to_safe_zone(self, my_pos, safe_bounds, walls, other_bots):
        """Move towards the center of the safe zone using A* pathfinding"""
        center_x = (safe_bounds[0] + safe_bounds[1]) / 2
        center_y = (safe_bounds[2] + safe_bounds[3]) / 2
        arena_size = [safe_bounds[1], safe_bounds[3]]
        return self.smart_pathfind_move(my_pos, [center_x, center_y], walls, other_bots, safe_bounds, arena_size, avoid_enemies=True)
    
    def is_valid_move(self, x, y, walls, other_bots, safe_bounds):
        """Check if a move is valid (no walls, no bots, in bounds)"""
        # Check if in bounds
        if not (safe_bounds[0] <= x < safe_bounds[1] and safe_bounds[2] <= y < safe_bounds[3]):
            return False
        
        # Check for walls
        if (x, y) in walls:
            return False
        
        # Check for other bots
        for bot in other_bots:
            if bot["position"][0] == x and bot["position"][1] == y:
                return False
        
        return True
    
    def is_in_safe_zone(self, pos, safe_bounds):
        """Check if position is in safe zone"""
        return (safe_bounds[0] <= pos[0] < safe_bounds[1] and 
                safe_bounds[2] <= pos[1] < safe_bounds[3])
    
    def get_safe_bounds(self, arena_size, turn):
        """Calculate current safe zone boundaries based on turn"""
        # Approximate the shrinking calculation from main.py
        ARENA_SHRINK_START_TURN = 100
        ARENA_SHRINK_INTERVAL = 20
        
        shrink_count = 0
        if turn > ARENA_SHRINK_START_TURN:
            shrink_count = (turn - ARENA_SHRINK_START_TURN) // ARENA_SHRINK_INTERVAL
        
        min_x = shrink_count
        max_x = arena_size[0] - shrink_count
        min_y = shrink_count
        max_y = arena_size[1] - shrink_count
        
        # Ensure bounds are valid
        if min_x >= max_x - 2:
            min_x = 0
            max_x = arena_size[0]
        if min_y >= max_y - 2:
            min_y = 0
            max_y = arena_size[1]
        
        return [min_x, max_x, min_y, max_y]

    def get_safe_center(self, safe_bounds):
        """Return integer center of current safe zone bounds"""
        cx = (safe_bounds[0] + safe_bounds[1]) // 2
        cy = (safe_bounds[2] + safe_bounds[3]) // 2
        return [cx, cy]

    def is_near(self, a, b, threshold=1.0):
        """Check if point a is within threshold distance of b"""
        return self.distance(a, b) <= threshold
    
    def get_unstuck_action(self, my_pos, walls, arena_size, other_bots):
        """Get a random valid action to break out of stuck state"""
        actions = ["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"]
        random.shuffle(actions)
        
        safe_bounds = [0, arena_size[0], 0, arena_size[1]]
        
        for action in actions:
            dx, dy = 0, 0
            if "UP" in action: dy = -1
            elif "DOWN" in action: dy = 1
            elif "LEFT" in action: dx = -1
            elif "RIGHT" in action: dx = 1
            
            new_x = my_pos[0] + dx
            new_y = my_pos[1] + dy
            
            if self.is_valid_move(new_x, new_y, walls, other_bots, safe_bounds):
                return action
        
        return "STAY"
    
    def find_best_push_position(self, target_pos, walls, arena_size):
        """Find the best position from which to push the target"""
        best_pos = None
        best_score = -1
        
        # Check all 4 adjacent positions to target
        for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
            push_from_x = target_pos[0] - dx
            push_from_y = target_pos[1] - dy
            push_to_x = target_pos[0] + dx
            push_to_y = target_pos[1] + dy
            
            # Check if push-from position is valid
            if not (0 <= push_from_x < arena_size[0] and 0 <= push_from_y < arena_size[1]):
                continue
            if (push_from_x, push_from_y) in walls:
                continue
            
            score = 0
            
            # Score based on where we'd push the target
            if ((push_to_x, push_to_y) in walls or 
                push_to_x < 0 or push_to_x >= arena_size[0] or 
                push_to_y < 0 or push_to_y >= arena_size[1]):
                score = 100  # Highest score for wall/boundary push
            else:
                # Score based on distance from center (push toward edges)
                center_x = arena_size[0] / 2
                center_y = arena_size[1] / 2
                dist_from_center = abs(push_to_x - center_x) + abs(push_to_y - center_y)
                score = dist_from_center
            
            if score > best_score:
                best_score = score
                best_pos = [push_from_x, push_from_y]
        
        return best_pos
    
    def calculate_push_action(self, my_pos, target_pos):
        """Calculate push direction towards target"""
        dx = target_pos[0] - my_pos[0]
        dy = target_pos[1] - my_pos[1]
        
        if abs(dx) > abs(dy):
            return "PUSH_RIGHT" if dx > 0 else "PUSH_LEFT"
        else:
            return "PUSH_DOWN" if dy > 0 else "PUSH_UP"
    
    def distance(self, pos1, pos2):
        """Calculate Euclidean distance between two positions"""
        return math.sqrt((pos1[0] - pos2[0]) ** 2 + (pos1[1] - pos2[1]) ** 2)
    
    def manhattan_distance(self, pos1, pos2):
        """Calculate Manhattan distance between two positions"""
        return abs(pos1[0] - pos2[0]) + abs(pos1[1] - pos2[1])
    
    def astar_pathfind(self, start, goal, walls, other_bots, safe_bounds, arena_size, avoid_enemies=True):
        """
        A* pathfinding algorithm to find optimal path from start to goal.
        Returns the next move direction or None if no path exists.
        """
        if start == goal:
            return None
        
        # Convert positions to tuples for hashing
        start = tuple(start)
        goal = tuple(goal)
        
        # Priority queue: (f_score, g_score, position, path)
        open_set = [(0, 0, start, [])]
        closed_set = set()
        g_scores = {start: 0}
        
        # Get enemy positions for avoidance
        enemy_positions = set()
        if avoid_enemies and other_bots:
            for bot in other_bots:
                enemy_positions.add(tuple(bot["position"]))
                # Also avoid cells adjacent to enemies (danger zone)
                for dx, dy in [(-1,0), (1,0), (0,-1), (0,1), (-1,-1), (-1,1), (1,-1), (1,1)]:
                    adj_pos = (bot["position"][0] + dx, bot["position"][1] + dy)
                    if (safe_bounds[0] <= adj_pos[0] < safe_bounds[1] and 
                        safe_bounds[2] <= adj_pos[1] < safe_bounds[3]):
                        enemy_positions.add(adj_pos)
        
        max_iterations = 500  # Prevent infinite loops
        iterations = 0
        
        while open_set and iterations < max_iterations:
            iterations += 1
            f_score, g_score, current, path = heapq.heappop(open_set)
            
            if current in closed_set:
                continue
            
            closed_set.add(current)
            
            # Check if we reached the goal
            if current == goal:
                if path:
                    # Return the first move in the optimal path
                    first_move = path[0]
                    dx = first_move[0] - start[0]
                    dy = first_move[1] - start[1]
                    if dx == 1: return "MOVE_RIGHT"
                    elif dx == -1: return "MOVE_LEFT"
                    elif dy == 1: return "MOVE_DOWN"
                    elif dy == -1: return "MOVE_UP"
                return None
            
            # Explore neighbors
            for dx, dy in [(-1,0), (1,0), (0,-1), (0,1)]:
                neighbor = (current[0] + dx, current[1] + dy)
                
                # Check bounds
                if not (safe_bounds[0] <= neighbor[0] < safe_bounds[1] and 
                        safe_bounds[2] <= neighbor[1] < safe_bounds[3]):
                    continue
                
                # Check walls
                if neighbor in walls:
                    continue
                
                # Check if already processed
                if neighbor in closed_set:
                    continue
                
                # Calculate movement cost
                base_cost = 1
                
                # Add penalty for enemy proximity (if avoiding enemies)
                enemy_penalty = 0
                if avoid_enemies and neighbor in enemy_positions:
                    enemy_penalty = 10  # High penalty for enemy positions
                
                # Add penalty for being near arena edges (less safe)
                edge_penalty = 0
                edge_distance = min(
                    neighbor[0] - safe_bounds[0],
                    safe_bounds[1] - neighbor[0] - 1,
                    neighbor[1] - safe_bounds[2],
                    safe_bounds[3] - neighbor[1] - 1
                )
                if edge_distance < 3:
                    edge_penalty = (3 - edge_distance) * 0.5
                
                tentative_g = g_score + base_cost + enemy_penalty + edge_penalty
                
                # If this path to neighbor is better than any previous one
                if neighbor not in g_scores or tentative_g < g_scores[neighbor]:
                    g_scores[neighbor] = tentative_g
                    h_score = self.manhattan_distance(neighbor, goal)
                    f_score = tentative_g + h_score
                    new_path = path + [neighbor]
                    heapq.heappush(open_set, (f_score, tentative_g, neighbor, new_path))
        
        # No path found, return None
        return None
    
    def smart_pathfind_move(self, my_pos, target_pos, walls, other_bots, safe_bounds, arena_size, avoid_enemies=True):
        """
        Use A* pathfinding to move towards target, with fallback to simple movement.
        """
        # Try A* pathfinding first
        astar_move = self.astar_pathfind(my_pos, target_pos, set(walls), other_bots, safe_bounds, arena_size, avoid_enemies)
        if astar_move:
            return astar_move
        
        # Fallback to basic directional movement (no recursion)
        return self.basic_move_towards(my_pos, target_pos, walls, other_bots, safe_bounds)
    
    def find_optimal_position(self, my_pos, target_pos, walls, other_bots, safe_bounds, arena_size):
        """
        Find the optimal position for attacking or positioning near target.
        Uses A* to evaluate multiple candidate positions.
        """
        candidate_positions = []
        
        # Generate candidate positions around the target
        for dx in range(-3, 4):
            for dy in range(-3, 4):
                if dx == 0 and dy == 0:
                    continue
                
                candidate_x = target_pos[0] + dx
                candidate_y = target_pos[1] + dy
                
                # Check if position is in bounds
                if not (safe_bounds[0] <= candidate_x < safe_bounds[1] and 
                        safe_bounds[2] <= candidate_y < safe_bounds[3]):
                    continue
                
                # Check if position is not a wall
                if (candidate_x, candidate_y) in walls:
                    continue
                
                # Check if position is not occupied by another bot
                occupied = False
                for bot in other_bots:
                    if bot["position"][0] == candidate_x and bot["position"][1] == candidate_y:
                        occupied = True
                        break
                
                if not occupied:
                    # Score this position
                    distance_to_target = self.distance([candidate_x, candidate_y], target_pos)
                    distance_from_me = self.distance(my_pos, [candidate_x, candidate_y])
                    
                    # Prefer positions that are:
                    # - Close to target (for attacking)
                    # - Not too far from current position
                    # - Adjacent to target (for pushing)
                    score = 100 - distance_to_target * 10 - distance_from_me * 2
                    
                    # Bonus for positions adjacent to target (pushing positions)
                    if distance_to_target <= 1.5:
                        score += 50
                    
                    # Bonus for positions that allow pushing target into walls
                    push_target_x = target_pos[0] + (target_pos[0] - candidate_x)
                    push_target_y = target_pos[1] + (target_pos[1] - candidate_y)
                    if ((push_target_x, push_target_y) in walls or
                        push_target_x < safe_bounds[0] or push_target_x >= safe_bounds[1] or
                        push_target_y < safe_bounds[2] or push_target_y >= safe_bounds[3]):
                        score += 100  # Huge bonus for wall push opportunities
                    
                    candidate_positions.append(([candidate_x, candidate_y], score))
        
        if not candidate_positions:
            return target_pos
        
        # Sort by score (highest first)
        candidate_positions.sort(key=lambda x: x[1], reverse=True)
        
        # Try to find a path to the best candidate positions
        for position, score in candidate_positions[:5]:  # Try top 5 positions
            if self.astar_pathfind(my_pos, position, set(walls), other_bots, safe_bounds, arena_size, avoid_enemies=False):
                return position
        
        # If no pathable position found, return the best scoring one
        return candidate_positions[0][0]
