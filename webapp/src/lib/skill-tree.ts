/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *  Skill Tree — 4 branches x 3 tiers = 12 abilities
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

// ── Types ────────────────────────────────────────────────────────

export type SkillBranch = 'inferno' | 'storm' | 'fortify' | 'shadow';
export type SkillTier = 1 | 2 | 3;

export interface SkillDefinition {
  id: string;
  name: string;
  branch: SkillBranch;
  tier: SkillTier;
  cost: number;
  cooldown: number;
  parentId: string | null;
  actions: string[];
  description: string;
  stats: Record<string, number>;
  vfx: { color: number; particleCount: number };
}

export type SkillPrerequisitesMap = Record<string, string[]>;
export type UnlockDenyReason =
  | 'unknown_skill'
  | 'already_unlocked'
  | 'tier_locked'
  | 'level_too_low'
  | 'missing_prerequisite'
  | 'not_enough_points';

// ── Branch Colors ────────────────────────────────────────────────

export const BRANCH_COLORS: Record<SkillBranch, number> = {
  inferno: 0xFF6B35,
  storm: 0x4FC3F7,
  fortify: 0x9E9E9E,
  shadow: 0xAB47BC,
};

// ── Helpers ──────────────────────────────────────────────────────

const DIRS = ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const;

function directionalActions(prefix: string): string[] {
  return DIRS.map((d) => `${prefix}_${d}`);
}

// ── Skill Tree Data ─────────────────────────────────────────────

