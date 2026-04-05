/**
 * Balancing Logger - Comprehensive match statistics for game balance analysis
 * 
 * This module analyzes game frames and events to extract detailed statistics
 * for balancing decisions.
 */

import * as fs from 'fs';
import * as path from 'path';

// ── Types ──────────────────────────────────────────────────────────────────

export interface DamageSource {
  bot_push: number;
  wall_push: number;
  rock_push: number;
  creeper: number;
  ghast_fireball: number;
  spider_melee: number;
  spider_poison: number;
  bomb: number;
  lava: number;
  zone: number;
  pulse: number;
  skill_attack: number;
  other: number;
}

export interface BotMatchStats {
  bot_id: string;
  bot_name: string;
  placement: number;
  survived_turns: number;
  survival_time_seconds: number;
  
  // Combat stats
  kills: number;
  damage_dealt: number;
  damage_taken: number;
  damage_taken_by_source: DamageSource;
  pushes_made: number;
  pushes_received: number;
  
  // XP & Level
  final_xp: number;
  final_level: number;
  xp_gained: number;
  level_ups: number;
  
  // Items
  items_collected: number;
  health_items: number;
  damage_buffs: number;
  speed_buffs: number;
  shield_items: number;
  xp_bottles: number;
  treasures: number;
  
  // Enemy interactions
  creepers_killed: number;
  ghasts_killed: number;
  spiders_killed: number;
  creeper_damage_taken: number;
  ghast_damage_taken: number;
  spider_damage_taken: number;
  
  // Skills (if enabled)
  skills_unlocked: string[];
  skill_damage_dealt: number;
  
  // Death info
  eliminated_by: string | null;
  elimination_cause: string | null;
  elimination_turn: number | null;
}

export interface EnemyStats {
  type: 'creeper' | 'ghast' | 'spider';
  id: string;
  spawn_turn: number;
  death_turn: number | null;
  lifetime_turns: number;
  damage_dealt: number;
  killed_by: string | null;
  kills: number;
}

export interface MatchStats {
  match_id: string;
  tournament_id: string;
  round_number: number;
  total_turns: number;
  match_duration_seconds: number;
  
  // Overall damage
  total_damage_dealt: number;
  total_bot_damage: number;
  total_enemy_damage: number;
  total_environment_damage: number;
  
  // Bot stats
  bot_stats: BotMatchStats[];
  
  // Enemy stats
  enemy_stats: EnemyStats[];
  total_creepers_spawned: number;
  total_creepers_killed: number;
  total_ghasts_spawned: number;
  total_ghasts_killed: number;
  total_spiders_spawned: number;
  total_spiders_killed: number;
  
  // Event counts
  total_pushes: number;
  total_fireballs: number;
  total_bomb_explosions: number;
  total_creeper_explosions: number;
  pulse_bursts: number;
  lava_active_turns: number;
  
  // Timeline
  first_elimination_turn: number | null;
  median_elimination_turn: number | null;
  last_elimination_turn: number | null;
  
  // Live event info
  live_event_type: string;
  live_event_start_turn: number | null;
}

export interface TournamentStats {
  tournament_id: string;
  tournament_name: string;
  timestamp: string;
  total_matches: number;
  total_bots: number;
  rounds_played: number;
  
  matches: MatchStats[];
  
  // Aggregated bot performance
  bot_performance: {
    bot_id: string;
    bot_name: string;
    matches_played: number;
    avg_placement: number;
    avg_survival_turns: number;
    total_kills: number;
    total_damage_dealt: number;
    total_damage_taken: number;
    avg_final_level: number;
    win_rate: number;
    top_3_rate: number;
  }[];
  
  // Balance indicators
  balance_metrics: {
    avg_match_duration_turns: number;
    avg_enemy_lifetime_creeper: number;
    avg_enemy_lifetime_ghast: number;
    avg_enemy_lifetime_spider: number;
    damage_distribution: {
      from_bots: number;
      from_enemies: number;
      from_environment: number;
    };
    avg_kills_per_bot: number;
    avg_damage_dealt_per_bot: number;
  };
}

