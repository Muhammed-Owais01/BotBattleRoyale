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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function assertOk(res, data, context, expected = [200]) {
  if (!expected.includes(res.status)) {
    throw new Error(`${context} failed. status=${res.status} payload=${JSON.stringify(data)}`);
  }
}

function buildBotCode(variant = 0) {
  if (variant % 3 === 0) {
    return `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const me = gs.myBot;
    const enemies = gs.otherBots || [];
    if (enemies.length === 0) return 'STAY';
    const t = enemies[0];
    const dx = t.position[0] - me.position[0];
    const dy = t.position[1] - me.position[1];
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

  if (variant % 3 === 1) {
    return `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const dirs = ['MOVE_UP', 'MOVE_DOWN', 'MOVE_LEFT', 'MOVE_RIGHT'];
    return dirs[(gs.turn + 1) % dirs.length];
  }
}
`;
  }

  return `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    if ((gs.turn || 0) % 4 === 0) return 'STAY';
    const dirs = ['MOVE_LEFT', 'MOVE_RIGHT', 'MOVE_UP', 'MOVE_DOWN'];
    return dirs[Math.floor(Math.random() * dirs.length)];
  }
}
`;
}

async function login(baseUrl, username, password) {
  const { res, data } = await requestJson(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assertOk(res, data, `Login ${username}`, [200]);
  return data.token;
}

async function registerOrLogin(baseUrl, username, email, password) {
  const registerRes = await requestJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { username, email, password },
  });

  if (registerRes.res.status === 201) {
    return registerRes.data.token;
  }

  if (registerRes.res.status === 409) {
    return login(baseUrl, username, password);
  }

  throw new Error(`Register ${username} failed. status=${registerRes.res.status} payload=${JSON.stringify(registerRes.data)}`);
}

async function adminAction(baseUrl, adminToken, action, payload = {}) {
  const { res, data } = await requestJson(baseUrl, '/api/admin/tournaments', {
    method: 'POST',
    token: adminToken,
    body: { action, ...payload },
  });
  assertOk(res, data, `Admin action ${action}`, [200, 201]);
  return data;
}

async function fetchTournament(baseUrl, adminToken, tournamentId) {
  const { res, data } = await requestJson(baseUrl, `/api/admin/tournaments/${tournamentId}`, {
    method: 'GET',
    token: adminToken,
  });
  assertOk(res, data, 'Fetch tournament', [200]);
  return data.tournament;
}

async function runAllPendingMatches(baseUrl, adminToken, tournamentId, roundNumber) {
  let ran = 0;
  for (;;) {
    const t = await fetchTournament(baseUrl, adminToken, tournamentId);
    const round = (t.rounds || []).find((r) => r.round_number === roundNumber);
    if (!round) return ran;

    const nextMatch = (round.matches || []).find((m) => m.status !== 'completed' && (m.participants || []).length >= 2);
    if (!nextMatch) return ran;

    console.log(`Running round ${roundNumber} match ${nextMatch.match_id} with ${nextMatch.participants.length} participants...`);
    const { res, data } = await requestJson(baseUrl, `/api/admin/tournaments/${tournamentId}`, {
      method: 'POST',
      token: adminToken,
      body: { round_number: roundNumber, match_id: nextMatch.match_id },
    });
    assertOk(res, data, `Run match ${nextMatch.match_id}`, [200]);
    ran++;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const baseUrl = String(args.baseUrl ?? 'http://localhost:3000');
  const players = Math.max(4, Number(args.players ?? 12));
  const rounds = Math.max(1, Math.min(3, Number(args.rounds ?? 1)));
  const codingSeconds = Math.max(20, Number(args.codingSeconds ?? 60));
  const submitSpreadMs = Math.max(300, Number(args.submitSpreadMs ?? 2500));
  const adminUser = String(args.adminUser ?? 'admin');
  const adminPass = String(args.adminPass ?? 'admin123');
  const userPass = String(args.userPass ?? 'loadtest123');
  const finalize = boolArg(args.finalize, true);

  const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000).toString(36)}`;
  const prefix = String(args.prefix ?? `visual_${runId}`);

  console.log(`Preparing visual simulation: prefix=${prefix}, players=${players}, rounds=${rounds}`);
  console.log('Open the admin tournament page in browser now to watch live updates.');

  const ping = await requestJson(baseUrl, '/api/competition/status');
  assertOk(ping.res, ping.data, 'Server reachability check', [200]);

  const adminToken = await login(baseUrl, adminUser, adminPass);

  console.log('Creating simulated users (register/login)...');
  const users = [];
  const width = String(players).length;
  for (let i = 1; i <= players; i++) {
    const idx = String(i).padStart(width, '0');
    const username = `${prefix}_user_${idx}`;
    const email = `${username}@visual.local`;
    const token = await registerOrLogin(baseUrl, username, email, userPass);
    users.push({ username, token });
  }

  const create = await adminAction(baseUrl, adminToken, 'create', {
    name: `${prefix}_competition`,
    players_per_match: 6,
    total_rounds: 3,
    round_configs: [
      { round_number: 1, coding_time_minutes: Math.ceil(codingSeconds / 60), target_playback_seconds: 12, winners_per_match: 3, losers_per_match: 2 },
      { round_number: 2, coding_time_minutes: Math.ceil(codingSeconds / 60), target_playback_seconds: 12, winners_per_match: 3, losers_per_match: 0 },
      { round_number: 3, coding_time_minutes: Math.ceil(codingSeconds / 60), target_playback_seconds: 14, winners_per_match: 10, losers_per_match: 0 },
    ],
  });

  const tournamentId = create.tournament?.id;
  if (!tournamentId) throw new Error('Tournament create failed: missing id.');

  console.log(`Tournament created: ${tournamentId}`);
  console.log(`Watch it at: ${baseUrl}/admin/tournament`);

  for (let round = 1; round <= rounds; round++) {
    console.log(`\n=== Round ${round}: coding phase ===`);
    await adminAction(baseUrl, adminToken, 'start_coding_phase', {
      tournament_id: tournamentId,
      round_number: round,
    });

    const codingStart = Date.now();
    const codingEnd = codingStart + codingSeconds * 1000;

    // Simulate staggered submissions during coding phase.
    const waveUsers = round === 1 ? users : users.filter((_, idx) => idx % 2 === (round % 2));
    let submitted = 0;
    for (let i = 0; i < waveUsers.length; i++) {
      const now = Date.now();
      if (now >= codingEnd - 2000) break;

      const u = waveUsers[i];
      const botName = `r${round}_bot_${String(i + 1).padStart(2, '0')}`;
      const submit = await requestJson(baseUrl, '/api/bots', {
        method: 'POST',
        token: u.token,
        body: {
          bot_name: botName,
          code: buildBotCode(i + round),
        },
      });

      if (submit.res.status === 201) {
        submitted++;
      } else {
        console.log(`Submit failed for ${u.username}: status=${submit.res.status}`);
      }

      // Reflect latest active submissions into tournament participants.
      await adminAction(baseUrl, adminToken, 'refresh_participants', {
        tournament_id: tournamentId,
      });

      await sleep(Math.floor(Math.random() * submitSpreadMs) + 200);
    }

    const timeLeft = codingEnd - Date.now();
    if (timeLeft > 0) {
      console.log(`Coding phase still open, waiting ${Math.ceil(timeLeft / 1000)}s...`);
      await sleep(timeLeft);
    }

    console.log(`Round ${round}: ${submitted} submissions sent during coding window.`);

    await adminAction(baseUrl, adminToken, 'lock_submissions', { tournament_id: tournamentId });
    await adminAction(baseUrl, adminToken, 'start_matches_phase', {
      tournament_id: tournamentId,
      round_number: round,
    });
    await adminAction(baseUrl, adminToken, 'auto_generate_matches', {
      tournament_id: tournamentId,
      round_number: round,
    });

    const ran = await runAllPendingMatches(baseUrl, adminToken, tournamentId, round);
    console.log(`Round ${round}: ran ${ran} matches.`);

    if (round < rounds) {
      await adminAction(baseUrl, adminToken, 'advance_phase', { tournament_id: tournamentId });
    }
  }

  if (finalize) {
    // Move phase to completed to avoid lingering active banner.
    for (let i = 0; i < 3; i++) {
      const status = await requestJson(baseUrl, '/api/competition/status');
      if (!status.data.active || status.data.phase === 'completed') break;
      await adminAction(baseUrl, adminToken, 'advance_phase', { tournament_id: tournamentId });
      await sleep(300);
    }
  }

  console.log('\nVisual simulation complete.');
  console.log(`Tournament ID: ${tournamentId}`);
  console.log(`Prefix used: ${prefix}`);
  console.log('If you want to keep watching, leave the tournament page open.');
}

main().catch((error) => {
  console.error('Simulation failed:', error.message);
  process.exitCode = 1;
});
