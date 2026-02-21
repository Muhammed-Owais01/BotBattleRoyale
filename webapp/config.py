import os

BASE_DIR = os.path.abspath(os.path.dirname(__file__))

class Config:
    SECRET_KEY = os.environ.get('SECRET_KEY', 'vibe-coding-bot-battle-royale-2026-secret')
    MONGO_URI = os.environ.get(
        'MONGO_URI',
        'mongodb+srv://Owais:123@cluster0.rwplhxs.mongodb.net/?appName=Cluster0'
    )
    MONGO_DB_NAME = os.environ.get('MONGO_DB_NAME', 'botbattle')
    JWT_SECRET_KEY = os.environ.get('JWT_SECRET_KEY', 'vibe-coding-jwt-secret-2026')
    JWT_ACCESS_TOKEN_EXPIRES = 86400  # 24 hours in seconds
    UPLOAD_FOLDER = os.path.join(BASE_DIR, 'bot_uploads')
    MAX_CONTENT_LENGTH = 50 * 1024  # 50KB max bot file size