// ── Frame/Event Types (imported from game-engine) ──────────────────────────

interface GameEvent {
  type: string;
  [key: string]: any;
}

interface BotFrame {
  id: string;
  x: number;
  y: number;
  health: number;
  alive?: boolean;
  kills?: number;
  damage_dealt?: number;
  xp?: number;
  level?: number;
  buffs?: Record<string, number>;
  shieldHp?: number;
}

interface GameFrame {
  turn: number;
  bots: BotFrame[];
  events: GameEvent[];
  creepers?: any[];
  ghasts?: any[];
  spiders?: any[];
  bombs?: any[];
  pulse?: { active: boolean; radius: number };
  [key: string]: any;
}

interface BotResult {
  id: string;
  placement: number;
  kills: number;
  damage_dealt: number;
  survived_turns: number;
  color: [number, number, number];
}

interface LiveEventDebug {
  type: string;
  startTurn: number | null;
  endTurn: number | null;
  pulseBurstLimit?: number;
  pulseBurstsTriggered?: number;
  pulseBurstStartTurns?: number[];
  bombSpawnLimit?: number;
  bombSpawnsTriggered?: number;
  bombSpawnTurns?: number[];
  lavaActivatedTurn?: number | null;
  lavaEndedTurn?: number | null;
}

// ── Analysis Functions ─────────────────────────────────────────────────────

function createEmptyDamageSource(): DamageSource {
  return {
    bot_push: 0,
    wall_push: 0,
    rock_push: 0,
    creeper: 0,
    ghast_fireball: 0,
    spider_melee: 0,
    spider_poison: 0,
    bomb: 0,
    lava: 0,
    zone: 0,
    pulse: 0,
    skill_attack: 0,
    other: 0,
  };
}

