"""
Flask Web Application for Bot Battle Royale - Vibe Coding Competition
"""
import os
import json
from datetime import datetime, timedelta
from functools import wraps

from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import jwt

from config import Config
from models import (
    init_db, find_user_by_username, find_user_by_email, find_user_by_id,
    create_user, check_user_password, user_to_dict, get_all_users,
    create_submission, deactivate_user_bots, get_user_submissions,
    get_active_submissions, find_submission_by_id, delete_submission,
    submission_to_dict, create_competition, get_all_competitions,
    competition_to_dict,
)
from game_engine import HeadlessGame

app = Flask(__name__, static_folder='frontend/dist', static_url_path='')
app.config.from_object(Config)
CORS(app, resources={r"/api/*": {"origins": "*"}})

# Initialize MongoDB
init_db(app)

# Create default admin if not exists
admin = find_user_by_username('admin')
if not admin:
    create_user('admin', 'admin@vibecoding.com', 'admin123', is_admin=True)

BOT_TEMPLATE = '''# bot_template.py
# Rename your bot class but keep the structure!
# Your bot MUST have a Bot class with __init__ and take_turn methods.

class Bot:
    """
    This is the template for your bot.
    """
    def __init__(self, bot_id):
        """
        Initialize your bot here. The bot_id is the name of your file.
        You can set up any variables you want to use during the game.
        """
        self.bot_id = bot_id
        self.turn_count = 0

    def take_turn(self, game_state):
        """
        This function is called by the game engine on every turn.

        game_state: A dictionary containing all information about the game.
        
        game_state structure:
        {
            "turn": int,                   # Current turn number
            "arena_size": [width, height], # Grid dimensions
            "arena_bounds": [min_x, max_x, min_y, max_y],  # Current safe zone (shrinks over time)
            "walls": [(x,y), ...],         # Wall positions
            "obstacles": {                 # Obstacles on the map
                "(x,y)": {
                    "type": "rock"|"pit"|"ramp"|"mud"|"ice",
                    "hp": int (rocks only),
                    "direction": "UP"|"DOWN"|"LEFT"|"RIGHT" (ramps only)
                }
            },
            "items": {                     # Collectible items on the map
                "(x,y)": {
                    "type": "speed"|"damage"|"health"|"shield"|"magnet",
                    "in_danger_zone": bool
                }
            },
            "pulse": {                     # Energy pulse that fires periodically
                "active": bool,
                "radius": float,
                "speed": float,
                "damage": float
            },
            "my_bot": {
                "id": str,
                "position": [x, y],
                "health": int,
                "buffs": {"speed": turns_remaining, "damage": turns_remaining, ...},
                "shield_hp": int,
                "stunned": bool,
                "items_collected": int
            },
            "other_bots": [
                {
                    "id": str, "position": [x,y], "health": int,
                    "buffs": {...}, "shield_hp": int
                }, ...
            ]
        }
        
        OBSTACLES: rock, pit, ramp, mud, ice — each has different effects.
        ITEMS: speed, damage, health, shield, magnet — collect them by moving onto them.
        PUSH: Push adjacent bots in a direction. Damage varies based on what they hit.
        PULSE: Periodic energy wave from center. Hide behind walls to survive it.
        ZONE: The safe area shrinks. Being outside it deals 10 damage per turn.

        Returns:
        A string representing your bot\'s action.
        Possible actions:
        - "MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT"
        - "PUSH_UP", "PUSH_DOWN", "PUSH_LEFT", "PUSH_RIGHT"
        - "STAY"
        """
        self.turn_count += 1

        # Your strategy goes here!
        # Use game_state to read the current situation and return an action string.
        # Example: return "MOVE_UP"

        return "STAY"
'''

# ─── Auth Decorator ──────────────────────────────────────────────
def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        if 'Authorization' in request.headers:
            auth_header = request.headers['Authorization']
            if auth_header.startswith('Bearer '):
                token = auth_header.split(' ')[1]
        if not token:
            return jsonify({'error': 'Token is missing'}), 401
        try:
            data = jwt.decode(token, app.config['JWT_SECRET_KEY'], algorithms=['HS256'])
            current_user = find_user_by_id(data['user_id'])
            if not current_user:
                return jsonify({'error': 'User not found'}), 401
        except jwt.ExpiredSignatureError:
            return jsonify({'error': 'Token expired'}), 401
        except jwt.InvalidTokenError:
            return jsonify({'error': 'Invalid token'}), 401
        return f(current_user, *args, **kwargs)
    return decorated


