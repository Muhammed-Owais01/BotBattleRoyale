# waiting_map.py — Procedural Waiting Map Generator
# Generates a pre-arena map where bots collect resources before the main battle.
# Uses the same grid conventions as main.py (59×39, [x,y] coordinates).

import random
import math
import json
import sys

# ── Configuration ────────────────────────────────────────────────
GRID_WIDTH = 59
GRID_HEIGHT = 39
WAITING_DURATION_TURNS = 240  # ~20 minutes at 2 turns/sec display rate

# Resource types and their spawn weights
RESOURCE_TYPES = ["health", "shield", "speed", "damage", "xp_boost", "treasure"]
RESOURCE_WEIGHTS = {
    "health": 5,
    "shield": 4,
    "speed": 3,
    "damage": 3,
    "xp_boost": 2,
    "treasure": 1,
}
TOTAL_RESOURCES = 30

# Obstacle types
OBSTACLE_TYPES = ["rock", "wall_segment", "pit"]
OBSTACLE_COUNTS = {"rock": 10, "wall_segment": 6, "pit": 5}

# Zone configuration
ZONE_SHRINK_START_TURN = 80
ZONE_SHRINK_END_TURN = 220


# ── Sector-based distribution ────────────────────────────────────

def _divide_into_sectors(width, height, cols=4, rows=3):
    """Divide the grid into sectors for balanced resource distribution."""
    sectors = []
    sw = width // cols
    sh = height // rows
    for r in range(rows):
        for c in range(cols):
            x0 = c * sw + 1  # avoid border walls
            y0 = r * sh + 1
            x1 = min((c + 1) * sw - 1, width - 2)
            y1 = min((r + 1) * sh - 1, height - 2)
            sectors.append((x0, y0, x1, y1))
    return sectors


def _random_point_in_sector(sector, occupied):
    """Pick a random unoccupied point in a sector. Returns (x,y) or None."""
    x0, y0, x1, y1 = sector
    for _ in range(50):
        x = random.randint(x0, x1)
        y = random.randint(y0, y1)
        if (x, y) not in occupied:
            return (x, y)
    return None


# ── Map Generators ───────────────────────────────────────────────

def generate_walls():
    """Generate border walls and some internal wall segments."""
    walls = set()
    # Border walls
    for x in range(GRID_WIDTH):
        walls.add((x, 0))
        walls.add((x, GRID_HEIGHT - 1))
    for y in range(GRID_HEIGHT):
        walls.add((0, y))
        walls.add((GRID_WIDTH - 1, y))

    # Internal wall segments (fewer than main arena — this is a waiting map)
    for _ in range(15):
        sx = random.randint(5, GRID_WIDTH - 6)
        sy = random.randint(5, GRID_HEIGHT - 6)
        horiz = random.random() < 0.5
        length = random.randint(2, 5)
        for j in range(length):
            wx = sx + j if horiz else sx
            wy = sy if horiz else sy + j
            if 1 < wx < GRID_WIDTH - 2 and 1 < wy < GRID_HEIGHT - 2:
                walls.add((wx, wy))
    return walls


def generate_obstacles(walls):
    """Generate obstacles (rocks, wall segments, pits) that don't block traversal."""
    obstacles = {}
    occupied = set(walls)

    for obs_type, count in OBSTACLE_COUNTS.items():
        placed = 0
        for _ in range(count * 20):
            x = random.randint(3, GRID_WIDTH - 4)
            y = random.randint(3, GRID_HEIGHT - 4)
            if (x, y) in occupied:
                continue
            # Don't create chokepoints: check that at least 3 of 4 neighbors are free
            neighbors = [(x+1,y), (x-1,y), (x,y+1), (x,y-1)]
            free_count = sum(1 for nx, ny in neighbors if (nx, ny) not in occupied)
            if free_count < 3:
                continue

            obs_data = {"type": obs_type}
            if obs_type == "rock":
                obs_data["hp"] = random.randint(30, 60)
            obstacles[(x, y)] = obs_data
            occupied.add((x, y))
            placed += 1
            if placed >= count:
                break
    return obstacles


