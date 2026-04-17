'use client';

import { useState, useEffect, useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { Lock, Flame, Zap, Shield, Wind } from 'lucide-react';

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
  { id: 'fireball', name: 'Fireball', branch: 'inferno', tier: 2, cost: 1, cooldown: 8, parentId: 'ember_toss', actions: ['FIREBALL_UP', 'FIREBALL_DOWN', 'FIREBALL_LEFT', 'FIREBALL_RIGHT'], description: 'Launch fireball 7 cells. 18 direct + 8 splash (1-cell radius). Breaks rocks.' },
  { id: 'inferno_wave', name: 'Inferno Wave', branch: 'inferno', tier: 3, cost: 2, cooldown: 14, parentId: 'fireball', actions: ['INFERNO_UP', 'INFERNO_DOWN', 'INFERNO_LEFT', 'INFERNO_RIGHT'], description: '3-wide, 4-deep fire cone. 22 dmg + stun. Leaves burning ground (5 dmg/turn, 3 turns).' },

  { id: 'shock_bolt', name: 'Shock Bolt', branch: 'storm', tier: 1, cost: 1, cooldown: 6, parentId: null, actions: ['SHOCK_UP', 'SHOCK_DOWN', 'SHOCK_LEFT', 'SHOCK_RIGHT'], description: 'Bolt 4 cells. 8 dmg + stun (1 turn) to first hit.' },
  { id: 'lightning_strike', name: 'Lightning Strike', branch: 'storm', tier: 2, cost: 1, cooldown: 10, parentId: 'shock_bolt', actions: ['LIGHTNING'], description: 'Auto-targets nearest enemy within 6 Manhattan. 15 dmg + stun.' },
  { id: 'tempest', name: 'Tempest', branch: 'storm', tier: 3, cost: 2, cooldown: 16, parentId: 'lightning_strike', actions: ['TEMPEST'], description: 'Storm zone (3-cell radius) for 4 turns. 6 dmg on entry and 6 dmg near collapse if still inside. Disables speed buff while inside.' },

  { id: 'stone_skin', name: 'Stone Skin', branch: 'fortify', tier: 1, cost: 1, cooldown: 8, parentId: null, actions: ['STONE_SKIN'], description: '40% damage reduction for 6 turns. Uses the turn (no move).' },
  { id: 'barrier_wall', name: 'Barrier Wall', branch: 'fortify', tier: 2, cost: 1, cooldown: 12, parentId: 'stone_skin', actions: ['BARRIER_UP', 'BARRIER_DOWN', 'BARRIER_LEFT', 'BARRIER_RIGHT'], description: 'Summon 3-cell-wide temp wall 2 cells ahead. Blocks movement/projectiles 5 turns.' },
  { id: 'iron_golem', name: 'Iron Golem', branch: 'fortify', tier: 3, cost: 2, cooldown: 18, parentId: 'barrier_wall', actions: ['IRON_GOLEM'], description: 'Transform 7 turns: +50 shield, x2 push dmg, stun immune. Speed halved.' },

  { id: 'dash', name: 'Dash', branch: 'shadow', tier: 1, cost: 1, cooldown: 4, parentId: null, actions: ['DASH_UP', 'DASH_DOWN', 'DASH_LEFT', 'DASH_RIGHT'], description: 'Move 3 cells instantly, pass through bots (not walls). Collects items.' },
  { id: 'phase_shift', name: 'Phase Shift', branch: 'shadow', tier: 2, cost: 1, cooldown: 12, parentId: 'dash', actions: ['PHASE_SHIFT'], description: "Invulnerable 4 turns. Can't attack. Can still move/collect." },
  { id: 'shadow_strike', name: 'Shadow Strike', branch: 'shadow', tier: 3, cost: 2, cooldown: 14, parentId: 'phase_shift', actions: ['SHADOW_STRIKE'], description: 'Channel a 2s shadow aura, then blink to a random enemy and hit for 20 dmg + push.' },
];

const BRANCHES = [
  { key: 'inferno' as SkillBranch, label: 'INFERNO', icon: Flame, color: '#ff4400' },
  { key: 'storm' as SkillBranch, label: 'STORM', icon: Zap, color: '#00e5ff' },
  { key: 'fortify' as SkillBranch, label: 'FORTIFY', icon: Shield, color: '#8ccc50' },
  { key: 'shadow' as SkillBranch, label: 'SHADOW', icon: Wind, color: '#cc44ff' },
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
  roundNumber?: number;
}

type SkillState = 'locked' | 'unlockable' | 'unlocked' | 'on_cooldown' | 'ready';

