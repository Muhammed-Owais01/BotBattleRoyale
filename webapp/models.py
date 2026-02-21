from pymongo import MongoClient
from werkzeug.security import generate_password_hash, check_password_hash
from datetime import datetime
from bson import ObjectId

# Module-level client & db — initialized by init_db()
_client = None
_db = None


def init_db(app):
    """Call once after app.config is loaded to connect to MongoDB."""
    global _client, _db
    _client = MongoClient(app.config['MONGO_URI'])
    _db = _client[app.config['MONGO_DB_NAME']]
    # Ensure unique indexes
    _db.users.create_index('username', unique=True)
    _db.users.create_index('email', unique=True)


def get_db():
    return _db


# ────── Helper to make ObjectId JSON-friendly ──────
def _id_str(doc):
    """Convert MongoDB _id to a string 'id' field."""
    if doc and '_id' in doc:
        doc['id'] = str(doc['_id'])
        del doc['_id']
    return doc


# ────── User helpers ─────────────────────────────────
def create_user(username, email, password, is_admin=False):
    doc = {
        'username': username,
        'email': email,
        'password_hash': generate_password_hash(password),
        'is_admin': is_admin,
        'created_at': datetime.utcnow(),
    }
    result = _db.users.insert_one(doc)
    doc['_id'] = result.inserted_id
    return _id_str(doc)


def find_user_by_username(username):
    doc = _db.users.find_one({'username': username})
    return _id_str(doc) if doc else None


def find_user_by_email(email):
    doc = _db.users.find_one({'email': email})
    return _id_str(doc) if doc else None


def find_user_by_id(user_id):
    doc = _db.users.find_one({'_id': ObjectId(user_id)})
    return _id_str(doc) if doc else None


def get_all_users():
    return [_id_str(doc) for doc in _db.users.find()]


def check_user_password(user_doc, password):
    return check_password_hash(user_doc.get('password_hash', ''), password)


def user_to_dict(user_doc):
    """Public-safe dict (no password_hash)."""
    return {
        'id': user_doc.get('id') or str(user_doc.get('_id', '')),
        'username': user_doc['username'],
        'email': user_doc['email'],
        'is_admin': user_doc.get('is_admin', False),
        'created_at': user_doc['created_at'].isoformat() if isinstance(user_doc.get('created_at'), datetime) else str(user_doc.get('created_at', '')),
    }


# ────── BotSubmission helpers ────────────────────────
def create_submission(user_id, bot_name, code):
    now = datetime.utcnow()
    doc = {
        'user_id': user_id,
        'bot_name': bot_name,
        'code': code,
        'submitted_at': now,
        'updated_at': now,
        'is_active': True,
    }
    result = _db.bot_submissions.insert_one(doc)
    doc['_id'] = result.inserted_id
    return _id_str(doc)


def deactivate_user_bots(user_id):
    _db.bot_submissions.update_many(
        {'user_id': user_id, 'is_active': True},
        {'$set': {'is_active': False}}
    )


def get_user_submissions(user_id):
    docs = _db.bot_submissions.find({'user_id': user_id}).sort('updated_at', -1)
    return [_id_str(d) for d in docs]


def get_active_submissions():
    docs = _db.bot_submissions.find({'is_active': True})
    result = []
    for d in docs:
        d = _id_str(d)
        user = find_user_by_id(d['user_id'])
        d['username'] = user['username'] if user else None
        result.append(d)
    return result


def find_submission_by_id(sub_id):
    doc = _db.bot_submissions.find_one({'_id': ObjectId(sub_id)})
    return _id_str(doc) if doc else None


def delete_submission(sub_id):
    _db.bot_submissions.delete_one({'_id': ObjectId(sub_id)})


def submission_to_dict(sub_doc):
    user = find_user_by_id(sub_doc['user_id'])
    return {
        'id': sub_doc.get('id') or str(sub_doc.get('_id', '')),
        'user_id': sub_doc['user_id'],
        'bot_name': sub_doc['bot_name'],
        'code': sub_doc['code'],
        'submitted_at': sub_doc['submitted_at'].isoformat() if isinstance(sub_doc.get('submitted_at'), datetime) else str(sub_doc.get('submitted_at', '')),
        'updated_at': sub_doc['updated_at'].isoformat() if isinstance(sub_doc.get('updated_at'), datetime) else str(sub_doc.get('updated_at', '')),
        'is_active': sub_doc.get('is_active', True),
        'username': user['username'] if user else None,
    }


# ────── CompetitionResult helpers ────────────────────
def create_competition(competition_name, total_turns, results_list):
    doc = {
        'competition_name': competition_name,
        'run_at': datetime.utcnow(),
        'total_turns': total_turns,
        'results': results_list,   # stored as native list, not JSON string
    }
    result = _db.competition_results.insert_one(doc)
    doc['_id'] = result.inserted_id
    return _id_str(doc)


def get_all_competitions(limit=None):
    cursor = _db.competition_results.find().sort('run_at', -1)
    if limit:
        cursor = cursor.limit(limit)
    return [_id_str(d) for d in cursor]


def competition_to_dict(comp_doc):
    return {
        'id': comp_doc.get('id') or str(comp_doc.get('_id', '')),
        'competition_name': comp_doc.get('competition_name', 'Vibe Coding Battle'),
        'run_at': comp_doc['run_at'].isoformat() if isinstance(comp_doc.get('run_at'), datetime) else str(comp_doc.get('run_at', '')),
        'total_turns': comp_doc.get('total_turns', 0),
        'results': comp_doc.get('results', []),
    }