def generate_resources(walls, obstacles):
    """Distribute resources evenly using sector-based placement."""
    resources = {}
    occupied = set(walls) | set(obstacles.keys())
    sectors = _divide_into_sectors(GRID_WIDTH, GRID_HEIGHT)

    # Build weighted resource list
    weighted_types = []
    for rtype, weight in RESOURCE_WEIGHTS.items():
        weighted_types.extend([rtype] * weight)

    # Distribute resources across sectors
    resources_per_sector = max(1, TOTAL_RESOURCES // len(sectors))
    for sector in sectors:
        for _ in range(resources_per_sector):
            pos = _random_point_in_sector(sector, occupied)
            if pos is None:
                continue
            rtype = random.choice(weighted_types)
            resources[pos] = {"type": rtype}
            occupied.add(pos)

    # Fill remaining quota with random placement
    remaining = TOTAL_RESOURCES - len(resources)
    for _ in range(remaining):
        for _ in range(100):
            x = random.randint(2, GRID_WIDTH - 3)
            y = random.randint(2, GRID_HEIGHT - 3)
            if (x, y) not in occupied:
                resources[(x, y)] = {"type": random.choice(weighted_types)}
                occupied.add((x, y))
                break

    return resources


def generate_zone():
    """Generate a shrinking safe zone with a random final center."""
    # Initial zone covers almost the entire map (inside the border walls)
    initial_radius = max(GRID_WIDTH, GRID_HEIGHT) / 2.0

    # Final center: random position biased toward the middle third
    cx = random.randint(GRID_WIDTH // 4, 3 * GRID_WIDTH // 4)
    cy = random.randint(GRID_HEIGHT // 4, 3 * GRID_HEIGHT // 4)

    # Final radius: small enough to force convergence
    final_radius = 8.0

    return {
        "center": [cx, cy],
        "initialRadius": round(initial_radius, 1),
        "finalRadius": final_radius,
        "shrinkStartTurn": ZONE_SHRINK_START_TURN,
        "shrinkEndTurn": ZONE_SHRINK_END_TURN,
    }


def get_zone_radius_at_turn(zone, turn):
    """Calculate the zone radius at a given turn (linear interpolation)."""
    if turn <= zone["shrinkStartTurn"]:
        return zone["initialRadius"]
    if turn >= zone["shrinkEndTurn"]:
        return zone["finalRadius"]
    progress = (turn - zone["shrinkStartTurn"]) / (zone["shrinkEndTurn"] - zone["shrinkStartTurn"])
    return zone["initialRadius"] + (zone["finalRadius"] - zone["initialRadius"]) * progress


def is_in_zone(x, y, zone, turn):
    """Check if a position is inside the safe zone at a given turn."""
    radius = get_zone_radius_at_turn(zone, turn)
    cx, cy = zone["center"]
    return math.sqrt((x - cx) ** 2 + (y - cy) ** 2) <= radius


# ── Main Generator ───────────────────────────────────────────────

def generate_waiting_map(seed=None):
    """
    Generate a complete waiting map state.
    Returns a dict compatible with the existing game engine format.
    """
    if seed is not None:
        random.seed(seed)

    walls = generate_walls()
    obstacles = generate_obstacles(walls)
    resources = generate_resources(walls, obstacles)
    zone = generate_zone()

    # Convert to serializable format using "x,y" string keys
    walls_list = sorted(list(walls))
    obstacles_dict = {f"{x},{y}": v for (x, y), v in obstacles.items()}
    resources_dict = {f"{x},{y}": v for (x, y), v in resources.items()}

    map_state = {
        "arenaSize": [GRID_WIDTH, GRID_HEIGHT],
        "totalTurns": WAITING_DURATION_TURNS,
        "walls": walls_list,
        "obstacles": obstacles_dict,
        "resources": resources_dict,
        "zone": zone,
    }

    return map_state


# ── CLI usage ────────────────────────────────────────────────────

if __name__ == "__main__":
    seed = int(sys.argv[1]) if len(sys.argv) > 1 else None
    result = generate_waiting_map(seed)
    # Convert wall tuples to lists for JSON
    result["walls"] = [list(w) for w in result["walls"]]
    print(json.dumps(result, indent=2))
