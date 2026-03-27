import { spawn } from 'child_process';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

function boolArg(value, fallback = false) {
  if (value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'yes', 'y'].includes(String(value).toLowerCase());
}

function runNodeScript(scriptName, args = []) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [scriptName, ...args], {
      cwd: new URL('..', import.meta.url),
      stdio: 'inherit',
      shell: false,
    });

    proc.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${scriptName} exited with code ${code}`));
    });

    proc.on('error', reject);
  });
}

async function requestJson(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  let data;
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  return { res, data };
}

function assertStatus(actual, expected, context, payload) {
  if (actual !== expected) {
    throw new Error(`${context} failed. Expected status ${expected}, got ${actual}. Payload: ${JSON.stringify(payload)}`);
  }
}

function buildBotCode(mode = 'safe') {
  if (mode === 'aggressive') {
    return `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const me = gs.myBot;
    if (!gs.otherBots || gs.otherBots.length === 0) return 'STAY';
    const target = gs.otherBots[0];
    const dx = target.position[0] - me.position[0];
    const dy = target.position[1] - me.position[1];
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      if (dx === 1) return 'PUSH_RIGHT';
      if (dx === -1) return 'PUSH_LEFT';
      if (dy === 1) return 'PUSH_DOWN';
      if (dy === -1) return 'PUSH_UP';
    }
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'MOVE_RIGHT' : 'MOVE_LEFT';
    return dy > 0 ? 'MOVE_DOWN' : 'MOVE_UP';
  }
}
`;
  }

  return `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const moves = ['MOVE_UP', 'MOVE_DOWN', 'MOVE_LEFT', 'MOVE_RIGHT', 'STAY'];
    return moves[gs.turn % moves.length];
  }
}
`;
}

async function login(baseUrl, username, password) {
  const { res, data } = await requestJson(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assertStatus(res.status, 200, `Login for ${username}`, data);
  return data.token;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const baseUrl = String(args.baseUrl ?? process.env.BASE_URL ?? 'http://localhost:3000');
  const players = Math.max(4, Number(args.players ?? 10));
  const adminUser = String(args.adminUser ?? 'admin');
  const adminPass = String(args.adminPass ?? 'admin123');
  const userPass = String(args.userPass ?? 'loadtest123');
  const skipCleanup = boolArg(args['skip-cleanup'], false);

  const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000).toString(36)}`;
  const prefix = String(args.prefix ?? `flowtest_${runId}`);

  console.log(`\n[1/10] Seeding ${players} users+bots with prefix: ${prefix}`);
  await runNodeScript('scripts/seed-loadtest.mjs', [
    '--players', String(players),
    '--prefix', prefix,
    '--password', userPass,
  ]);

  let tournamentId = null;

  try {
    console.log('\n[2/10] Logging in admin');
    const adminToken = await login(baseUrl, adminUser, adminPass);

    console.log('\n[3/10] Finding seeded submissions');
    const subsResp = await requestJson(baseUrl, '/api/admin/submissions', {
      method: 'GET',
      token: adminToken,
    });
    assertStatus(subsResp.res.status, 200, 'Fetch admin submissions', subsResp.data);

    const seededSubs = (subsResp.data.submissions || []).filter((s) =>
      typeof s.username === 'string' && s.username.startsWith(`${prefix}_user_`)
    );

    if (seededSubs.length < 4) {
      throw new Error(`Expected at least 4 seeded submissions, found ${seededSubs.length}.`);
    }

    console.log(`Found ${seededSubs.length} seeded active submissions.`);

    console.log('\n[4/10] Creating tournament with short test settings');
    const createResp = await requestJson(baseUrl, '/api/admin/tournaments', {
      method: 'POST',
      token: adminToken,
      body: {
        action: 'create',
        name: `${prefix}_tournament`,
        players_per_match: 5,
        total_rounds: 3,
        round_configs: [
          { round_number: 1, coding_time_minutes: 1, target_playback_seconds: 8, winners_per_match: 2, losers_per_match: 2 },
          { round_number: 2, coding_time_minutes: 1, target_playback_seconds: 8, winners_per_match: 2, losers_per_match: 0 },
          { round_number: 3, coding_time_minutes: 1, target_playback_seconds: 10, winners_per_match: 4, losers_per_match: 0 },
        ],
      },
    });
    assertStatus(createResp.res.status, 201, 'Create tournament', createResp.data);
    tournamentId = createResp.data.tournament?.id;

    if (!tournamentId) throw new Error('Tournament ID missing after create.');

    console.log(`Tournament created: ${tournamentId}`);

    console.log('\n[5/10] Adding only seeded users as participants');
    const addResp = await requestJson(baseUrl, '/api/admin/tournaments', {
      method: 'POST',
      token: adminToken,
      body: {
        action: 'add_participants',
        tournament_id: tournamentId,
        submission_ids: seededSubs.map((s) => s.id),
      },
    });
    assertStatus(addResp.res.status, 200, 'Add participants', addResp.data);

    console.log('\n[6/10] Starting coding phase (Round 1)');
    const codingResp = await requestJson(baseUrl, '/api/admin/tournaments', {
      method: 'POST',
      token: adminToken,
      body: { action: 'start_coding_phase', tournament_id: tournamentId, round_number: 1 },
    });
    assertStatus(codingResp.res.status, 200, 'Start coding phase', codingResp.data);

    const statusResp = await requestJson(baseUrl, '/api/competition/status', {
      method: 'GET',
    });
    assertStatus(statusResp.res.status, 200, 'Fetch public competition status', statusResp.data);
    if (!statusResp.data.active) {
      throw new Error('Competition status is not active after starting coding phase.');
    }
    if (statusResp.data.tournament_id !== tournamentId) {
      throw new Error(
        `Different active competition detected (${statusResp.data.tournament_id}) while testing ${tournamentId}. ` +
        'Complete or delete the other active competition, then rerun.'
      );
    }
    if (statusResp.data.submissions_locked) {
      throw new Error('Submissions are still locked right after start_coding_phase.');
    }

    const firstUser = seededSubs[0].username;
    const secondUser = seededSubs[1].username;

    console.log(`\n[7/10] Verifying submission works during coding phase (${firstUser})`);
    const userTokenA = await login(baseUrl, firstUser, userPass);
    const submitDuringCoding = await requestJson(baseUrl, '/api/bots', {
      method: 'POST',
      token: userTokenA,
      body: { bot_name: 'round1_update', code: buildBotCode('aggressive') },
    });
    assertStatus(submitDuringCoding.res.status, 201, 'Submit during coding phase', submitDuringCoding.data);

    console.log('\n[8/10] Locking submissions and verifying late submit is blocked');
    const lockResp = await requestJson(baseUrl, '/api/admin/tournaments', {
      method: 'POST',
      token: adminToken,
      body: { action: 'lock_submissions', tournament_id: tournamentId },
    });
    assertStatus(lockResp.res.status, 200, 'Lock submissions', lockResp.data);

    const userTokenB = await login(baseUrl, secondUser, userPass);
    const submitAfterLock = await requestJson(baseUrl, '/api/bots', {
      method: 'POST',
      token: userTokenB,
      body: { bot_name: 'late_submit', code: buildBotCode('safe') },
    });
    assertStatus(submitAfterLock.res.status, 423, 'Submit after lock should fail', submitAfterLock.data);

    console.log('\n[9/10] Starting matches, generating round, running first match');
    const startMatchesResp = await requestJson(baseUrl, '/api/admin/tournaments', {
      method: 'POST',
      token: adminToken,
      body: { action: 'start_matches_phase', tournament_id: tournamentId, round_number: 1 },
    });
    assertStatus(startMatchesResp.res.status, 200, 'Start matches phase', startMatchesResp.data);

    const genResp = await requestJson(baseUrl, '/api/admin/tournaments', {
      method: 'POST',
      token: adminToken,
      body: { action: 'auto_generate_matches', tournament_id: tournamentId, round_number: 1 },
    });
    assertStatus(genResp.res.status, 200, 'Auto-generate matches', genResp.data);

    const tResp = await requestJson(baseUrl, `/api/admin/tournaments/${tournamentId}`, {
      method: 'GET',
      token: adminToken,
    });
    assertStatus(tResp.res.status, 200, 'Fetch tournament details', tResp.data);

    const round1 = (tResp.data.tournament?.rounds || []).find((r) => r.round_number === 1);
    if (!round1) throw new Error('Round 1 missing after auto-generate.');

    const runnableMatch = (round1.matches || []).find((m) => (m.participants || []).length >= 2);
    if (!runnableMatch) throw new Error('No runnable match with >=2 participants found in round 1.');

    const runResp = await requestJson(baseUrl, `/api/admin/tournaments/${tournamentId}`, {
      method: 'POST',
      token: adminToken,
      body: { round_number: 1, match_id: runnableMatch.match_id },
    });
    assertStatus(runResp.res.status, 200, 'Run round 1 match', runResp.data);

    if (!Array.isArray(runResp.data.results) || runResp.data.results.length < 2) {
      throw new Error('Match run succeeded but results are missing/invalid.');
    }

    console.log('\n[10/10] Tournament flow test passed ✅');
    console.log(`- Tournament ID: ${tournamentId}`);
    console.log(`- Match ID: ${runResp.data.match_id}`);
    console.log(`- Match turns: ${runResp.data.total_turns}`);
  } finally {
    if (!skipCleanup) {
      console.log('\n[Cleanup] Removing seeded users/bots and prefixed tournaments...');
      await runNodeScript('scripts/cleanup-loadtest.mjs', [
        '--prefix', prefix,
        '--purge-tournaments', 'true',
        '--purge-active', 'true',
      ]);
      console.log('[Cleanup] Done.');
    } else {
      console.log('\n[Cleanup] Skipped (--skip-cleanup=true).');
      console.log(`Use: npm run loadtest:cleanup -- --prefix ${prefix} --purge-tournaments true --purge-active true`);
    }
  }
}

main().catch((error) => {
  console.error('\nTournament flow test failed ❌');
  console.error(error.message);
  process.exitCode = 1;
});
