import { ObjectId } from 'mongodb';
import { getDb } from './db';
import { hashPassword, verifyPassword } from './auth';

// ── Types ────────────────────────────────────────────────────────
export interface UserDoc {
  _id?: ObjectId;
  id?: string;
  username: string;
  email: string;
  password_hash: string;
  is_admin: boolean;
  created_at: Date;
}

export interface BotSubmissionDoc {
  _id?: ObjectId;
  id?: string;
  user_id: string;
  bot_name: string;
  code: string;
  submitted_at: Date;
  updated_at: Date;
  is_active: boolean;
  username?: string;
}

export interface CompetitionDoc {
  _id?: ObjectId;
  id?: string;
  competition_name: string;
  run_at: Date;
  total_turns: number;
  results: any[];
}

// ── Helpers ──────────────────────────────────────────────────────
function idStr<T extends { _id?: ObjectId }>(doc: T): T & { id: string } {
  const d = { ...doc, id: doc._id!.toHexString() };
  delete (d as any)._id;
  return d as T & { id: string };
}

// ── User operations ─────────────────────────────────────────────
export async function createUser(username: string, email: string, password: string, isAdmin = false) {
  const db = await getDb();
  const doc: Omit<UserDoc, '_id' | 'id'> = {
    username,
    email,
    password_hash: await hashPassword(password),
    is_admin: isAdmin,
    created_at: new Date(),
  };
  const result = await db.collection('users').insertOne(doc);
  return idStr({ ...doc, _id: result.insertedId } as UserDoc);
}

export async function findUserByUsername(username: string) {
  const db = await getDb();
  const doc = await db.collection<UserDoc>('users').findOne({ username });
  return doc ? idStr(doc) : null;
}

export async function findUserByEmail(email: string) {
  const db = await getDb();
  const doc = await db.collection<UserDoc>('users').findOne({ email });
  return doc ? idStr(doc) : null;
}

export async function findUserById(userId: string) {
  const db = await getDb();
  const doc = await db.collection<UserDoc>('users').findOne({ _id: new ObjectId(userId) });
  return doc ? idStr(doc) : null;
}

export async function getAllUsers() {
  const db = await getDb();
  const docs = await db.collection<UserDoc>('users').find().toArray();
  return docs.map(idStr);
}

export async function checkUserPassword(user: UserDoc, password: string) {
  return verifyPassword(password, user.password_hash);
}

export function userToSafe(u: UserDoc & { id: string }) {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    is_admin: u.is_admin,
    created_at: u.created_at instanceof Date ? u.created_at.toISOString() : String(u.created_at),
  };
}

// ── BotSubmission operations ────────────────────────────────────
export async function createSubmission(userId: string, botName: string, code: string) {
  const db = await getDb();
  const now = new Date();
  const doc: Omit<BotSubmissionDoc, '_id' | 'id'> = {
    user_id: userId,
    bot_name: botName,
    code,
    submitted_at: now,
    updated_at: now,
    is_active: true,
  };
  const result = await db.collection('bot_submissions').insertOne(doc);
  return idStr({ ...doc, _id: result.insertedId } as any);
}

export async function deactivateUserBots(userId: string) {
  const db = await getDb();
  await db.collection('bot_submissions').updateMany(
    { user_id: userId, is_active: true },
    { $set: { is_active: false } },
  );
}

export async function getUserSubmissions(userId: string) {
  const db = await getDb();
  const docs = await db.collection<BotSubmissionDoc>('bot_submissions')
    .find({ user_id: userId })
    .sort({ updated_at: -1 })
    .toArray();
  return docs.map(idStr);
}

export async function getActiveSubmissions() {
  const db = await getDb();
  const docs = await db.collection<BotSubmissionDoc>('bot_submissions')
    .find({ is_active: true })
    .toArray();
  const enriched = [];
  for (const d of docs) {
    const s = idStr(d);
    const user = await findUserById(s.user_id);
    s.username = user?.username ?? undefined;
    enriched.push(s);
  }
  return enriched;
}

export async function findSubmissionById(subId: string) {
  const db = await getDb();
  const doc = await db.collection<BotSubmissionDoc>('bot_submissions')
    .findOne({ _id: new ObjectId(subId) });
  return doc ? idStr(doc) : null;
}

export async function deleteSubmission(subId: string) {
  const db = await getDb();
  await db.collection('bot_submissions').deleteOne({ _id: new ObjectId(subId) });
}

export async function submissionToDict(s: BotSubmissionDoc & { id: string }) {
  const user = await findUserById(s.user_id);
  return {
    id: s.id,
    user_id: s.user_id,
    bot_name: s.bot_name,
    code: s.code,
    submitted_at: s.submitted_at instanceof Date ? s.submitted_at.toISOString() : String(s.submitted_at),
    updated_at: s.updated_at instanceof Date ? s.updated_at.toISOString() : String(s.updated_at),
    is_active: s.is_active,
    username: user?.username ?? null,
  };
}

// ── Competition operations ──────────────────────────────────────
export async function createCompetition(name: string, totalTurns: number, results: any[]) {
  const db = await getDb();
  const doc: Omit<CompetitionDoc, '_id' | 'id'> = {
    competition_name: name,
    run_at: new Date(),
    total_turns: totalTurns,
    results,
  };
  const res = await db.collection('competition_results').insertOne(doc);
  return idStr({ ...doc, _id: res.insertedId } as any);
}

export async function getAllCompetitions(limit?: number) {
  const db = await getDb();
  let cursor = db.collection<CompetitionDoc>('competition_results').find().sort({ run_at: -1 });
  if (limit) cursor = cursor.limit(limit);
  const docs = await cursor.toArray();
  return docs.map(idStr);
}

export function competitionToDict(c: CompetitionDoc & { id: string }) {
  return {
    id: c.id,
    competition_name: c.competition_name,
    run_at: c.run_at instanceof Date ? c.run_at.toISOString() : String(c.run_at),
    total_turns: c.total_turns,
    results: c.results,
  };
}

// ── Init: ensure admin ──────────────────────────────────────────
export async function ensureAdminUser() {
  const admin = await findUserByUsername('admin');
  if (!admin) {
    await createUser('admin', 'admin@vibecoding.com', 'admin123', true);
  }
}