export const SKILL_TREE: SkillDefinition[] = [
  // ─── Branch A: INFERNO (Offense / Area Damage) ─────────────
  {
    id: 'ember_toss',
    name: 'Ember Toss',
    branch: 'inferno',
    tier: 1,
    cost: 1,
    cooldown: 5,
    parentId: null,
    actions: directionalActions('EMBER'),
    description:
      'Lob ember 3 cells in a direction. 12 dmg to first bot/creeper hit.',
    stats: { range: 3, damage: 12 },
    vfx: { color: BRANCH_COLORS.inferno, particleCount: 8 },
  },
  {
    id: 'fireball',
    name: 'Fireball',
    branch: 'inferno',
    tier: 2,
    cost: 1,
    cooldown: 8,
    parentId: 'ember_toss',
    actions: directionalActions('FIREBALL'),
    description:
      'Launch fireball 7 cells. 18 direct + 8 splash (1-cell radius). Breaks rocks.',
    stats: { range: 7, damage: 18, splash: 8, splashRadius: 1 },
    vfx: { color: BRANCH_COLORS.inferno, particleCount: 16 },
  },
  {
    id: 'inferno_wave',
    name: 'Inferno Wave',
    branch: 'inferno',
    tier: 3,
    cost: 2,
    cooldown: 14,
    parentId: 'fireball',
    actions: directionalActions('INFERNO'),
    description:
      '3-wide, 4-deep fire cone. 22 dmg + stun. Leaves burning ground (5 dmg/turn, 3 turns).',
    stats: { width: 3, depth: 4, damage: 22, burnDmg: 5, burnTurns: 3 },
    vfx: { color: BRANCH_COLORS.inferno, particleCount: 32 },
  },

  // ─── Branch B: STORM (Control / Disruption) ────────────────
  {
    id: 'shock_bolt',
    name: 'Shock Bolt',
    branch: 'storm',
    tier: 1,
    cost: 1,
    cooldown: 6,
    parentId: null,
    actions: directionalActions('SHOCK'),
    description:
      'Bolt 4 cells. 8 dmg + stun (1 turn) to first hit.',
    stats: { range: 4, damage: 8 },
    vfx: { color: BRANCH_COLORS.storm, particleCount: 10 },
  },
  {
    id: 'lightning_strike',
    name: 'Lightning Strike',
    branch: 'storm',
    tier: 2,
    cost: 1,
    cooldown: 10,
    parentId: 'shock_bolt',
    actions: ['LIGHTNING'],
    description:
      'Auto-targets nearest enemy within 6 Manhattan. 15 dmg + stun.',
    stats: { range: 6, damage: 15 },
    vfx: { color: BRANCH_COLORS.storm, particleCount: 20 },
  },
  {
    id: 'tempest',
    name: 'Tempest',
    branch: 'storm',
    tier: 3,
    cost: 2,
    cooldown: 16,
    parentId: 'lightning_strike',
    actions: ['TEMPEST'],
    description:
      'Storm zone (3-cell radius) for 4 turns. 6 dmg on entry and 6 dmg near collapse if still inside. Disables speed buff while inside.',
    stats: { radius: 3, duration: 4, dps: 6 },
    vfx: { color: BRANCH_COLORS.storm, particleCount: 36 },
  },

  // ─── Branch C: FORTIFY (Defense / Survivability) ───────────
  {
    id: 'stone_skin',
    name: 'Stone Skin',
    branch: 'fortify',
    tier: 1,
    cost: 1,
    cooldown: 8,
    parentId: null,
    actions: ['STONE_SKIN'],
    description:
      '40% damage reduction for 6 turns. Uses the turn (no move).',
    stats: { dr: 0.4, duration: 6 },
    vfx: { color: BRANCH_COLORS.fortify, particleCount: 12 },
  },
  {
    id: 'barrier_wall',
    name: 'Barrier Wall',
    branch: 'fortify',
    tier: 2,
    cost: 1,
    cooldown: 12,
    parentId: 'stone_skin',
    actions: directionalActions('BARRIER'),
    description:
      'Summon 3-cell-wide temp wall 2 cells ahead. Blocks movement/projectiles 5 turns.',
    stats: { width: 3, distance: 2, duration: 5 },
    vfx: { color: BRANCH_COLORS.fortify, particleCount: 18 },
  },
  {
    id: 'iron_golem',
    name: 'Iron Golem',
    branch: 'fortify',
    tier: 3,
    cost: 2,
    cooldown: 18,
    parentId: 'barrier_wall',
    actions: ['IRON_GOLEM'],
    description:
      'Transform 7 turns: +50 shield, x2 push dmg, stun immune. Speed halved.',
    stats: { shield: 50, pushMult: 2, duration: 7 },
    vfx: { color: BRANCH_COLORS.fortify, particleCount: 24 },
  },

  // ─── Branch D: SHADOW (Mobility / Utility) ────────────────
  {
    id: 'dash',
    name: 'Dash',
    branch: 'shadow',
    tier: 1,
    cost: 1,
    cooldown: 4,
    parentId: null,
    actions: directionalActions('DASH'),
    description:
      'Move 3 cells instantly, pass through bots (not walls). Collects items.',
    stats: { range: 3 },
    vfx: { color: BRANCH_COLORS.shadow, particleCount: 10 },
  },
  {
    id: 'phase_shift',
    name: 'Phase Shift',
    branch: 'shadow',
    tier: 2,
    cost: 1,
    cooldown: 12,
    parentId: 'dash',
    actions: ['PHASE_SHIFT'],
    description:
      'Invulnerable 4 turns. Can\'t attack. Can still move/collect.',
    stats: { duration: 4 },
    vfx: { color: BRANCH_COLORS.shadow, particleCount: 20 },
  },
  {
    id: 'shadow_strike',
    name: 'Shadow Strike',
    branch: 'shadow',
    tier: 3,
    cost: 2,
    cooldown: 14,
    parentId: 'phase_shift',
    actions: ['SHADOW_STRIKE'],
    description:
      'Channel a menacing aura for 2s, then teleport to a random enemy and strike for 20 dmg + push.',
    stats: { range: 99, damage: 20 },
    vfx: { color: BRANCH_COLORS.shadow, particleCount: 28 },
  },
];

// ── Derived Lookups ─────────────────────────────────────────────

/** Fast lookup by skill id. */
export const SKILL_MAP: Record<string, SkillDefinition> = Object.fromEntries(
  SKILL_TREE.map((s) => [s.id, s]),
);

/**
 * Branching prerequisites (ANY-of) used for Dragonflight-style talent choices.
 * Tier 1 skills are roots (no prerequisites).
 */