def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        if 'Authorization' in request.headers:
            auth_header = request.headers['Authorization']
            if auth_header.startswith('Bearer '):
                token = auth_header.split(' ')[1]
        if not token:
            return jsonify({'error': 'Token is missing'}), 401
        try:
            data = jwt.decode(token, app.config['JWT_SECRET_KEY'], algorithms=['HS256'])
            current_user = find_user_by_id(data['user_id'])
            if not current_user or not current_user.get('is_admin'):
                return jsonify({'error': 'Admin access required'}), 403
        except jwt.ExpiredSignatureError:
            return jsonify({'error': 'Token expired'}), 401
        except jwt.InvalidTokenError:
            return jsonify({'error': 'Invalid token'}), 401
        return f(current_user, *args, **kwargs)
    return decorated


# ─── Auth Routes ─────────────────────────────────────────────────
@app.route('/api/auth/register', methods=['POST'])
def register():
    data = request.get_json()
    if not data or not data.get('username') or not data.get('email') or not data.get('password'):
        return jsonify({'error': 'Missing required fields'}), 400

    if find_user_by_username(data['username']):
        return jsonify({'error': 'Username already taken'}), 409
    if find_user_by_email(data['email']):
        return jsonify({'error': 'Email already registered'}), 409

    user = create_user(data['username'], data['email'], data['password'])

    token = jwt.encode({
        'user_id': user['id'],
        'exp': datetime.utcnow() + timedelta(seconds=app.config['JWT_ACCESS_TOKEN_EXPIRES'])
    }, app.config['JWT_SECRET_KEY'], algorithm='HS256')

    return jsonify({'token': token, 'user': user_to_dict(user)}), 201


@app.route('/api/auth/login', methods=['POST'])
def login():
    data = request.get_json()
    if not data or not data.get('username') or not data.get('password'):
        return jsonify({'error': 'Missing credentials'}), 400

    user = find_user_by_username(data['username'])
    if not user or not check_user_password(user, data['password']):
        return jsonify({'error': 'Invalid credentials'}), 401

    token = jwt.encode({
        'user_id': user['id'],
        'exp': datetime.utcnow() + timedelta(seconds=app.config['JWT_ACCESS_TOKEN_EXPIRES'])
    }, app.config['JWT_SECRET_KEY'], algorithm='HS256')

    return jsonify({'token': token, 'user': user_to_dict(user)})


@app.route('/api/auth/me', methods=['GET'])
@token_required
def get_me(current_user):
    return jsonify({'user': user_to_dict(current_user)})


# ─── Template Route ──────────────────────────────────────────────
@app.route('/api/template', methods=['GET'])
def get_template():
    return jsonify({'template': BOT_TEMPLATE})


# ─── Bot Submission Routes ───────────────────────────────────────
@app.route('/api/bots', methods=['GET'])
@token_required
def get_my_bots(current_user):
    bots = get_user_submissions(current_user['id'])
    return jsonify({'bots': [submission_to_dict(b) for b in bots]})


@app.route('/api/bots', methods=['POST'])
@token_required
def submit_bot(current_user):
    data = request.get_json()
    if not data or not data.get('code') or not data.get('bot_name'):
        return jsonify({'error': 'Missing bot_name or code'}), 400

    # Validate code can be loaded
    try:
        from game_engine import load_bot_from_code
        brain = load_bot_from_code(data['code'], 'test_validation')
        # Quick validation: call take_turn with mock state
        mock_state = {
            "turn": 1, "arena_size": [59, 39], "walls": [],
            "obstacles": {}, "items": {}, "arena_bounds": [0, 59, 0, 39],
            "pulse": {"active": False, "radius": 0, "speed": 0.8, "damage": 0.5},
            "my_bot": {"id": "test", "position": [10, 10], "health": 100,
                       "buffs": {}, "shield_hp": 0, "stunned": False, "items_collected": 0},
            "other_bots": []
        }
        result = brain.take_turn(mock_state)
        valid_actions = ["MOVE_UP", "MOVE_DOWN", "MOVE_LEFT", "MOVE_RIGHT",
                         "PUSH_UP", "PUSH_DOWN", "PUSH_LEFT", "PUSH_RIGHT", "STAY"]
        if result not in valid_actions:
            return jsonify({'error': f'Bot returned invalid action: {result}. Must be one of: {valid_actions}'}), 400
    except Exception as e:
        return jsonify({'error': f'Bot code validation failed: {str(e)}'}), 400

    # Deactivate previous submissions
    deactivate_user_bots(current_user['id'])

    submission = create_submission(
        user_id=current_user['id'],
        bot_name=data['bot_name'],
        code=data['code'],
    )

    return jsonify({'bot': submission_to_dict(submission), 'message': 'Bot submitted successfully!'}), 201


@app.route('/api/bots/<bot_id>', methods=['DELETE'])
@token_required
def delete_bot(current_user, bot_id):
    bot = find_submission_by_id(bot_id)
    if not bot or bot['user_id'] != current_user['id']:
        return jsonify({'error': 'Bot not found'}), 404
    delete_submission(bot_id)
    return jsonify({'message': 'Bot deleted'})


