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
  is_whitelisted?: boolean;
  created_at: Date;
  selected_sprite?: string;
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
  tournament_id?: string;
  round_number?: number;
  submission_source?: 'user' | 'auto';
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

const BSON_MAX_DOC_BYTES = 16 * 1024 * 1024;
const REPLAY_TARGET_DOC_BYTES = 14 * 1024 * 1024;
const LIVE_MATCH_TARGET_DOC_BYTES = 12 * 1024 * 1024;

function estimateSerializedBytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

function isTntCriticalFrame(frame: any): boolean {
  if (!frame || typeof frame !== 'object') return false;

  if (Array.isArray(frame.bombs) && frame.bombs.length > 0) return true;

  if (Array.isArray(frame.events)) {
    return frame.events.some((evt: any) => evt?.type === 'bomb_spawn' || evt?.type === 'bomb_explode');
  }

  return false;
}

function downsampleFrames(frames: any[], stride: number): any[] {
  if (!Array.isArray(frames) || frames.length <= 2 || stride <= 1) return frames;
  const sampled: any[] = [];
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (i % stride === 0 || i === frames.length - 1 || isTntCriticalFrame(frame)) {
      sampled.push(frame);
    }
  }
  return sampled;
}

function downsampleSpawnFrames(spawnFrames: Record<string, any[]>, stride: number): Record<string, any[]> {
  if (!spawnFrames || stride <= 1) return spawnFrames;
  const sampled: Record<string, any[]> = {};
  for (const [botId, frames] of Object.entries(spawnFrames)) {
    sampled[botId] = downsampleFrames(frames, stride);
  }
  return sampled;
}

