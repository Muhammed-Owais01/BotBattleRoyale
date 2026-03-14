import { MongoClient, Db } from 'mongodb';

const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://Owais:123@cluster0.rwplhxs.mongodb.net/?appName=Cluster0';
const DB_NAME = process.env.MONGO_DB_NAME || 'botbattle';

let cachedClient: MongoClient | null = null;
let cachedDb: Db | null = null;

export async function getDb(): Promise<Db> {
  if (cachedDb) return cachedDb;

  const client = new MongoClient(MONGO_URI, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
  });
  await client.connect();
  cachedClient = client;
  cachedDb = client.db(DB_NAME);

  // Ensure indexes
  await cachedDb.collection('users').createIndex({ username: 1 }, { unique: true });
  await cachedDb.collection('users').createIndex({ email: 1 }, { unique: true });

  return cachedDb;
}
