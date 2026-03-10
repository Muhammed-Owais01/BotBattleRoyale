import { MongoClient, Db, ObjectId } from 'mongodb';

// Use standard mongodb:// URI (not mongodb+srv://) to avoid SRV DNS lookups broken in Node v24
const MONGO_URI = process.env.MONGO_URI || 'mongodb://Owais:123@ac-ff718jy-shard-00-00.rwplhxs.mongodb.net:27017,ac-ff718jy-shard-00-01.rwplhxs.mongodb.net:27017,ac-ff718jy-shard-00-02.rwplhxs.mongodb.net:27017/botbattle?tls=true&authSource=admin&replicaSet=atlas-10c2ya-shard-0';
const DB_NAME = process.env.MONGO_DB_NAME || 'botbattle';

let cachedClient: MongoClient | null = null;
let cachedDb: Db | null = null;
let memoryDb: MemoryDb | null = null;

// ── In-memory MongoDB-compatible implementation ──────────────────

class MemoryCursor {
  private docs: any[];
  constructor(docs: any[]) { this.docs = [...docs]; }
  sort(spec: Record<string, number>) {
    const key = Object.keys(spec)[0];
    const dir = spec[key];
    this.docs.sort((a, b) => {
      if (a[key] < b[key]) return -dir;
      if (a[key] > b[key]) return dir;
      return 0;
    });
    return this;
  }
  limit(n: number) { this.docs = this.docs.slice(0, n); return this; }
  async toArray() { return this.docs; }
}

class MemoryCollection {
  private docs: any[] = [];
  private uniqueIndexes: string[] = [];

  async createIndex(spec: Record<string, number>, options?: { unique?: boolean }) {
    if (options?.unique) {
      const key = Object.keys(spec)[0];
      if (!this.uniqueIndexes.includes(key)) this.uniqueIndexes.push(key);
    }
  }

  async insertOne(doc: any) {
    const newDoc = { ...doc, _id: doc._id || new ObjectId() };
    for (const key of this.uniqueIndexes) {
      if (this.docs.some(d => d[key] === newDoc[key])) {
        throw new Error(`Duplicate key: ${key}`);
      }
    }
    this.docs.push(newDoc);
    return { insertedId: newDoc._id };
  }

  async findOne(filter: Record<string, any>) {
    return this.docs.find(d => this.matches(d, filter)) || null;
  }

  find(filter: Record<string, any> = {}) {
    const results = this.docs.filter(d => this.matches(d, filter));
    return new MemoryCursor(results);
  }

  async updateOne(filter: Record<string, any>, update: Record<string, any>) {
    const doc = this.docs.find(d => this.matches(d, filter));
    if (doc && update.$set) Object.assign(doc, update.$set);
    return { matchedCount: doc ? 1 : 0, modifiedCount: doc ? 1 : 0 };
  }

  async updateMany(filter: Record<string, any>, update: Record<string, any>) {
    const matched = this.docs.filter(d => this.matches(d, filter));
    if (update.$set) matched.forEach(d => Object.assign(d, update.$set));
    return { matchedCount: matched.length, modifiedCount: matched.length };
  }

  async deleteOne(filter: Record<string, any>) {
    const idx = this.docs.findIndex(d => this.matches(d, filter));
    if (idx >= 0) this.docs.splice(idx, 1);
    return { deletedCount: idx >= 0 ? 1 : 0 };
  }

  private matches(doc: any, filter: Record<string, any>): boolean {
    for (const [key, val] of Object.entries(filter)) {
      const docVal = doc[key];
      if (val instanceof ObjectId) {
        if (!(docVal instanceof ObjectId) || !val.equals(docVal)) return false;
      } else if (docVal !== val) {
        return false;
      }
    }
    return true;
  }
}

class MemoryDb {
  private collections = new Map<string, MemoryCollection>();
  collection(name: string): MemoryCollection {
    if (!this.collections.has(name)) this.collections.set(name, new MemoryCollection());
    return this.collections.get(name)!;
  }
}

// ── Exported getDb ───────────────────────────────────────────────

export async function getDb(): Promise<any> {
  // If a real MONGO_URI is configured, use real MongoDB
  if (MONGO_URI) {
    if (cachedDb) return cachedDb;
    const client = new MongoClient(MONGO_URI);
    await client.connect();
    cachedClient = client;
    cachedDb = client.db(DB_NAME);
    await cachedDb.collection('users').createIndex({ username: 1 }, { unique: true });
    await cachedDb.collection('users').createIndex({ email: 1 }, { unique: true });
    return cachedDb;
  }

  // Otherwise use in-memory database
  if (memoryDb) return memoryDb;
  memoryDb = new MemoryDb();
  await memoryDb.collection('users').createIndex({ username: 1 }, { unique: true });
  await memoryDb.collection('users').createIndex({ email: 1 }, { unique: true });
  console.log('[db] Using in-memory database (set MONGO_URI env var for persistent MongoDB)');
  return memoryDb;
}