// ── User operations ─────────────────────────────────────────────
export async function createUser(username: string, email: string, password: string, isAdmin = false) {
  const db = await getDb();
  const doc: Omit<UserDoc, '_id' | 'id'> = {
    username,
    email,
    password_hash: await hashPassword(password),
    is_admin: isAdmin,
    is_whitelisted: isAdmin,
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

export async function setWhitelistForAllNonAdmins(enabled: boolean) {
  const db = await getDb();
  return db.collection<UserDoc>('users').updateMany(
    { is_admin: { $ne: true } },
    { $set: { is_whitelisted: enabled } },
  );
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
    is_whitelisted: u.is_whitelisted || u.is_admin, // admins are inherently whitelisted
    created_at: u.created_at instanceof Date ? u.created_at.toISOString() : String(u.created_at),
    selected_sprite: u.selected_sprite,
  };
}

// ── BotSubmission operations ────────────────────────────────────
export async function createSubmission(
  userId: string,
  botName: string,
  code: string,
  meta: { tournament_id?: string; round_number?: number; submission_source?: 'user' | 'auto' } = {},
) {
  const db = await getDb();
  const now = new Date();
  const doc: Omit<BotSubmissionDoc, '_id' | 'id'> = {
    user_id: userId,
    bot_name: botName,
    code,
    submitted_at: now,
    updated_at: now,
    is_active: true,
    tournament_id: meta.tournament_id,
    round_number: meta.round_number,
    submission_source: meta.submission_source,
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

export async function getActiveSubmissionsPage(page: number, limit: number) {
  const db = await getDb();
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;

  const [total, docs] = await Promise.all([
    db.collection<BotSubmissionDoc>('bot_submissions').countDocuments({ is_active: true }),
    db.collection<BotSubmissionDoc>('bot_submissions')
      .find({ is_active: true })
      .sort({ updated_at: -1 })
      .skip(skip)
      .limit(safeLimit)
      .toArray(),
  ]);

  const enriched = [];
  for (const d of docs) {
    const s = idStr(d);
    const user = await findUserById(s.user_id);
    s.username = user?.username ?? undefined;
    enriched.push(s);
  }

  return {
    submissions: enriched,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

export async function getLatestSubmissionsByUserIds(userIds: string[]) {
  if (userIds.length === 0) return [];
  const db = await getDb();
  const docs = await db.collection<BotSubmissionDoc>('bot_submissions')
    .find({ user_id: { $in: userIds } })
    .sort({ updated_at: -1 })
    .toArray();

  const seen = new Set<string>();
  const latest: (BotSubmissionDoc & { id: string })[] = [];
  for (const d of docs) {
    if (seen.has(d.user_id)) continue;
    seen.add(d.user_id);
    latest.push(idStr(d));
  }

  const enriched = [];
  for (const s of latest) {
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
    tournament_id: s.tournament_id ?? null,
    round_number: typeof s.round_number === 'number' ? s.round_number : null,
    submission_source: s.submission_source ?? null,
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

function buildSubmissionQuery(options?: {
  includeInactive?: boolean;
  roundNumber?: number;
  tournamentId?: string;
  userId?: string;
}) {
  const query: Record<string, unknown> = {};
  if (!options?.includeInactive) {
    query.is_active = true;
  }
  if (typeof options?.roundNumber === 'number') {
    query.round_number = options.roundNumber;
  }
  if (options?.tournamentId) {
    query.tournament_id = options.tournamentId;
  }
  if (options?.userId) {
    query.user_id = options.userId;
  }
  return query;
}

export async function getSubmissions(options?: {
  includeInactive?: boolean;
  roundNumber?: number;
  tournamentId?: string;
  userId?: string;
}) {
  const db = await getDb();
  const query = buildSubmissionQuery(options);
  const docs = await db.collection<BotSubmissionDoc>('bot_submissions')
    .find(query)
    .sort({ updated_at: -1 })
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

export async function getSubmissionsPage(
  page: number,
  limit: number,
  options?: {
    includeInactive?: boolean;
    roundNumber?: number;
    tournamentId?: string;
    userId?: string;
  }
) {
  const db = await getDb();
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  const query = buildSubmissionQuery(options);

  const [total, docs] = await Promise.all([
    db.collection<BotSubmissionDoc>('bot_submissions').countDocuments(query),
    db.collection<BotSubmissionDoc>('bot_submissions')
      .find(query)
      .sort({ updated_at: -1 })
      .skip(skip)
      .limit(safeLimit)
      .toArray(),
  ]);

  const enriched = [];
  for (const d of docs) {
    const s = idStr(d);
    const user = await findUserById(s.user_id);
    s.username = user?.username ?? undefined;
    enriched.push(s);
  }

  return {
    submissions: enriched,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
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

// ── Match Replay operations ─────────────────────────────────────
export interface MatchReplayDoc {
  _id?: ObjectId;
  tournament_id: string;
  match_id: string;
  main_frames: any[];
  spawn_frames: Record<string, any[]>;
  results: any[];
  live_event_debug?: any;
  frame_stride?: number;
  created_at: Date;
}

export async function saveMatchReplay(
  tournamentId: string,
  matchId: string,
  mainFrames: any[],
  spawnFrames: Record<string, any[]>,
  results: any[],
  liveEventDebug?: any,
) {
  const db = await getDb();
  let storedMainFrames = mainFrames;
  let storedSpawnFrames = spawnFrames;
  let storedLiveEventDebug = liveEventDebug;
  let frameStride = 1;

  let estimatedBytes = estimateSerializedBytes({
    tournament_id: tournamentId,
    match_id: matchId,
    main_frames: storedMainFrames,
    spawn_frames: storedSpawnFrames,
    results,
    live_event_debug: storedLiveEventDebug,
  });

  while (estimatedBytes > REPLAY_TARGET_DOC_BYTES && frameStride < 128 && storedMainFrames.length > 100) {
    frameStride *= 2;
    storedMainFrames = downsampleFrames(mainFrames, frameStride);
    estimatedBytes = estimateSerializedBytes({
      tournament_id: tournamentId,
      match_id: matchId,
      main_frames: storedMainFrames,
      spawn_frames: storedSpawnFrames,
      results,
      live_event_debug: storedLiveEventDebug,
    });
  }

  if (estimatedBytes > REPLAY_TARGET_DOC_BYTES && Object.keys(storedSpawnFrames).length > 0) {
    storedSpawnFrames = {};
    estimatedBytes = estimateSerializedBytes({
      tournament_id: tournamentId,
      match_id: matchId,
      main_frames: storedMainFrames,
      spawn_frames: storedSpawnFrames,
      results,
      live_event_debug: storedLiveEventDebug,
    });
  }

  if (estimatedBytes > REPLAY_TARGET_DOC_BYTES && storedLiveEventDebug !== undefined) {
    storedLiveEventDebug = undefined;
    estimatedBytes = estimateSerializedBytes({
      tournament_id: tournamentId,
      match_id: matchId,
      main_frames: storedMainFrames,
      spawn_frames: storedSpawnFrames,
      results,
      live_event_debug: storedLiveEventDebug,
    });
  }

  if (estimatedBytes > BSON_MAX_DOC_BYTES) {
    throw new Error(
      `Replay payload is too large to store (${estimatedBytes} bytes). ` +
      `Try reducing target playback seconds for this round.`
    );
  }

  if (frameStride > 1 || Object.keys(storedSpawnFrames).length !== Object.keys(spawnFrames).length) {
    console.warn(
      `[match_replays] Reduced replay payload for ${tournamentId}/${matchId}: ` +
      `frame_stride=${frameStride}, estimated_bytes=${estimatedBytes}`
    );
  }

  // Upsert: replace if exists for this match
  await db.collection('match_replays').updateOne(
    { tournament_id: tournamentId, match_id: matchId },
    {
      $set: {
        tournament_id: tournamentId,
        match_id: matchId,
        main_frames: storedMainFrames,
        spawn_frames: storedSpawnFrames,
        results,
        live_event_debug: storedLiveEventDebug,
        frame_stride: frameStride,
        created_at: new Date(),
      },
    },
    { upsert: true },
  );
}

export async function getMatchReplay(tournamentId: string, matchId: string) {
  const db = await getDb();
  return db.collection<MatchReplayDoc>('match_replays').findOne(
    {
      tournament_id: tournamentId,
      match_id: matchId,
    },
    {
      sort: { created_at: -1, _id: -1 },
    },
  );
}

export async function deleteMatchReplays(tournamentId: string) {
  const db = await getDb();
  await db.collection('match_replays').deleteMany({ tournament_id: tournamentId });
}

// ── Live Match operations (tournament spawn phase for users) ────
export interface LiveMatchDoc {
  _id?: ObjectId;
  tournament_id: string;
  match_id: string;
  status: 'running' | 'done';
  /** Maps botId (e.g. "username_botname") → user_id */
  bot_user_map: Record<string, string>;
  /** Per-bot spawn phase frames, keyed by botId */
  spawn_frames: Record<string, any[]>;
  /** Per-bot spawn results (placement etc), keyed by botId */
  spawn_results: Record<string, any[]>;
  /** Epoch ms when ALL clients should start playback simultaneously */
  playback_start: number;
  spawn_frame_stride?: number;
  created_at: Date;
  finished_at?: Date;
}

export async function createLiveMatch(
  tournamentId: string,
  matchId: string,
  botUserMap: Record<string, string>,
  spawnFrames: Record<string, any[]>,
  spawnResults: Record<string, any[]>,
  playbackStart: number,
) {
  const db = await getDb();
  let storedSpawnFrames = spawnFrames;
  let spawnFrameStride = 1;

  let estimatedBytes = estimateSerializedBytes({
    tournament_id: tournamentId,
    match_id: matchId,
    status: 'running',
    bot_user_map: botUserMap,
    spawn_frames: storedSpawnFrames,
    spawn_results: spawnResults,
    playback_start: playbackStart,
  });

  while (estimatedBytes > LIVE_MATCH_TARGET_DOC_BYTES && spawnFrameStride < 64) {
    spawnFrameStride *= 2;
    storedSpawnFrames = downsampleSpawnFrames(spawnFrames, spawnFrameStride);
    estimatedBytes = estimateSerializedBytes({
      tournament_id: tournamentId,
      match_id: matchId,
      status: 'running',
      bot_user_map: botUserMap,
      spawn_frames: storedSpawnFrames,
      spawn_results: spawnResults,
      playback_start: playbackStart,
    });
  }

  if (estimatedBytes > BSON_MAX_DOC_BYTES) {
    // Last resort: keep live match active but omit heavy spawn frames.
    storedSpawnFrames = {};
    spawnFrameStride = 0;
    estimatedBytes = estimateSerializedBytes({
      tournament_id: tournamentId,
      match_id: matchId,
      status: 'running',
      bot_user_map: botUserMap,
      spawn_frames: storedSpawnFrames,
      spawn_results: spawnResults,
      playback_start: playbackStart,
    });
  }

  if (spawnFrameStride !== 1) {
    console.warn(
      `[live_matches] Reduced spawn payload for ${tournamentId}/${matchId}: ` +
      `spawn_frame_stride=${spawnFrameStride}, estimated_bytes=${estimatedBytes}`
    );
  }

  await db.collection('live_matches').updateOne(
    { tournament_id: tournamentId, match_id: matchId },
    {
      $set: {
        tournament_id: tournamentId,
        match_id: matchId,
        status: 'running',
        bot_user_map: botUserMap,
        spawn_frames: storedSpawnFrames,
        spawn_results: spawnResults,
        playback_start: playbackStart,
        spawn_frame_stride: spawnFrameStride,
        created_at: new Date(),
      },
    },
    { upsert: true },
  );
}

export async function finishLiveMatch(tournamentId: string, matchId: string) {
  const db = await getDb();
  // Mark as done and strip heavy frame data — no longer needed for polling
  await db.collection('live_matches').updateOne(
    { tournament_id: tournamentId, match_id: matchId },
    {
      $set: { status: 'done', finished_at: new Date(), spawn_frames: {}, spawn_results: {} },
    },
  );
}

/** Find any active live match that a user is participating in */
export async function findLiveMatchForUser(userId: string) {
  const db = await getDb();
  // Find running matches where this user's ID is in bot_user_map values
  const docs = await db.collection<LiveMatchDoc>('live_matches')
    .find({ status: 'running' })
    .toArray();
  for (const doc of docs) {
    for (const [botId, uid] of Object.entries(doc.bot_user_map)) {
      if (uid === userId) {
        return { doc, botId };
      }
    }
  }
  return null;
}

export async function deleteLiveMatches(tournamentId: string) {
  const db = await getDb();
  await db.collection('live_matches').deleteMany({ tournament_id: tournamentId });
}

/** Delete finished live matches older than the given age (default 1 hour) */
export async function cleanupOldLiveMatches(maxAgeMs = 60 * 60 * 1000) {
  const db = await getDb();
  const cutoff = new Date(Date.now() - maxAgeMs);
  await db.collection('live_matches').deleteMany({
    status: 'done',
    finished_at: { $lt: cutoff },
  });
}
// ── Global Settings operations ─────────────────────────────────
export interface SettingsDoc {
  _id?: ObjectId;
  key: string;
  value: any;
  updated_at: Date;
}

const TESTING_PHASE_SETTING_KEY = 'testing_phase_enabled';

export async function getSetting<T = any>(key: string): Promise<T | null> {
  const db = await getDb();
  const doc = await db.collection<SettingsDoc>('settings').findOne({ key });
  return doc ? doc.value as T : null;
}

export async function setSetting(key: string, value: any) {
  const db = await getDb();
  await db.collection('settings').updateOne(
    { key },
    { $set: { key, value, updated_at: new Date() } },
    { upsert: true }
  );
}

export async function getTestingPhaseEnabled(): Promise<boolean> {
  const enabled = await getSetting<boolean>(TESTING_PHASE_SETTING_KEY);
  return enabled === true;
}

export async function setTestingPhaseEnabled(enabled: boolean) {
  await setSetting(TESTING_PHASE_SETTING_KEY, enabled);
}