# ─── Playground (Test Run) ───────────────────────────────────────
@app.route('/api/playground/run', methods=['POST'])
@token_required
def run_playground(current_user):
    data = request.get_json()
    if not data or not data.get('code'):
        return jsonify({'error': 'Missing code'}), 400

    try:
        game = HeadlessGame()
        # Add user's bot
        game.add_bot_from_code(data['code'], f"{current_user['username']}_bot")
        # Add some default bots as opponents
        game.add_default_bots(count=4)

        # Run game with frame capture (every 2 turns to keep data manageable)
        result = game.run_full(capture_every=2)

        return jsonify(result)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': f'Game execution failed: {str(e)}'}), 500


# ─── Admin Routes ────────────────────────────────────────────────
@app.route('/api/admin/submissions', methods=['GET'])
@admin_required
def get_all_submissions_route(current_user):
    submissions = get_active_submissions()
    return jsonify({'submissions': [submission_to_dict(s) for s in submissions]})


@app.route('/api/admin/all-users', methods=['GET'])
@admin_required
def get_all_users_route(current_user):
    users = get_all_users()
    return jsonify({'users': [user_to_dict(u) for u in users]})


@app.route('/api/admin/run-competition', methods=['POST'])
@admin_required
def run_competition(current_user):
    """Run a competition with all active bot submissions."""
    active_bots = get_active_submissions()
    if len(active_bots) < 2:
        return jsonify({'error': 'Need at least 2 active bot submissions to run a competition'}), 400

    try:
        game = HeadlessGame()
        for submission in active_bots:
            username = submission.get('username', 'unknown')
            bot_id = f"{username}_{submission['bot_name']}"
            game.add_bot_from_code(submission['code'], bot_id)

        result = game.run_full(capture_every=3)

        # Save results
        comp = create_competition(
            competition_name=f"Vibe Coding Battle - {datetime.utcnow().strftime('%Y-%m-%d %H:%M')}",
            total_turns=result['total_turns'],
            results_list=result['results'],
        )

        result['competition_id'] = comp['id']
        return jsonify(result)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': f'Competition failed: {str(e)}'}), 500


@app.route('/api/admin/competitions', methods=['GET'])
@admin_required
def get_competitions(current_user):
    competitions = get_all_competitions()
    return jsonify({'competitions': [competition_to_dict(c) for c in competitions]})


# ─── Leaderboard (public) ────────────────────────────────────────
@app.route('/api/leaderboard', methods=['GET'])
def get_leaderboard():
    competitions = get_all_competitions()
    if not competitions:
        return jsonify({'leaderboard': [], 'competition': None})

    # Aggregate stats across all competitions
    bot_stats = {}
    for comp in competitions:
        results = comp.get('results', [])
        for r in results:
            bot_id = r['id']
            if bot_id not in bot_stats:
                bot_stats[bot_id] = {
                    'bot_id': bot_id,
                    'wins': 0,
                    'total_kills': 0,
                    'total_damage': 0,
                    'placements': [],
                    'competitions': 0,
                    'color': r.get('color', [200, 200, 200]),
                    'username': None,
                }
            s = bot_stats[bot_id]
            s['competitions'] += 1
            s['total_kills'] += r.get('kills', 0)
            s['total_damage'] += r.get('damage_dealt', 0)
            s['placements'].append(r.get('placement', 99))
            if r.get('placement') == 1:
                s['wins'] += 1

    # Try to map bot names to usernames
    active_subs = get_active_submissions()
    bot_user_map = {sub['bot_name']: sub.get('username') for sub in active_subs}
    for bot_id, stats in bot_stats.items():
        stats['username'] = bot_user_map.get(bot_id)

    # Calculate averages and build leaderboard
    leaderboard = []
    for stats in bot_stats.values():
        stats['avg_placement'] = sum(stats['placements']) / len(stats['placements']) if stats['placements'] else 99
        del stats['placements']
        leaderboard.append(stats)

    # Sort by wins desc, then avg_placement asc
    leaderboard.sort(key=lambda x: (-x['wins'], x['avg_placement']))

    latest = competitions[0]
    return jsonify({
        'leaderboard': leaderboard,
        'competition': {
            'id': latest.get('id'),
            'name': latest.get('competition_name', 'Vibe Coding Battle'),
            'run_at': latest['run_at'] if isinstance(latest.get('run_at'), str) else latest.get('run_at', datetime.utcnow()).isoformat(),
            'total_turns': latest.get('total_turns', 0),
        }
    })


@app.route('/api/leaderboard/history', methods=['GET'])
def get_leaderboard_history():
    competitions = get_all_competitions(limit=10)
    return jsonify({'competitions': [competition_to_dict(c) for c in competitions]})


# ─── Serve React Frontend ────────────────────────────────────────
@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve(path):
    if path and os.path.exists(os.path.join(app.static_folder, path)):
        return send_from_directory(app.static_folder, path)
    return send_from_directory(app.static_folder, 'index.html')


if __name__ == '__main__':
    app.run(debug=True, port=5000)
