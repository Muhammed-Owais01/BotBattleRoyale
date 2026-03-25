'use client';

import { useState, useEffect, useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { Lock } from 'lucide-react';

type SkillBranch = 'inferno' | 'storm' | 'fortify' | 'shadow';
type SkillTier = 1 | 2 | 3;

interface SkillDef {
  id: string;
  name: string;
  branch: SkillBranch;
  tier: SkillTier;
  cost: number;
  cooldown: number;
  parentId: string | null;
  actions: string[];
  description: string;
}

const SKILLS: SkillDef[] = [
  { id: 'ember_toss', name: 'Ember Toss', branch: 'inferno', tier: 1, cost: 1, cooldown: 5, parentId: null, actions: ['EMBER_UP', 'EMBER_DOWN', 'EMBER_LEFT', 'EMBER_RIGHT'], description: 'Lob ember 3 cells in a direction. 12 dmg to first bot/creeper hit.' },
  { id: 'fireball', name: 'Fireball', branch: 'inferno', tier: 2, cost: 1, cooldown: 8, parentId: 'ember_toss', actions: ['FIREBALL_UP', 'FIREBALL_DOWN', 'FIREBALL_LEFT', 'FIREBALL_RIGHT'], description: 'Launch fireball 5 cells. 18 direct + 8 splash (1-cell radius). Breaks rocks.' },
  { id: 'inferno_wave', name: 'Inferno Wave', branch: 'inferno', tier: 3, cost: 2, cooldown: 14, parentId: 'fireball', actions: ['INFERNO_UP', 'INFERNO_DOWN', 'INFERNO_LEFT', 'INFERNO_RIGHT'], description: '3-wide, 4-deep fire cone. 22 dmg + stun. Leaves burning ground (5 dmg/turn, 3 turns).' },

  { id: 'shock_bolt', name: 'Shock Bolt', branch: 'storm', tier: 1, cost: 1, cooldown: 6, parentId: null, actions: ['SHOCK_UP', 'SHOCK_DOWN', 'SHOCK_LEFT', 'SHOCK_RIGHT'], description: 'Bolt 4 cells. 8 dmg + stun (1 turn) to first hit.' },
  { id: 'lightning_strike', name: 'Lightning Strike', branch: 'storm', tier: 2, cost: 1, cooldown: 10, parentId: 'shock_bolt', actions: ['LIGHTNING'], description: 'Auto-targets nearest enemy within 6 Manhattan. 15 dmg + stun.' },
  { id: 'tempest', name: 'Tempest', branch: 'storm', tier: 3, cost: 2, cooldown: 16, parentId: 'lightning_strike', actions: ['TEMPEST'], description: 'Storm zone (3-cell radius) for 4 turns. 6 dmg/turn. Disables speed buff.' },

  { id: 'stone_skin', name: 'Stone Skin', branch: 'fortify', tier: 1, cost: 1, cooldown: 8, parentId: null, actions: ['STONE_SKIN'], description: '40% damage reduction for 4 turns. Uses the turn (no move).' },
  { id: 'barrier_wall', name: 'Barrier Wall', branch: 'fortify', tier: 2, cost: 1, cooldown: 12, parentId: 'stone_skin', actions: ['BARRIER_UP', 'BARRIER_DOWN', 'BARRIER_LEFT', 'BARRIER_RIGHT'], description: 'Summon 3-cell-wide temp wall 2 cells ahead. Blocks movement/projectiles 5 turns.' },
  { id: 'iron_golem', name: 'Iron Golem', branch: 'fortify', tier: 3, cost: 2, cooldown: 18, parentId: 'barrier_wall', actions: ['IRON_GOLEM'], description: 'Transform 5 turns: +50 shield, x2 push dmg, stun immune. Speed halved.' },

  { id: 'dash', name: 'Dash', branch: 'shadow', tier: 1, cost: 1, cooldown: 4, parentId: null, actions: ['DASH_UP', 'DASH_DOWN', 'DASH_LEFT', 'DASH_RIGHT'], description: 'Move 3 cells instantly, pass through bots (not walls). Collects items.' },
  { id: 'phase_shift', name: 'Phase Shift', branch: 'shadow', tier: 2, cost: 1, cooldown: 12, parentId: 'dash', actions: ['PHASE_SHIFT'], description: "Invulnerable 2 turns. Can't attack. Can still move/collect." },
  { id: 'shadow_strike', name: 'Shadow Strike', branch: 'shadow', tier: 3, cost: 2, cooldown: 14, parentId: 'phase_shift', actions: ['SHADOW_STRIKE'], description: 'Teleport to nearest enemy (5 Manhattan). 20 dmg + push away.' },
];

const BRANCHES: { key: SkillBranch; label: string; icon: string }[] = [
  { key: 'inferno', label: 'INFERNO', icon: 'F' },
  { key: 'storm', label: 'STORM', icon: 'S' },
  { key: 'fortify', label: 'FORTIFY', icon: 'D' },
  { key: 'shadow', label: 'SHADOW', icon: 'N' },
];

const SKILL_ICON_PATHS: Record<string, string> = {
  ember_toss: '/skill-icons/ember_toss.webp',
  fireball: '/skill-icons/fireball.webp',
  inferno_wave: '/skill-icons/inferno_wave.webp',
  shock_bolt: '/skill-icons/shock_bolt.webp',
  lightning_strike: '/skill-icons/lightning_strike.webp',
  tempest: '/skill-icons/tempest.webp',
  stone_skin: '/skill-icons/stone_skin.webp',
  barrier_wall: '/skill-icons/barrier_wall.webp',
  iron_golem: '/skill-icons/iron_golem.webp',
  dash: '/skill-icons/dash.webp',
  phase_shift: '/skill-icons/phase_shift.webp',
  shadow_strike: '/skill-icons/shadow_strike.webp',
};

function skillIconStyle(locked: boolean): CSSProperties {
  return {
    width: '100%',
    height: '100%',
    borderRadius: '9999px',
    imageRendering: 'pixelated',
    filter: locked ? 'grayscale(70%) brightness(0.62) contrast(1.05)' : 'none',
    opacity: locked ? 0.92 : 1,
  };
}

interface BotFrame {
  id: string;
  alive: boolean;
  level?: number;
  skillPoints?: number;
  unlockedSkills?: string[];
  skillCooldowns?: Record<string, number>;
}

interface GameFrame {
  turn: number;
  bots: BotFrame[];
  events?: any[];
}

interface SkillTreeTrayProps {
  gameResult: { frames: GameFrame[] } | null;
  currentFrameIndex: number;
  userBotId?: string;
}

type SkillState = 'locked' | 'unlockable' | 'unlocked' | 'on_cooldown' | 'ready';

const NODE_SIZE = 56;
const COL_WIDTH = 152;
const COL_GAP = 20;
const ROW_STEP = 136;
const TREE_PAD_X = 24;
const HEADER_SPACE = 54;

const SKILL_PREREQUISITES_ANY: Record<string, string[]> = {
  ...Object.fromEntries(
    SKILLS.map((skill) => [
      skill.id,
      skill.tier === 1
        ? []
        : SKILLS.filter((s) => s.tier === (skill.tier - 1)).map((s) => s.id),
    ]),
  ),
};

export default function SkillTreeTray({ gameResult, currentFrameIndex, userBotId }: SkillTreeTrayProps) {
  const [expanded, setExpanded] = useState(false);
  const [hoveredSkill, setHoveredSkill] = useState<string | null>(null);
  const [flashingSkills, setFlashingSkills] = useState<Set<string>>(new Set());
  const [recentlyUnlockedSkills, setRecentlyUnlockedSkills] = useState<Set<string>>(new Set());
  const prevUnlockedRef = useRef<Set<string>>(new Set());

  const currentFrame = gameResult
    ? gameResult.frames[Math.min(currentFrameIndex, gameResult.frames.length - 1)]
    : null;

  const userBot = currentFrame?.bots.find((b) => b.id === userBotId);
  const isLiveMatch = gameResult !== null && gameResult.frames.length > 0;

  const unlockedSkillList = userBot?.unlockedSkills ?? [];
  const unlockedKey = unlockedSkillList.join('|');
  const unlockedSkills = useMemo(() => new Set<string>(unlockedSkillList), [unlockedKey]);
  const skillCooldowns: Record<string, number> = userBot?.skillCooldowns ?? {};
  const skillPoints = userBot?.skillPoints ?? 0;
  const playerLevel = userBot?.level ?? 1;

  useEffect(() => {
    if (!currentFrame?.events) return;
    const newFlash = new Set<string>();
    for (const evt of currentFrame.events) {
      if (
        evt.bot === userBotId &&
        (
          evt.type === 'skill_projectile' || evt.type === 'skill_bolt' || evt.type === 'skill_explosion' ||
          evt.type === 'skill_lightning' || evt.type === 'skill_zone' || evt.type === 'skill_buff' ||
          evt.type === 'skill_barrier' || evt.type === 'skill_transform' || evt.type === 'skill_dash' ||
          evt.type === 'skill_teleport' || evt.type === 'skill_cone'
        )
      ) {
        if (evt.skillId) newFlash.add(evt.skillId);
      }
    }
    if (newFlash.size > 0) {
      setFlashingSkills(newFlash);
      const timer = setTimeout(() => setFlashingSkills(new Set()), 400);
      return () => clearTimeout(timer);
    }
  }, [currentFrameIndex, currentFrame?.events, userBotId]);

  useEffect(() => {
    const prev = prevUnlockedRef.current;
    const added = Array.from(unlockedSkills).filter((id) => !prev.has(id));
    prevUnlockedRef.current = new Set(unlockedSkills);
    if (added.length === 0) return;

    const next = new Set<string>(added);
    setRecentlyUnlockedSkills(next);
    const timer = setTimeout(() => setRecentlyUnlockedSkills(new Set()), 700);
    return () => clearTimeout(timer);
  }, [unlockedSkills]);

  const getSkillState = useCallback((skill: SkillDef): SkillState => {
    if (!isLiveMatch || !userBot) return 'locked';

    if (!unlockedSkills.has(skill.id)) {
      const prerequisites = SKILL_PREREQUISITES_ANY[skill.id] ?? [];
      const parentOk = prerequisites.length === 0 || prerequisites.some((id) => unlockedSkills.has(id));
      const levelOk = playerLevel >= skill.tier;
      const pointsOk = skillPoints >= skill.cost;
      return parentOk && pointsOk && levelOk ? 'unlockable' : 'locked';
    }

    const cd = skillCooldowns[skill.id] ?? 0;
    if (cd > 0) return 'on_cooldown';
    return 'ready';
  }, [isLiveMatch, userBot, unlockedSkills, skillCooldowns, skillPoints, playerLevel]);

  const skillMap = useMemo(() => Object.fromEntries(SKILLS.map((s) => [s.id, s])), []);

  const gridWidth = TREE_PAD_X * 2 + BRANCHES.length * COL_WIDTH + (BRANCHES.length - 1) * COL_GAP;
  const gridHeight = HEADER_SPACE + ROW_STEP * 3 + 80;

  const getNodePosition = (skill: SkillDef) => {
    const col = BRANCHES.findIndex((b) => b.key === skill.branch);
    const x = TREE_PAD_X + col * (COL_WIDTH + COL_GAP) + Math.floor((COL_WIDTH - NODE_SIZE) / 2);
    const y = HEADER_SPACE + (skill.tier - 1) * ROW_STEP;
    return { x, y };
  };

  const getBranchHeaderX = (branch: SkillBranch) => {
    const col = BRANCHES.findIndex((b) => b.key === branch);
    return TREE_PAD_X + col * (COL_WIDTH + COL_GAP);
  };

  const getNodeBoxClass = (state: SkillState, isFlashing: boolean, isNewlyUnlocked: boolean) => {
    const base = 'relative h-14 w-14 overflow-hidden rounded-full border-2 transition-all duration-150';

    if (state === 'locked') {
      return `${base} bg-sw-nodeLocked border-sw-dim shadow-none cursor-not-allowed`;
    }

    const hover = 'hover:border-white/80 hover:shadow-sw-node-hover hover:-translate-y-0.5 hover:scale-105';

    if (state === 'ready') {
      return `${base} bg-gradient-to-br from-sw-nodeTop to-sw-nodeBottom border-sw-gold/80 shadow-sw-node-gold cursor-pointer animate-sw-active-node ${hover} ${isNewlyUnlocked ? 'animate-sw-unlock-flash' : ''} ${isFlashing ? 'ring-2 ring-white/70' : ''}`;
    }

    if (state === 'on_cooldown' || state === 'unlocked') {
      return `${base} bg-gradient-to-br from-sw-nodeTop to-sw-nodeBottom border-sw-cyan/80 shadow-sw-node cursor-pointer ${hover} ${isNewlyUnlocked ? 'animate-sw-unlock-flash' : ''} ${isFlashing ? 'ring-2 ring-white/70' : ''}`;
    }

    return `${base} bg-gradient-to-br from-sw-nodeTop to-sw-nodeBottom border-sw-cyan/80 shadow-sw-node cursor-pointer ${hover}`;
  };

  const isOwnedState = (state: SkillState) => state === 'unlocked' || state === 'on_cooldown' || state === 'ready';

  const hoveredPrerequisites = useMemo(() => {
    if (!hoveredSkill) return new Set<string>();
    return new Set(SKILL_PREREQUISITES_ANY[hoveredSkill] ?? []);
  }, [hoveredSkill]);

  const getLineVisual = (parentId: string, childId: string, parentState: SkillState, childState: SkillState) => {
    const childNewlyUnlocked = recentlyUnlockedSkills.has(childId);
    const isHoveredPath = hoveredSkill === childId && hoveredPrerequisites.has(parentId);

    if (isHoveredPath) {
      return { stroke: '#ffffffcc', strokeWidth: 2.5, markerEnd: 'url(#arrowCyan)', dash: undefined, animate: false };
    }

    if (isOwnedState(parentState) && isOwnedState(childState)) {
      return { stroke: '#FFD70066', strokeWidth: 2, markerEnd: 'url(#arrowGold)', dash: undefined, animate: false };
    }

    if (isOwnedState(parentState) && childState === 'unlockable') {
      return { stroke: '#00e5ff66', strokeWidth: 2, markerEnd: 'url(#arrowCyan)', dash: undefined, animate: childNewlyUnlocked };
    }

    if (isOwnedState(parentState) && childState === 'locked') {
      return { stroke: '#2a3a4a', strokeWidth: 1, markerEnd: 'url(#arrowDim)', dash: '4 4', animate: false };
    }

    return { stroke: '#2a3a4a', strokeWidth: 1, markerEnd: 'url(#arrowDim)', dash: '4 4', animate: false };
  };

  const totalCount = SKILLS.length;
  const unlockedCount = unlockedSkills.size;
  const hasAnyTier1 = SKILLS.some((s) => s.tier === 1 && unlockedSkills.has(s.id));
  const hasAnyTier2 = SKILLS.some((s) => s.tier === 2 && unlockedSkills.has(s.id));

  return (
    <div className="absolute right-0 top-0 z-20 flex h-full" style={{ pointerEvents: 'none' }}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="self-center flex h-32 w-9 items-center justify-center border border-r-0 border-sw-cyan/40 bg-sw-bgDeep/90 transition-colors hover:bg-sw-bgPanel"
        style={{ pointerEvents: 'auto', writingMode: 'vertical-rl', textOrientation: 'mixed' }}
        title={expanded ? 'Close skill tree' : 'Open skill tree'}
      >
        <span className="font-pixel text-[10px] tracking-[3px] text-sw-gold">
          {expanded ? '>' : '<'} SKILLS
        </span>
      </button>

      <div
        className={`sw-card overflow-hidden border-l transition-all duration-300 ease-in-out ${expanded ? 'w-[760px] opacity-100' : 'w-0 opacity-0'} border-sw-cyan/40 bg-sw-bgPanel`}
        style={{ pointerEvents: expanded ? 'auto' : 'none' }}
      >
        <div className="h-full w-[760px] overflow-y-auto overflow-x-hidden">
          <div className="flex items-center justify-between border-b-2 border-sw-cyan/30 bg-sw-bgDeep px-4 py-3">
            <span className="font-pixel text-[0.7rem] text-sw-cyan drop-shadow-[0_0_4px_rgba(0,229,255,0.3)]">
              SKILL TREE
            </span>
            <span className="font-pixel text-[0.6rem] text-sw-gold">
              Points: {skillPoints} | Unlocked: {unlockedCount}/{totalCount}
            </span>
          </div>

          <div className="grid grid-cols-3 border-b border-sw-cyan/20 bg-sw-bgDeep/90 px-4 py-2">
            <div className="text-center">
              <div className="font-pixel text-[0.48rem] text-sw-cyan">Tier 1</div>
              <div className="font-mono text-[0.75rem] text-sw-gold">Lv1 Open</div>
            </div>
            <div className="text-center">
              <div className="font-pixel text-[0.48rem] text-sw-cyan">Tier 2</div>
              <div className={`font-mono text-[0.75rem] ${hasAnyTier1 && playerLevel >= 2 ? 'text-sw-gold' : 'text-sw-dim'}`}>
                {hasAnyTier1 && playerLevel >= 2 ? 'Lv2 Open' : 'Need Lv2 + T1'}
              </div>
            </div>
            <div className="text-center">
              <div className="font-pixel text-[0.48rem] text-sw-cyan">Tier 3</div>
              <div className={`font-mono text-[0.75rem] ${hasAnyTier2 && playerLevel >= 3 ? 'text-sw-gold' : 'text-sw-dim'}`}>
                {hasAnyTier2 && playerLevel >= 3 ? 'Lv3 Open' : 'Need Lv3 + T2'}
              </div>
            </div>
          </div>

          {!isLiveMatch || !userBot ? (
            <div className="border-b border-sw-cyan/20 bg-sw-bgDeep px-4 py-2 text-center font-mono text-sm text-sw-textMuted">
              Reference mode: unlock state appears during a live match feed.
            </div>
          ) : null}

          <div className="relative mx-auto my-3" style={{ width: gridWidth, height: gridHeight }}>
            <svg
              className="pointer-events-none absolute inset-0 z-0"
              width={gridWidth}
              height={gridHeight}
              viewBox={`0 0 ${gridWidth} ${gridHeight}`}
              aria-hidden="true"
              style={{ background: 'transparent' }}
            >
              <defs>
                <marker id="arrowCyan" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                  <path d="M0,0 L0,6 L6,3 z" fill="#00e5ff66" />
                </marker>
                <marker id="arrowDim" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                  <path d="M0,0 L0,6 L6,3 z" fill="#2a3a4a" />
                </marker>
                <marker id="arrowGold" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                  <path d="M0,0 L0,6 L6,3 z" fill="#FFD70066" />
                </marker>
              </defs>

              {SKILLS.flatMap((skill) => {
                const parentIds = SKILL_PREREQUISITES_ANY[skill.id] ?? [];
                return parentIds.map((parentId) => {
                  const parent = skillMap[parentId];
                  if (!parent) return null;

                  const parentPos = getNodePosition(parent);
                  const childPos = getNodePosition(skill);
                  const parentState = getSkillState(parent);
                  const childState = getSkillState(skill);
                  const visual = getLineVisual(parent.id, skill.id, parentState, childState);

                  return (
                    <line
                      key={`${parent.id}-${skill.id}`}
                      x1={parentPos.x + NODE_SIZE / 2}
                      y1={parentPos.y + NODE_SIZE}
                      x2={childPos.x + NODE_SIZE / 2}
                      y2={childPos.y}
                      stroke={visual.stroke}
                      strokeWidth={visual.strokeWidth}
                      strokeDasharray={visual.dash}
                      markerEnd={visual.markerEnd}
                      className={visual.animate ? 'animate-sw-line-unlock' : ''}
                    />
                  );
                });
              })}
            </svg>

            {BRANCHES.map((branch) => (
              <div
                key={branch.key}
                className="absolute z-10 border-b-2 border-sw-purple/35 pb-1 text-center"
                style={{ left: getBranchHeaderX(branch.key), top: 0, width: COL_WIDTH }}
              >
                <div className="font-pixel text-[0.55rem] text-sw-purple drop-shadow-[0_0_4px_rgba(204,68,255,0.25)]">
                  {branch.icon} {branch.label}
                </div>
              </div>
            ))}

            {SKILLS.map((skill) => {
              const state = getSkillState(skill);
              const pos = getNodePosition(skill);
              const isLocked = state === 'locked';
              const isOwned = isOwnedState(state);
              const isFlashing = flashingSkills.has(skill.id);
              const isNewlyUnlocked = recentlyUnlockedSkills.has(skill.id);
              const prerequisites = SKILL_PREREQUISITES_ANY[skill.id] ?? [];
              const unlockedPrereqNames = prerequisites
                .filter((id) => unlockedSkills.has(id))
                .map((id) => skillMap[id]?.name ?? id);
              const hasRequiredPath = prerequisites.length === 0 || unlockedPrereqNames.length > 0;
              const hasRequiredLevel = playerLevel >= skill.tier;
              const gateLabel = !hasRequiredLevel ? `Need Lv${skill.tier}` : (skill.tier === 1 ? '' : `Need T${skill.tier - 1}`);
              const levelText = `Lv ${skill.tier}`;
              const isPathPrerequisite = hoveredPrerequisites.has(skill.id);

              return (
                <div
                  key={skill.id}
                  className="absolute z-20"
                  style={{ left: pos.x - 22, top: pos.y, width: 100 }}
                  onMouseEnter={() => setHoveredSkill(skill.id)}
                  onMouseLeave={() => setHoveredSkill((prev) => (prev === skill.id ? null : prev))}
                >
                  <div className="flex flex-col items-center">
                    <div
                      className={`${getNodeBoxClass(state, isFlashing, isNewlyUnlocked)} ${isPathPrerequisite ? 'ring-2 ring-white/70' : ''}`}
                      style={{ borderRadius: '9999px' }}
                    >
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="h-10 w-10 overflow-hidden border border-sw-cyan/50 bg-sw-bgDeep" style={{ borderRadius: '9999px' }}>
                          <img
                            src={SKILL_ICON_PATHS[skill.id]}
                            alt={skill.name}
                            className="h-full w-full object-cover"
                            style={skillIconStyle(isLocked)}
                            draggable={false}
                          />
                        </div>
                      </div>

                      {isLocked ? (
                        <div className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center border-2 border-sw-dim bg-sw-bgDeep/95" style={{ borderRadius: '9999px' }}>
                          <Lock className="h-3 w-3 text-sw-dim" strokeWidth={2.5} />
                        </div>
                      ) : null}

                      {isNewlyUnlocked ? (
                        <div className="pointer-events-none absolute inset-0 border-2 border-white/80 animate-sw-unlock-ring" style={{ borderRadius: '9999px' }} />
                      ) : null}
                    </div>

                    <div className={`mt-1 text-center font-pixel text-[0.52rem] leading-tight ${isLocked ? 'text-sw-dim' : isOwned ? 'text-sw-cyan drop-shadow-[0_0_3px_rgba(0,229,255,0.2)]' : 'text-sw-cyan'}`}>
                      {skill.name}
                    </div>

                    <div className={`text-center font-mono text-[0.9rem] leading-none ${isLocked ? 'text-sw-dim' : 'text-sw-gold'}`}>
                      {levelText}
                    </div>

                    {!isOwned && state === 'unlockable' ? (
                      <div className="mt-0.5 border border-sw-cyan/45 bg-sw-cyan/10 px-1 py-0.5 font-pixel text-[0.4rem] text-sw-cyan">
                        READY
                      </div>
                    ) : null}

                    {isLocked && (!hasRequiredPath || !hasRequiredLevel) ? (
                      <div className="mt-0.5 border border-sw-dim/80 bg-sw-bgDeep px-1 py-0.5 font-pixel text-[0.4rem] text-sw-dim">
                        {gateLabel}
                      </div>
                    ) : null}
                  </div>

                  {hoveredSkill === skill.id ? (
                    <div className="pointer-events-none absolute bottom-[calc(100%+6px)] left-1/2 z-[999] w-[190px] -translate-x-1/2 border-2 border-sw-cyan/60 bg-[#030712f2] px-3 py-2 shadow-[0_0_8px_rgba(0,229,255,0.2)] backdrop-blur-[2px]">
                      <div className="mb-1 font-pixel text-[0.58rem] text-white">{skill.name}</div>
                      <div className="mb-1 font-mono text-[0.78rem] leading-snug text-white/90">{skill.description}</div>
                      <div className="font-pixel text-[0.54rem] text-sw-gold">Level: {skill.tier}</div>
                      <div className="font-pixel text-[0.54rem] text-sw-gold">Cost: {skill.cost} point{skill.cost > 1 ? 's' : ''}</div>
                      {prerequisites.length > 0 ? (
                        <div className="mt-1 font-pixel text-[0.5rem] text-sw-cyan">
                          Requires any Tier {skill.tier - 1}: {prerequisites.map((id) => skillMap[id]?.name ?? id).join(', ')}
                        </div>
                      ) : null}
                      {isLocked && (!hasRequiredPath || !hasRequiredLevel) ? (
                        <div className="mt-1 font-pixel text-[0.5rem] text-sw-red">
                          {!hasRequiredLevel ? `Requires Level ${skill.tier}` : `Requires one path talent`}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