export function analyzeMatch(
  matchId: string,
  tournamentId: string,
  roundNumber: number,
  frames: GameFrame[],
  results: BotResult[],
  totalTurns: number,
  eliminations: { turn: number; bot: string; cause: string }[],
  liveEventDebug?: LiveEventDebug,
): MatchStats {
  const TURNS_PER_SECOND = 20;
  
  // Initialize bot stats map
  const botStatsMap = new Map<string, BotMatchStats>();
  for (const result of results) {
    const botName = result.id.includes('_') ? result.id.split('_').slice(1).join('_') : result.id;
    botStatsMap.set(result.id, {
      bot_id: result.id,
      bot_name: botName,
      placement: result.placement,
      survived_turns: result.survived_turns,
      survival_time_seconds: result.survived_turns / TURNS_PER_SECOND,
      kills: result.kills,
      damage_dealt: result.damage_dealt,
      damage_taken: 0,
      damage_taken_by_source: createEmptyDamageSource(),
      pushes_made: 0,
      pushes_received: 0,
      final_xp: 0,
      final_level: 1,
      xp_gained: 0,
      level_ups: 0,
      items_collected: 0,
      health_items: 0,
      damage_buffs: 0,
      speed_buffs: 0,
      shield_items: 0,
      xp_bottles: 0,
      treasures: 0,
      creepers_killed: 0,
      ghasts_killed: 0,
      spiders_killed: 0,
      creeper_damage_taken: 0,
      ghast_damage_taken: 0,
      spider_damage_taken: 0,
      skills_unlocked: [],
      skill_damage_dealt: 0,
      eliminated_by: null,
      elimination_cause: null,
      elimination_turn: null,
    });
  }
  
  // Track enemies
  const enemyStatsMap = new Map<string, EnemyStats>();
  let totalCreepersSpawned = 0;
  let totalCreepersKilled = 0;
  let totalGhastsSpawned = 0;
  let totalGhastsKilled = 0;
  let totalSpidersSpawned = 0;
  let totalSpidersKilled = 0;
  
  // Event counters
  let totalPushes = 0;
  let totalFireballs = 0;
  let totalBombExplosions = 0;
  let totalCreeperExplosions = 0;
  let pulseBursts = 0;
  let lavaActiveTurns = 0;
  
  // Damage tracking
  let totalBotDamage = 0;
  let totalEnemyDamage = 0;
  let totalEnvironmentDamage = 0;
  
  // Process eliminations
  for (const elim of eliminations) {
    const stats = botStatsMap.get(elim.bot);
    if (stats) {
      stats.elimination_turn = elim.turn;
      stats.elimination_cause = elim.cause;
      // Extract killer from cause if it's a bot
      if (elim.cause.includes('killed by')) {
        const match = elim.cause.match(/killed by (.+)/);
        if (match) stats.eliminated_by = match[1];
      }
    }
  }
  
  // Process all frames and events
  for (const frame of frames) {
    // Track lava active turns
    if (frame.lavaEventActive) lavaActiveTurns++;
    
    // Update bot final stats from last frame
    for (const botFrame of frame.bots) {
      const stats = botStatsMap.get(botFrame.id);
      if (stats) {
        stats.final_xp = botFrame.xp ?? 0;
        stats.final_level = botFrame.level ?? 1;
      }
    }
    
    // Process events
    for (const event of frame.events || []) {
      switch (event.type) {
        case 'damage': {
          const targetStats = botStatsMap.get(event.target);
          if (targetStats) {
            targetStats.damage_taken += event.amount || 0;
            
            // Categorize damage source
            const attacker = event.attacker || '';
            if (attacker.startsWith('creeper_')) {
              targetStats.damage_taken_by_source.creeper += event.amount || 0;
              targetStats.creeper_damage_taken += event.amount || 0;
              totalEnemyDamage += event.amount || 0;
            } else if (attacker.startsWith('ghast_')) {
              targetStats.damage_taken_by_source.ghast_fireball += event.amount || 0;
              targetStats.ghast_damage_taken += event.amount || 0;
              totalEnemyDamage += event.amount || 0;
            } else if (attacker.startsWith('spider_')) {
              if (event.source === 'poison') {
                targetStats.damage_taken_by_source.spider_poison += event.amount || 0;
              } else {
                targetStats.damage_taken_by_source.spider_melee += event.amount || 0;
              }
              targetStats.spider_damage_taken += event.amount || 0;
              totalEnemyDamage += event.amount || 0;
            } else if (attacker === 'bomb' || attacker === 'bomb_event') {
              targetStats.damage_taken_by_source.bomb += event.amount || 0;
              totalEnvironmentDamage += event.amount || 0;
            } else if (attacker === 'lava' || attacker === 'lava_event' || attacker === 'pit' || attacker === 'floor_is_lava') {
              targetStats.damage_taken_by_source.lava += event.amount || 0;
              totalEnvironmentDamage += event.amount || 0;
            } else if (attacker === 'zone') {
              targetStats.damage_taken_by_source.zone += event.amount || 0;
              totalEnvironmentDamage += event.amount || 0;
            } else if (attacker === 'pulse') {
              targetStats.damage_taken_by_source.pulse += event.amount || 0;
              totalEnvironmentDamage += event.amount || 0;
            } else if (botStatsMap.has(attacker)) {
              // Bot damage
              if (event.wall_push) {
                targetStats.damage_taken_by_source.wall_push += event.amount || 0;
              } else if (event.rock_push) {
                targetStats.damage_taken_by_source.rock_push += event.amount || 0;
              } else {
                targetStats.damage_taken_by_source.bot_push += event.amount || 0;
              }
              targetStats.pushes_received++;
              totalBotDamage += event.amount || 0;
            } else {
              targetStats.damage_taken_by_source.other += event.amount || 0;
            }
          }
          
          // Track enemy damage
          const enemyStats = enemyStatsMap.get(event.attacker);
          if (enemyStats) {
            enemyStats.damage_dealt += event.amount || 0;
          }
          break;
        }
        
        case 'push': {
          totalPushes++;
          const attackerStats = botStatsMap.get(event.attacker);
          if (attackerStats) attackerStats.pushes_made++;
          break;
        }
        
        case 'zone_damage': {
          // Zone shrink damage - separate event type
          const targetStats = botStatsMap.get(event.bot);
          if (targetStats) {
            targetStats.damage_taken += event.amount || 0;
            targetStats.damage_taken_by_source.zone += event.amount || 0;
            totalEnvironmentDamage += event.amount || 0;
          }
          break;
        }
        
        case 'pulse_damage': {
          // Pulse wave damage - separate event type  
          const targetStats = botStatsMap.get(event.bot);
          if (targetStats) {
            targetStats.damage_taken += event.amount || 0;
            targetStats.damage_taken_by_source.pulse += event.amount || 0;
            totalEnvironmentDamage += event.amount || 0;
          }
          break;
        }
        
        case 'item_collect': {
          const botStats = botStatsMap.get(event.bot);
          if (botStats) {
            botStats.items_collected++;
            switch (event.itemType) {
              case 'health': botStats.health_items++; break;
              case 'damage': botStats.damage_buffs++; break;
              case 'speed': botStats.speed_buffs++; break;
              case 'shield': botStats.shield_items++; break;
              case 'exp_bottle': botStats.xp_bottles++; break;
              case 'treasure': botStats.treasures++; break;
            }
          }
          break;
        }
        
        case 'xp_gain': {
          const botStats = botStatsMap.get(event.bot);
          if (botStats) {
            botStats.xp_gained += event.amount || 0;
          }
          break;
        }
        
        case 'level_up': {
          const botStats = botStatsMap.get(event.bot);
          if (botStats) botStats.level_ups++;
          break;
        }
        
        case 'enemy_spawn': {
          const enemyId = `${event.enemyType}_${event.id}`;
          enemyStatsMap.set(enemyId, {
            type: event.enemyType,
            id: event.id,
            spawn_turn: frame.turn,
            death_turn: null,
            lifetime_turns: 0,
            damage_dealt: 0,
            killed_by: null,
            kills: 0,
          });
          if (event.enemyType === 'creeper') totalCreepersSpawned++;
          else if (event.enemyType === 'ghast') totalGhastsSpawned++;
          else if (event.enemyType === 'spider') totalSpidersSpawned++;
          break;
        }
        
        case 'enemy_killed': {
          const enemyId = `${event.enemyType}_${event.id}`;
          const enemyStats = enemyStatsMap.get(enemyId);
          if (enemyStats) {
            enemyStats.death_turn = frame.turn;
            enemyStats.lifetime_turns = frame.turn - enemyStats.spawn_turn;
            enemyStats.killed_by = event.killer || null;
          }
          
          // Track bot kills
          const killerStats = botStatsMap.get(event.killer);
          if (killerStats) {
            if (event.enemyType === 'creeper') {
              killerStats.creepers_killed++;
              totalCreepersKilled++;
            } else if (event.enemyType === 'ghast') {
              killerStats.ghasts_killed++;
              totalGhastsKilled++;
            } else if (event.enemyType === 'spider') {
              killerStats.spiders_killed++;
              totalSpidersKilled++;
            }
          }
          break;
        }
        
        case 'creeper_explode': {
          totalCreeperExplosions++;
          break;
        }
        
        case 'bomb_explode': {
          totalBombExplosions++;
          break;
        }
        
        case 'fireball_shot': {
          totalFireballs++;
          break;
        }
        
        case 'pulse_burst': {
          pulseBursts++;
          break;
        }
        
        case 'skill_unlock': {
          const botStats = botStatsMap.get(event.bot);
          if (botStats && event.skillId) {
            botStats.skills_unlocked.push(event.skillId);
          }
          break;
        }
        
        case 'skill_damage': {
          const botStats = botStatsMap.get(event.attacker);
          if (botStats) {
            botStats.skill_damage_dealt += event.amount || 0;
          }
          break;
        }
      }
    }
  }
  
  // Calculate elimination timeline
  const eliminationTurns = eliminations.map(e => e.turn).sort((a, b) => a - b);
  const firstElimTurn = eliminationTurns.length > 0 ? eliminationTurns[0] : null;
  const lastElimTurn = eliminationTurns.length > 0 ? eliminationTurns[eliminationTurns.length - 1] : null;
  const medianElimTurn = eliminationTurns.length > 0 
    ? eliminationTurns[Math.floor(eliminationTurns.length / 2)] 
    : null;
  
  const totalDamage = totalBotDamage + totalEnemyDamage + totalEnvironmentDamage;
  
  return {
    match_id: matchId,
    tournament_id: tournamentId,
    round_number: roundNumber,
    total_turns: totalTurns,
    match_duration_seconds: totalTurns / TURNS_PER_SECOND,
    total_damage_dealt: totalDamage,
    total_bot_damage: totalBotDamage,
    total_enemy_damage: totalEnemyDamage,
    total_environment_damage: totalEnvironmentDamage,
    bot_stats: Array.from(botStatsMap.values()),
    enemy_stats: Array.from(enemyStatsMap.values()),
    total_creepers_spawned: totalCreepersSpawned,
    total_creepers_killed: totalCreepersKilled,
    total_ghasts_spawned: totalGhastsSpawned,
    total_ghasts_killed: totalGhastsKilled,
    total_spiders_spawned: totalSpidersSpawned,
    total_spiders_killed: totalSpidersKilled,
    total_pushes: totalPushes,
    total_fireballs: totalFireballs,
    total_bomb_explosions: totalBombExplosions,
    total_creeper_explosions: totalCreeperExplosions,
    pulse_bursts: pulseBursts,
    lava_active_turns: lavaActiveTurns,
    first_elimination_turn: firstElimTurn,
    median_elimination_turn: medianElimTurn,
    last_elimination_turn: lastElimTurn,
    live_event_type: liveEventDebug?.type || 'none',
    live_event_start_turn: liveEventDebug?.startTurn ?? null,
  };
}