const NODE_SIZE = 56;
const ROW_STEP = 140;
const HEADER_SPACE = 80;
const PANEL_WIDTH = 760;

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

export default function SkillTreeTray({ gameResult, currentFrameIndex, userBotId, roundNumber = 1 }: SkillTreeTrayProps) {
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
          evt.type === 'skill_barrier' || evt.type === 'skill_transform' || evt.type === 'skill_channel' || evt.type === 'skill_dash' ||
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

  const gridWidth = PANEL_WIDTH;
  const gridHeight = HEADER_SPACE + ROW_STEP * 3 + 80;

  const getNodePosition = (skill: SkillDef) => {
    const col = BRANCHES.findIndex((b) => b.key === skill.branch);
    const centeredCol = col - 1.5; // -1.5, -0.5, 0.5, 1.5

    // Spread increases per tier to make it look like a tree
    const baseSpread = 145;
    const spreadMultiplier = 35;
    const currentSpread = baseSpread + (skill.tier - 1) * spreadMultiplier;

    const centerX = gridWidth / 2;
    const x = centerX + centeredCol * currentSpread - NODE_SIZE / 2;
    const y = HEADER_SPACE + (skill.tier - 1) * ROW_STEP;
    return { x, y };
  };

  const getBranchHeaderPosition = (branch: SkillBranch) => {
    const col = BRANCHES.findIndex((b) => b.key === branch);
    const centeredCol = col - 1.5;
    const baseSpread = 155;
    const centerX = gridWidth / 2;
    const x = centerX + centeredCol * baseSpread;
    return { x, y: HEADER_SPACE - 45 };
  };

  const getNodeBoxClass = (state: SkillState, isFlashing: boolean, isNewlyUnlocked: boolean) => {
    const base = 'relative h-14 w-14 overflow-hidden rounded-full border-[3px] transition-all duration-150';

    if (state === 'locked') {
      return `${base} bg-[#252525] border-[#444] shadow-none cursor-not-allowed`;
    }

    const hover = 'hover:border-white hover:shadow-[0_0_12px_rgba(255,255,255,0.5)] hover:-translate-y-0.5 hover:scale-105';

    if (state === 'ready' || state === 'on_cooldown' || state === 'unlocked') {
      return `${base} bg-[#2d2d2d] border-[#FFD700] shadow-[0_0_12px_rgba(255,215,0,0.4)] cursor-pointer ${hover} ${isNewlyUnlocked ? 'animate-sw-unlock-flash' : ''} ${isFlashing ? 'ring-[3px] ring-white' : ''}`;
    }

    return `${base} bg-[#2d2d2d] border-[#8ccc50] shadow-[0_0_10px_rgba(140,204,80,0.3)] cursor-pointer ${hover}`;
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
      return { stroke: '#ffffff', strokeWidth: 4, dash: undefined, animate: false };
    }

    if (isOwnedState(parentState) && isOwnedState(childState)) {
      return { stroke: '#FFD700', strokeWidth: 4, dash: undefined, animate: false };
    }

    if (isOwnedState(parentState) && childState === 'unlockable') {
      return { stroke: '#8ccc50', strokeWidth: 4, dash: undefined, animate: childNewlyUnlocked };
    }

    if (isOwnedState(parentState) && childState === 'locked') {
      return { stroke: '#555555', strokeWidth: 2, dash: '8 6', animate: false };
    }

    return { stroke: '#444444', strokeWidth: 2, dash: '8 6', animate: false };
  };

  const totalCount = SKILLS.length;
  const unlockedCount = unlockedSkills.size;
  const hasAnyTier1 = SKILLS.some((s) => s.tier === 1 && unlockedSkills.has(s.id));
  const hasAnyTier2 = SKILLS.some((s) => s.tier === 2 && unlockedSkills.has(s.id));

  return (
    <div className="absolute right-0 top-0 z-20 flex h-full" style={{ pointerEvents: 'none' }}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="self-center flex h-32 w-10 items-center justify-center mc-block-border border-r-0 bg-[#2d2d2d] transition-colors hover:bg-[#3d3d3d]"
        style={{ pointerEvents: 'auto', writingMode: 'vertical-rl', textOrientation: 'mixed' }}
        title={expanded ? 'Close skill tree' : 'Open skill tree'}
      >
        <span className="font-pixel text-[10px] tracking-[3px] text-[#FFD700]">
          {expanded ? '>' : '<'} TALENTS
        </span>
      </button>

      <div
        className={`mc-block-border border-l-0 overflow-hidden transition-all duration-300 ease-in-out ${expanded ? 'w-[760px] opacity-100' : 'w-0 opacity-0'} bg-[#2d2d2d] backdrop-blur-md`}
        style={{
          pointerEvents: expanded ? 'auto' : 'none',
          backgroundImage: 'linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)',
          backgroundSize: '32px 32px'
        }}
      >
        <div className="h-full w-[760px] overflow-y-auto overflow-x-hidden relative">
          {roundNumber < 3 ? (
             <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-4">
                <div className="bg-mc-black mc-block-border-inset p-6 max-w-md">
                   <Lock className="w-12 h-12 text-mc-redstone mx-auto mb-4" />
                   <h3 className="font-pixel text-mc-redstone text-lg mb-2 uppercase">Systems Offline</h3>
                   <p className="font-mono text-sm text-mc-textMuted leading-relaxed">
                     The Talent Tree system is currently <span className="text-white">REDACTED</span>. 
                     Experimental abilities are undergoing calibration for Round 3 combat.
                   </p>
                   <div className="mt-6 font-pixel text-[10px] text-mc-gold animate-pulse">
                     UNAVAILABLE IN ROUND {roundNumber}
                   </div>
                </div>
             </div>
          ) : (
             <>
          <div className="flex items-center justify-between border-b-4 border-[#1a1a1a] bg-[#222] px-4 py-3 relative z-30">
            <span className="font-pixel text-[0.7rem] text-[#8ccc50] drop-shadow-[0_0_4px_rgba(140,204,80,0.4)]">
              TALENT TREE
            </span>
            <span className="font-pixel text-[0.6rem] text-[#FFD700]">
              Points: {skillPoints} | Unlocked: {unlockedCount}/{totalCount}
            </span>
          </div>

          <div className="grid grid-cols-3 border-b-4 border-[#1a1a1a] bg-[#252525] px-4 py-2 relative z-30">
            <div className="text-center">
              <div className="font-pixel text-[0.48rem] text-[#8ccc50]">Tier 1</div>
              <div className="font-mono text-[0.75rem] text-[#FFD700]">Lv1 Open</div>
            </div>
            <div className="text-center">
              <div className="font-pixel text-[0.48rem] text-[#8ccc50]">Tier 2</div>
              <div className={`font-mono text-[0.75rem] ${hasAnyTier1 && playerLevel >= 2 ? 'text-[#FFD700]' : 'text-gray-500'}`}>
                {hasAnyTier1 && playerLevel >= 2 ? 'Lv2 Open' : 'Need Lv2 + T1'}
              </div>
            </div>
            <div className="text-center">
              <div className="font-pixel text-[0.48rem] text-[#8ccc50]">Tier 3</div>
              <div className={`font-mono text-[0.75rem] ${hasAnyTier2 && playerLevel >= 3 ? 'text-[#FFD700]' : 'text-gray-500'}`}>
                {hasAnyTier2 && playerLevel >= 3 ? 'Lv3 Open' : 'Need Lv3 + T2'}
              </div>
            </div>
          </div>

          {!isLiveMatch || !userBot ? (
            <div className="border-b-4 border-[#1a1a1a] bg-[#222] px-4 py-2 text-center font-mono text-sm text-gray-500 relative z-30">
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
                <filter id="glow">
                  <feGaussianBlur stdDeviation="3" result="coloredBlur" />
                  <feMerge>
                    <feMergeNode in="coloredBlur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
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

                  const startX = parentPos.x + NODE_SIZE / 2;
                  const startY = parentPos.y + NODE_SIZE;
                  const endX = childPos.x + NODE_SIZE / 2;
                  const endY = childPos.y;

                  const d = `M ${startX} ${startY} C ${startX} ${startY + 40}, ${endX} ${endY - 40}, ${endX} ${endY}`;

                  return (
                    <path
                      key={`${parent.id}-${skill.id}`}
                      d={d}
                      stroke={visual.stroke}
                      strokeWidth={visual.strokeWidth}
                      strokeDasharray={visual.dash}
                      fill="none"
                      filter={visual.stroke === '#FFD700' || visual.stroke === '#8ccc50' ? 'url(#glow)' : ''}
                      className={visual.animate ? 'animate-mc-line-unlock' : ''}
                    />
                  );
                });
              })}
            </svg>

            {BRANCHES.map((branch) => {
              const pos = getBranchHeaderPosition(branch.key);
              const Icon = branch.icon;
              return (
                <div
                  key={branch.key}
                  className="absolute z-10 text-center"
                  style={{ left: pos.x - 45, top: pos.y, width: 90 }}
                >
                  <div
                    className="font-pixel text-[0.55rem] tracking-tighter w-full flex flex-col items-center justify-center gap-1 mc-block-border border-b-4 bg-[#222]/90 p-1.5 rounded"
                    style={{ borderColor: `${branch.color}88`, color: branch.color }}
                  >
                    <Icon size={14} strokeWidth={2.5} style={{ filter: `drop-shadow(0 0 4px ${branch.color}66)` }} />
                    <span className="drop-shadow-[0_0_5px_rgba(0,0,0,1)] uppercase">
                      {branch.label}
                    </span>
                  </div>
                </div>
              );
            })}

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
              const tooltipVerticalClass = skill.tier === 1 ? 'top-[calc(100%+6px)]' : 'bottom-[calc(100%+6px)]';
              const tooltipHorizontalClass = skill.branch === 'inferno'
                ? 'left-0'
                : skill.branch === 'shadow'
                  ? 'right-0'
                  : 'left-1/2 -translate-x-1/2';

              return (
                <div
                  key={skill.id}
                  className={`absolute ${hoveredSkill === skill.id ? 'z-[1200]' : 'z-20'}`}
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
                        <div className="h-11 w-11 overflow-hidden border-2 border-[#111] bg-[#1a1a1a]" style={{ borderRadius: '9999px' }}>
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
                        <div className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center border border-[#444] bg-[#222]/95" style={{ borderRadius: '9999px' }}>
                          <Lock className="h-3 w-3 text-gray-500" strokeWidth={2.5} />
                        </div>
                      ) : null}

                      {isNewlyUnlocked ? (
                        <div className="pointer-events-none absolute inset-0 border-2 border-white/80 animate-sw-unlock-ring" style={{ borderRadius: '9999px' }} />
                      ) : null}
                    </div>

                    <div className={`mt-1 text-center font-pixel text-[0.52rem] leading-tight ${isLocked ? 'text-gray-500' : isOwned ? 'text-white drop-shadow-[0_0_3px_rgba(255,255,255,0.8)]' : 'text-gray-300'}`}>
                      {skill.name}
                    </div>

                    <div className={`text-center font-mono text-[0.9rem] leading-none ${isLocked ? 'text-gray-600' : 'text-[#FFD700]'}`}>
                      {levelText}
                    </div>

                    {!isOwned && state === 'unlockable' ? (
                      <div className="mt-0.5 border border-[#8ccc50] bg-[#8ccc50]/20 px-1 py-0.5 font-pixel text-[0.4rem] text-[#8ccc50] shadow-[0_0_4px_rgba(140,204,80,0.5)]">
                        READY
                      </div>
                    ) : null}

                    {isLocked && (!hasRequiredPath || !hasRequiredLevel) ? (
                      <div className="mt-0.5 border border-[#444] bg-[#222] px-1 py-0.5 font-pixel text-[0.4rem] text-gray-500">
                        {gateLabel}
                      </div>
                    ) : null}
                  </div>

                  {hoveredSkill === skill.id ? (
                    <div className={`pointer-events-none absolute z-[999] w-[190px] mc-block-border bg-[#111]/95 px-3 py-2 shadow-[0_0_15px_rgba(0,0,0,0.8)] backdrop-blur-sm ${tooltipVerticalClass} ${tooltipHorizontalClass}`}>
                      <div className="mb-1 font-pixel text-[0.58rem] text-white">{skill.name}</div>
                      <div className="mb-1 font-mono text-[0.78rem] leading-snug text-gray-300">{skill.description}</div>
                      <div className="font-pixel text-[0.54rem] text-[#FFD700]">Level: {skill.tier}</div>
                      <div className="font-pixel text-[0.54rem] text-[#FFD700]">Cost: {skill.cost} point{skill.cost > 1 ? 's' : ''}</div>
                      {prerequisites.length > 0 ? (
                        <div className="mt-1 font-pixel text-[0.5rem] text-[#8ccc50]">
                          Requires any Tier {skill.tier - 1}: {prerequisites.map((id) => skillMap[id]?.name ?? id).join(', ')}
                        </div>
                      ) : null}
                      {isLocked && (!hasRequiredPath || !hasRequiredLevel) ? (
                        <div className="mt-1 font-pixel text-[0.5rem] text-red-500 shadow-[0_0_4px_rgba(239,68,68,0.4)]">
                          {!hasRequiredLevel ? `Requires Level ${skill.tier}` : `Requires one path talent`}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
