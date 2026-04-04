import fs from 'fs/promises';
import path from 'path';

function sanitize(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '_');
}

export async function writeMainMapDebugLog(params: {
  tournamentId: string;
  matchId: string;
  roundNumber: number;
  arrivalFrameCount: number;
  mainFrames: any[];
  liveEventDebug?: any;
}) {
  const { tournamentId, matchId, roundNumber, arrivalFrameCount, mainFrames, liveEventDebug } = params;

  const logsDir = path.join(process.cwd(), 'debug-logs', 'main-map-events');
  await fs.mkdir(logsDir, { recursive: true });

  const fileName = `${new Date().toISOString().replace(/[:.]/g, '-')}_${sanitize(tournamentId)}_${sanitize(matchId)}_r${roundNumber}.json`;
  const filePath = path.join(logsDir, fileName);

  const summary = {
    floorIsLavaDamageTurns: [] as number[],
    bombSpawnTurns: [] as number[],
    bombExplodeTurns: [] as number[],
    pulseDamageTurns: [] as number[],
  };

  const timeline: Array<{ turn: number; events: any[] }> = [];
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

    timeline.push({ turn, events: filtered });
  }

  const payload = {
    createdAt: new Date().toISOString(),
    tournamentId,
    matchId,
    roundNumber,
    arrivalFrameCount,
    mainMapTurnOffsetInReplay: arrivalFrameCount,
    liveEventDebug: liveEventDebug ?? null,
    summary,
    timeline,
  };

  await fs.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return filePath;
}