export function aggregateTournamentStats(
  tournamentId: string,
  tournamentName: string,
  matches: MatchStats[],
): TournamentStats {
  // Aggregate bot performance
  const botPerformanceMap = new Map<string, {
    bot_id: string;
    bot_name: string;
    matches_played: number;
    placements: number[];
    survival_turns: number[];
    total_kills: number;
    total_damage_dealt: number;
    total_damage_taken: number;
    final_levels: number[];
    wins: number;
    top3s: number;
  }>();
  
  for (const match of matches) {
    for (const botStats of match.bot_stats) {
      let perf = botPerformanceMap.get(botStats.bot_id);
      if (!perf) {
        perf = {
          bot_id: botStats.bot_id,
          bot_name: botStats.bot_name,
          matches_played: 0,
          placements: [],
          survival_turns: [],
          total_kills: 0,
          total_damage_dealt: 0,
          total_damage_taken: 0,
          final_levels: [],
          wins: 0,
          top3s: 0,
        };
        botPerformanceMap.set(botStats.bot_id, perf);
      }
      
      perf.matches_played++;
      perf.placements.push(botStats.placement);
      perf.survival_turns.push(botStats.survived_turns);
      perf.total_kills += botStats.kills;
      perf.total_damage_dealt += botStats.damage_dealt;
      perf.total_damage_taken += botStats.damage_taken;
      perf.final_levels.push(botStats.final_level);
      if (botStats.placement === 1) perf.wins++;
      if (botStats.placement <= 3) perf.top3s++;
    }
  }
  
  const botPerformance = Array.from(botPerformanceMap.values()).map(perf => ({
    bot_id: perf.bot_id,
    bot_name: perf.bot_name,
    matches_played: perf.matches_played,
    avg_placement: perf.placements.reduce((a, b) => a + b, 0) / perf.placements.length,
    avg_survival_turns: perf.survival_turns.reduce((a, b) => a + b, 0) / perf.survival_turns.length,
    total_kills: perf.total_kills,
    total_damage_dealt: perf.total_damage_dealt,
    total_damage_taken: perf.total_damage_taken,
    avg_final_level: perf.final_levels.reduce((a, b) => a + b, 0) / perf.final_levels.length,
    win_rate: perf.wins / perf.matches_played,
    top_3_rate: perf.top3s / perf.matches_played,
  }));
  
  // Sort by win rate, then by avg placement
  botPerformance.sort((a, b) => {
    if (b.win_rate !== a.win_rate) return b.win_rate - a.win_rate;
    return a.avg_placement - b.avg_placement;
  });
  
  // Calculate balance metrics
  const totalMatches = matches.length;
  const avgMatchDuration = matches.reduce((a, m) => a + m.total_turns, 0) / totalMatches;
  
  const creeperLifetimes = matches.flatMap(m => 
    m.enemy_stats.filter(e => e.type === 'creeper' && e.death_turn !== null).map(e => e.lifetime_turns)
  );
  const ghastLifetimes = matches.flatMap(m => 
    m.enemy_stats.filter(e => e.type === 'ghast' && e.death_turn !== null).map(e => e.lifetime_turns)
  );
  const spiderLifetimes = matches.flatMap(m => 
    m.enemy_stats.filter(e => e.type === 'spider' && e.death_turn !== null).map(e => e.lifetime_turns)
  );
  
  const totalBotDmg = matches.reduce((a, m) => a + m.total_bot_damage, 0);
  const totalEnemyDmg = matches.reduce((a, m) => a + m.total_enemy_damage, 0);
  const totalEnvDmg = matches.reduce((a, m) => a + m.total_environment_damage, 0);
  const totalDmg = totalBotDmg + totalEnemyDmg + totalEnvDmg;
  
  const totalBots = botPerformance.length;
  const totalKills = botPerformance.reduce((a, b) => a + b.total_kills, 0);
  const totalDamageDealt = botPerformance.reduce((a, b) => a + b.total_damage_dealt, 0);
  
  return {
    tournament_id: tournamentId,
    tournament_name: tournamentName,
    timestamp: new Date().toISOString(),
    total_matches: totalMatches,
    total_bots: totalBots,
    rounds_played: Math.max(...matches.map(m => m.round_number)),
    matches,
    bot_performance: botPerformance,
    balance_metrics: {
      avg_match_duration_turns: avgMatchDuration,
      avg_enemy_lifetime_creeper: creeperLifetimes.length > 0 
        ? creeperLifetimes.reduce((a, b) => a + b, 0) / creeperLifetimes.length : 0,
      avg_enemy_lifetime_ghast: ghastLifetimes.length > 0 
        ? ghastLifetimes.reduce((a, b) => a + b, 0) / ghastLifetimes.length : 0,
      avg_enemy_lifetime_spider: spiderLifetimes.length > 0 
        ? spiderLifetimes.reduce((a, b) => a + b, 0) / spiderLifetimes.length : 0,
      damage_distribution: {
        from_bots: totalDmg > 0 ? totalBotDmg / totalDmg : 0,
        from_enemies: totalDmg > 0 ? totalEnemyDmg / totalDmg : 0,
        from_environment: totalDmg > 0 ? totalEnvDmg / totalDmg : 0,
      },
      avg_kills_per_bot: totalBots > 0 ? totalKills / totalBots : 0,
      avg_damage_dealt_per_bot: totalBots > 0 ? totalDamageDealt / totalBots : 0,
    },
  };
}

