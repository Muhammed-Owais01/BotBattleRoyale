import { MongoClient, Db } from 'mongodb';

// const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://Owais:123@cluster0.rwplhxs.mongodb.net/?appName=Cluster0';
const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://owais:6js9FLpYMK9nvuX0@cluster0.j0nyemw.mongodb.net';
const DB_NAME = process.env.MONGO_DB_NAME || 'botbattle';

function getEnvInt(name: string, fallback: number): number {
  const rawValue = process.env[name];
  if (!rawValue) return fallback;

  const parsed = Number.parseInt(rawValue, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const MAX_POOL_SIZE = getEnvInt('MONGO_MAX_POOL_SIZE', 20);
const SERVER_SELECTION_TIMEOUT_MS = getEnvInt('MONGO_SERVER_SELECTION_TIMEOUT_MS', 15000);
const CONNECT_TIMEOUT_MS = getEnvInt('MONGO_CONNECT_TIMEOUT_MS', 15000);
const CONNECT_RETRY_COUNT = getEnvInt('MONGO_CONNECT_RETRY_COUNT', 1);
const CONNECT_RETRY_DELAY_MS = getEnvInt('MONGO_CONNECT_RETRY_DELAY_MS', 500);
const DB_HEALTH_LOGS_ENABLED = process.env.MONGO_HEALTH_LOGS !== '0';

let cachedClient: MongoClient | null = null;
let cachedDb: Db | null = null;
let ensuredIndexes = false;

const globalForMongo = globalThis as typeof globalThis & {
  mongoClient?: MongoClient;
  mongoClientPromise?: Promise<MongoClient>;
  mongoDb?: Db;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

async function connectWithRetry(client: MongoClient): Promise<MongoClient> {
  const totalAttempts = CONNECT_RETRY_COUNT + 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    const startedAt = Date.now();

    try {
      const connectedClient = await client.connect();

      if (DB_HEALTH_LOGS_ENABLED && attempt > 1) {
        console.info(
          `[db] MongoDB connection recovered on attempt ${attempt}/${totalAttempts} after ${Date.now() - startedAt}ms`
        );
      }

      return connectedClient;
    } catch (error) {
      lastError = error;

      if (DB_HEALTH_LOGS_ENABLED) {
        console.warn(
          `[db] MongoDB connect attempt ${attempt}/${totalAttempts} failed after ${Date.now() - startedAt}ms: ${getErrorMessage(error)}`
        );
      }

      if (attempt < totalAttempts) {
        await sleep(CONNECT_RETRY_DELAY_MS);
      }
    }
  }

  throw lastError;
}

async function ensureIndexes(db: Db): Promise<void> {
  if (ensuredIndexes) return;
  await db.collection('users').createIndex({ username: 1 }, { unique: true });
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  ensuredIndexes = true;
}

export async function getDb(): Promise<Db> {
  if (cachedDb) return cachedDb;

  if (globalForMongo.mongoDb) {
    cachedDb = globalForMongo.mongoDb;
    return cachedDb;
  }

  if (!cachedClient) {
    cachedClient =
      globalForMongo.mongoClient ||
      new MongoClient(MONGO_URI, {
        maxPoolSize: MAX_POOL_SIZE,
        serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
        connectTimeoutMS: CONNECT_TIMEOUT_MS,
      });
    globalForMongo.mongoClient = cachedClient;
  }

  if (!globalForMongo.mongoClientPromise) {
    globalForMongo.mongoClientPromise = connectWithRetry(cachedClient);
  }

  try {
    const client = await globalForMongo.mongoClientPromise;
    cachedClient = client;
    cachedDb = client.db(DB_NAME);
    globalForMongo.mongoDb = cachedDb;
  } catch (error) {
    globalForMongo.mongoClientPromise = undefined;
    throw error;
  }

  await ensureIndexes(cachedDb);

  return cachedDb;
}