export const SKILL_PREREQUISITES_ANY: SkillPrerequisitesMap = {
  ...Object.fromEntries(
    SKILL_TREE.map((skill) => [
      skill.id,
      skill.tier === 1
        ? []
        : SKILL_TREE.filter((s) => s.tier === (skill.tier - 1)).map((s) => s.id),
    ]),
  ),
};

/** Set of every valid skill-action string (e.g. "EMBER_UP", "LIGHTNING"). */
export const ALL_SKILL_ACTIONS: Set<string> = new Set(
  SKILL_TREE.flatMap((s) => s.actions),
);

// ── Utility Functions ───────────────────────────────────────────

/**
 * Given an action string (e.g. "FIREBALL_LEFT"), return the
 * SkillDefinition that owns it, or undefined if it is not a skill action.
 */
export function getSkillForAction(action: string): SkillDefinition | undefined {
  for (const skill of SKILL_TREE) {
    if (skill.actions.includes(action)) return skill;
  }
  return undefined;
}

/**
 * Returns true when a player may unlock `skillId` given their currently
 * unlocked skills and available skill points.
 *
 * Rules:
 *  1. Skill must exist.
 *  2. Skill must not already be unlocked.
 *  3. Only one skill per tier may be unlocked.
 *  4. Skill must satisfy branching prerequisites (ANY-of list, if present).
 *  5. Player level must meet the tier requirement (if provided).
 *  6. Player must have enough skill points to cover the cost.
 */
export function getUnlockDenyReason(
  skillId: string,
  unlockedSkills: Set<string>,
  skillPoints: number,
  playerLevel?: number,
): UnlockDenyReason | null {
  const skill = SKILL_MAP[skillId];
  if (!skill) return 'unknown_skill';
  if (unlockedSkills.has(skillId)) return 'already_unlocked';

  const hasTierSkill = Array.from(unlockedSkills).some((id) => {
    const unlockedSkill = SKILL_MAP[id];
    return unlockedSkill?.tier === skill.tier;
  });
  if (hasTierSkill) return 'tier_locked';

  if (typeof playerLevel === 'number' && playerLevel < skill.tier) return 'level_too_low';

  const prerequisites = SKILL_PREREQUISITES_ANY[skillId] ?? [];
  if (prerequisites.length > 0) {
    const hasAnyPrerequisite = prerequisites.some((id) => unlockedSkills.has(id));
    if (!hasAnyPrerequisite) return 'missing_prerequisite';
  }

  if (skillPoints < skill.cost) return 'not_enough_points';
  return null;
}

export function canUnlock(
  skillId: string,
  unlockedSkills: Set<string>,
  skillPoints: number,
  playerLevel?: number,
): boolean {
  return getUnlockDenyReason(skillId, unlockedSkills, skillPoints, playerLevel) === null;
}

// ── Skill Point Economy ─────────────────────────────────────────

export const SKILL_POINTS_PER_LEVEL = 1;

/** Returns total skill points a bot should have at the given level. */
export function getMaxSkillPoints(level: number): number {
  return Math.max(0, level - 1);
}

/**
 * Parse a skill action string like "FIREBALL_LEFT" into its skill + direction.
 * Returns null if the action is not a skill action.
 */
export function parseSkillAction(
  action: string,
): { skill: SkillDefinition; direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | null } | null {
  const skill = getSkillForAction(action);
  if (!skill) return null;

  // Check if this is a directional action
  for (const dir of ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const) {
    if (action.endsWith(`_${dir}`)) {
      return { skill, direction: dir };
    }
  }
  // Non-directional (e.g. "LIGHTNING", "TEMPEST", "STONE_SKIN")
  return { skill, direction: null };
}

// ── Client-Safe View ────────────────────────────────────────────

/**
 * Stripped-down skill data safe to expose inside bot sandbox code.
 * Omits vfx and stats internals that bots don't need.
 */
export const SKILL_TREE_CLIENT = SKILL_TREE.map((s) => ({
  id: s.id,
  name: s.name,
  branch: s.branch,
  tier: s.tier,
  cost: s.cost,
  cooldown: s.cooldown,
  parentId: s.parentId,
  actions: s.actions,
  description: s.description,
  prerequisitesAny: SKILL_PREREQUISITES_ANY[s.id] ?? [],
}));
