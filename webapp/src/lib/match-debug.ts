import fs from 'fs/promises';
import path from 'path';
import { getDb } from './db';

function sanitize(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '_');
}

function estimateSerializedBytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

function downsampleTimeline(
  timeline: Array<{ turn: number; events: any[] }>,
  stride: number,
): Array<{ turn: number; events: any[] }> {
  if (stride <= 1 || timeline.length <= 2) return timeline;
  const sampled: Array<{ turn: number; events: any[] }> = [];
  for (let i = 0; i < timeline.length; i += 1) {
    if (i % stride === 0 || i === timeline.length - 1) sampled.push(timeline[i]);
  }
  return sampled;
}

export async function writeMainMapDebugLog(params: {
  tournamentId: string;
  matchId: string;
  roundNumber: number;
  arrivalFrameCount: number;
  mainFrames: any[];
  liveEventDebug?: any;
}): Promise<string | null> {
  const { tournamentId, matchId, roundNumber, arrivalFrameCount, mainFrames, liveEventDebug } = params;

  const summary = {
    floorIsLavaDamageTurns: [] as number[],
    bombSpawnTurns: [] as number[],
    bombExplodeTurns: [] as number[],
    pulseDamageTurns: [] as number[],
  };

  const rawTimeline: Array<{ turn: number; events: any[] }> = [];
  for (const frame of mainFrames ?? []) {
    if (!Array.isArray(frame?.events) || frame.events.length === 0) continue;
    const turn = frame.turn ?? 0;
    const filtered = frame.events.filter((evt: any) => {
      if (!evt || typeof evt !== 'object') return false;
      if (evt.type === 'bomb_spawn' || evt.type === 'bomb_explode' || evt.type === 'pulse_damage') return true;
      if (evt.attacker === 'floor_is_lava') return true;
      return false;
    });
    if (filtered.length === 0) continue;

    for (const evt of filtered) {
      if (evt.type === 'bomb_spawn') summary.bombSpawnTurns.push(turn);
      if (evt.type === 'bomb_explode') summary.bombExplodeTurns.push(turn);
      if (evt.type === 'pulse_damage') summary.pulseDamageTurns.push(turn);
      if (evt.attacker === 'floor_is_lava') summary.floorIsLavaDamageTurns.push(turn);
    }

    rawTimeline.push({ turn, events: filtered });
  }

  let timeline = rawTimeline;
  let storedLiveEventDebug: any = liveEventDebug ?? null;
  let timelineStride = 1;
  const maxDocBytes = Number.parseInt(process.env.MATCH_DEBUG_MAX_DOC_BYTES ?? '', 10) || (2 * 1024 * 1024);

  let estimatedBytes = estimateSerializedBytes({
    tournament_id: tournamentId,
    match_id: matchId,
    round_number: roundNumber,
    arrival_frame_count: arrivalFrameCount,
    summary,
    timeline,
    live_event_debug: storedLiveEventDebug,
  });

  while (estimatedBytes > maxDocBytes && timeline.length > 50 && timelineStride < 64) {
    timelineStride *= 2;
    timeline = downsampleTimeline(rawTimeline, timelineStride);
    estimatedBytes = estimateSerializedBytes({
      tournament_id: tournamentId,
      match_id: matchId,
      round_number: roundNumber,
      arrival_frame_count: arrivalFrameCount,
      summary,
      timeline,
      live_event_debug: storedLiveEventDebug,
    });
  }

  if (estimatedBytes > maxDocBytes && storedLiveEventDebug !== null) {
    storedLiveEventDebug = null;
    estimatedBytes = estimateSerializedBytes({
      tournament_id: tournamentId,
      match_id: matchId,
      round_number: roundNumber,
      arrival_frame_count: arrivalFrameCount,
      summary,
      timeline,
      live_event_debug: storedLiveEventDebug,
    });
  }

  let truncationApplied = false;
  if (estimatedBytes > maxDocBytes && timeline.length > 100) {
    truncationApplied = true;
    timeline = [...timeline.slice(0, 50), ...timeline.slice(-50)];
    estimatedBytes = estimateSerializedBytes({
      tournament_id: tournamentId,
      match_id: matchId,
      round_number: roundNumber,
      arrival_frame_count: arrivalFrameCount,
      summary,
      timeline,
      live_event_debug: storedLiveEventDebug,
    });
  }

  try {
    const db = await getDb();
    const now = new Date();
    const result = await db.collection('match_debug_logs').insertOne({
      tournament_id: tournamentId,
      match_id: matchId,
      round_number: roundNumber,
      created_at: now,
      created_at_iso: now.toISOString(),
      arrival_frame_count: arrivalFrameCount,
      main_map_turn_offset_in_replay: arrivalFrameCount,
      summary,
      timeline,
      timeline_stride: timelineStride,
      timeline_entries_original: rawTimeline.length,
      timeline_entries_stored: timeline.length,
      live_event_debug: storedLiveEventDebug,
      estimated_bytes: estimatedBytes,
      truncation_applied: truncationApplied,
    });
    return `mongo:match_debug_logs/${result.insertedId.toString()}`;
  } catch (mongoErr: any) {
    console.warn(
      `[match-debug] Failed to persist Mongo debug log: ${mongoErr?.code ?? 'UNKNOWN'} ${mongoErr?.message ?? String(mongoErr)}`,
    );
  }

  const isServerlessReadonlyEnv = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const forceEnableFileLogs = process.env.ENABLE_MATCH_DEBUG_FILE_LOGS === '1';
  if (isServerlessReadonlyEnv && !forceEnableFileLogs) {
    return null;
  }

  const logsDir = path.join(process.cwd(), 'debug-logs', 'main-map-events');
  try {
    await fs.mkdir(logsDir, { recursive: true });
    const fileName = `${new Date().toISOString().replace(/[:.]/g, '-')}_${sanitize(tournamentId)}_${sanitize(matchId)}_r${roundNumber}.json`;
    const filePath = path.join(logsDir, fileName);
    const payload = {
      createdAt: new Date().toISOString(),
      tournamentId,
      matchId,
      roundNumber,
      arrivalFrameCount,
      mainMapTurnOffsetInReplay: arrivalFrameCount,
      liveEventDebug: storedLiveEventDebug,
      summary,
      timeline,
      timelineStride,
      timelineEntriesOriginal: rawTimeline.length,
      timelineEntriesStored: timeline.length,
      estimatedBytes,
      truncationApplied,
    };
    await fs.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8');
    return filePath;
  } catch (fileErr: any) {
    console.warn(
      `[match-debug] Failed to write file debug log: ${fileErr?.code ?? 'UNKNOWN'} ${fileErr?.message ?? String(fileErr)}`,
    );
    return null;
  }
}