// ── File Output ────────────────────────────────────────────────────────────

export function saveBalancingLog(
  stats: TournamentStats,
  outputDir: string = './balancing-logs',
): string {
  // Create output directory if needed
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `balancing_${stats.tournament_name.replace(/\s+/g, '_')}_${timestamp}.json`;
  const filepath = path.join(outputDir, filename);
  
  fs.writeFileSync(filepath, JSON.stringify(stats, null, 2));
  
  // Also save a summary file
  const summaryFilename = `summary_${stats.tournament_name.replace(/\s+/g, '_')}_${timestamp}.txt`;
  const summaryPath = path.join(outputDir, summaryFilename);
  
  const summary = generateSummary(stats);
  fs.writeFileSync(summaryPath, summary);
  
  return filepath;
}

function generateSummary(stats: TournamentStats): string {
  const lines: string[] = [
    '═══════════════════════════════════════════════════════════════',
    `  BALANCING REPORT: ${stats.tournament_name}`,
    '═══════════════════════════════════════════════════════════════',
    `  Generated: ${stats.timestamp}`,
    `  Total Matches: ${stats.total_matches}`,
    `  Total Bots: ${stats.total_bots}`,
    `  Rounds Played: ${stats.rounds_played}`,
    '',
    '───────────────────────────────────────────────────────────────',
    '  BALANCE METRICS',
    '───────────────────────────────────────────────────────────────',
    `  Avg Match Duration: ${stats.balance_metrics.avg_match_duration_turns.toFixed(1)} turns (${(stats.balance_metrics.avg_match_duration_turns / 20).toFixed(1)}s)`,
    '',
    '  Enemy Lifetimes (avg turns):',
    `    Creeper: ${stats.balance_metrics.avg_enemy_lifetime_creeper.toFixed(1)}`,
    `    Ghast:   ${stats.balance_metrics.avg_enemy_lifetime_ghast.toFixed(1)}`,
    `    Spider:  ${stats.balance_metrics.avg_enemy_lifetime_spider.toFixed(1)}`,
    '',
    '  Damage Distribution:',
    `    From Bots:        ${(stats.balance_metrics.damage_distribution.from_bots * 100).toFixed(1)}%`,
    `    From Enemies:     ${(stats.balance_metrics.damage_distribution.from_enemies * 100).toFixed(1)}%`,
    `    From Environment: ${(stats.balance_metrics.damage_distribution.from_environment * 100).toFixed(1)}%`,
    '',
    `  Avg Kills per Bot: ${stats.balance_metrics.avg_kills_per_bot.toFixed(2)}`,
    `  Avg Damage Dealt per Bot: ${stats.balance_metrics.avg_damage_dealt_per_bot.toFixed(1)}`,
    '',
    '───────────────────────────────────────────────────────────────',
    '  BOT PERFORMANCE RANKINGS',
    '───────────────────────────────────────────────────────────────',
  ];
  
  for (let i = 0; i < stats.bot_performance.length; i++) {
    const bot = stats.bot_performance[i];
    lines.push(
      `  ${(i + 1).toString().padStart(2)}. ${bot.bot_name.padEnd(30)} | ` +
      `Win: ${(bot.win_rate * 100).toFixed(0).padStart(3)}% | ` +
      `Top3: ${(bot.top_3_rate * 100).toFixed(0).padStart(3)}% | ` +
      `AvgPlace: ${bot.avg_placement.toFixed(1).padStart(4)} | ` +
      `Kills: ${bot.total_kills.toString().padStart(4)} | ` +
      `Dmg: ${bot.total_damage_dealt.toString().padStart(6)}`
    );
  }
  
  lines.push('');
  lines.push('═══════════════════════════════════════════════════════════════');
  
  return lines.join('\n');
}
