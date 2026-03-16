'use client';

import { useState } from 'react';
import { Play, Zap, Swords, Wand2, RefreshCw, ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { HeadlessGame } from '@/lib/game-engine';
import { SKILL_TREE, BRANCH_COLORS } from '@/lib/skill-tree';

const GameRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });

const DEFAULT_TEMPLATE = `class Bot {
  constructor(botId) {
    this.botId = botId;
  }
  
  takeTurn(gameState) {
    const me = gameState.myBot;
    
    // 1. AUTO-UNLOCK SKILLS
    // You have skillPoints based on your level.
    // Level 10 gives 9 points (can unlock Tier 3 in two branches)
    for (const skill of gameState.skillTree) {
      if (me.skillPoints >= skill.cost && !me.skills[skill.id]) {
        gameState.unlockSkill(skill.id);
      }
    }

    // 2. TARGETING
    const enemies = gameState.otherBots.filter(b => b.health > 0);
    if (enemies.length === 0) return "STAY";

    const target = enemies[0];
    const dx = target.position[0] - me.position[0];
    const dy = target.position[1] - me.position[1];
    let dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "RIGHT" : "LEFT") : (dy > 0 ? "DOWN" : "UP");

    // 3. COMBAT LOGIC
    // Test your abilities here!
    if (me.skills.fireball?.ready) return "FIREBALL_" + dir;
    if (me.skills.lightning_strike?.ready) return "LIGHTNING";
    
    // Movement
    return "MOVE_" + dir;
  }
}`;

export default function SkillTestPage() {
    const router = useRouter();
    const [gameResult, setGameResult] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [initialLevel, setInitialLevel] = useState(10);
    const [botCode, setBotCode] = useState(DEFAULT_TEMPLATE);

    const runTest = () => {
        setLoading(true);
        setTimeout(() => {
            try {
                const game = new HeadlessGame();
                game.addBotFromCode(botCode, 'tester');
                game.addDefaultBots(4);

                const tester = (game as any).bots.find((b: any) => b.id === 'tester');
                if (tester) {
                    for (let i = 1; i < initialLevel; i++) {
                        tester.xp += 100;
                        tester.checkLevelUp();
                    }
                }

                const result = game.runFull(1); // 1 minute
                setGameResult(result);
            } catch (e: any) {
                alert("Bot Error: " + (e.message || e));
            }
            setLoading(false);
        }, 100);
    };

    return (
        <div className="min-h-screen bg-mc-stone p-6 lg:p-8 font-mono">
            <div className="max-w-[1600px] mx-auto">
                <header className="flex flex-col md:flex-row md:items-center gap-6 mb-8 text-white">
                    <div className="flex items-center gap-4">
                        <button onClick={() => router.push('/playground')} className="mc-btn !p-3 hover:shadow-mc-glow transition-all">
                            <ArrowLeft className="w-5 h-5" />
                        </button>
                        <div className="bg-mc-black mc-block-border p-3 shadow-mc-raised">
                            <Zap className="text-mc-gold w-8 h-8" />
                        </div>
                        <div>
                            <h1 className="font-pixel text-2xl text-mc-textPrimary tracking-tight">Ability Developer Sandbox</h1>
                            <p className="text-mc-textMuted uppercase text-[10px] tracking-[0.2em]">Prototype your bot and test abilities instantly</p>
                        </div>
                    </div>
                    <div className="flex-1" />
                    <div className="flex items-center gap-4">
                        <button
                            onClick={runTest}
                            disabled={loading}
                            className="mc-btn mc-btn-gold flex items-center justify-center gap-4 px-8 py-4 group shadow-mc-raised hover:scale-[1.02] active:scale-[0.98] transition-all"
                        >
                            {loading ? <RefreshCw className="animate-spin w-5 h-5 text-mc-black" /> : <Play className="w-5 h-5 text-mc-black" />}
                            <span className="font-pixel text-sm text-mc-black">Deploy & Run Lab</span>
                        </button>
                    </div>
                </header>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 h-[calc(100vh-200px)] min-h-[600px]">
                    {/* Editor Column */}
                    <div className="xl:col-span-4 flex flex-col h-full space-y-4">
                        <section className="bg-mc-cobble mc-block-border p-4 flex-1 flex flex-col overflow-hidden shadow-mc-raised">
                            <div className="flex items-center justify-between mb-3 text-[10px] font-pixel text-mc-grass uppercase">
                                <div className="flex items-center gap-2"><Wand2 className="w-4 h-4" /> Bot Code Editor</div>
                                <div className="text-mc-textMuted flex items-center gap-2">
                                    <span className="w-2 h-2 rounded-full bg-mc-gold animate-pulse" />
                                    Sandbox Mode
                                </div>
                            </div>
                            <div className="relative flex-1 bg-mc-black mc-block-border-inset group">
                                <textarea
                                    value={botCode}
                                    onChange={(e) => setBotCode(e.target.value)}
                                    className="w-full h-full bg-transparent text-mc-gold font-mono text-xs focus:outline-none resize-none custom-scrollbar p-4"
                                    spellCheck={false}
                                />
                            </div>
                            <div className="mt-3 flex justify-between items-center bg-black/20 p-2 text-[8px] text-mc-textMuted uppercase">
                                <span>Modify code then click deploy</span>
                                <button onClick={() => { if (confirm('Reset code?')) setBotCode(DEFAULT_TEMPLATE) }} className="hover:text-mc-gold transition-colors">Reset Template</button>
                            </div>
                        </section>

                        <section className="bg-mc-cobble mc-block-border p-5 h-32 shadow-mc-raised">
                            <div className="flex justify-between items-center mb-3">
                                <label className="text-[10px] text-mc-textMuted uppercase font-pixel">Simulation Power Level</label>
                                <span className="font-pixel text-mc-gold">LVL {initialLevel}</span>
                            </div>
                            <input
                                type="range" min="1" max="10"
                                value={initialLevel}
                                onChange={(e) => setInitialLevel(parseInt(e.target.value))}
                                className="w-full h-2 bg-mc-black rounded-none appearance-none cursor-pointer accent-mc-grass mb-2"
                            />
                            <p className="text-[10px] text-mc-textMuted italic leading-tight">
                                Bot starts with <span className="text-mc-gold font-pixel text-[9px]">{initialLevel - 1} points</span> to spend on skills.
                            </p>
                        </section>
                    </div>

                    {/* Renderer Column */}
                    <div className="xl:col-span-8 flex flex-col h-full">
                        <div className="bg-mc-black mc-block-border relative overflow-hidden shadow-mc-raised flex-1">
                            {gameResult ? (
                                <GameRenderer
                                    frames={gameResult.frames}
                                    results={gameResult.results}
                                    theme="end_stone"
                                />
                            ) : (
                                <div className="absolute inset-0 flex flex-col items-center justify-center text-mc-textMuted gap-4 bg-mc-stoneLight/5">
                                    <Swords className="w-20 h-20 opacity-10 animate-pulse" />
                                    <p className="font-pixel text-xs tracking-wider">Awaiting Simulation Deployment...</p>
                                </div>
                            )}

                            {/* HUD Overlays */}
                            <div className="absolute top-4 left-4 pointer-events-none space-y-2">
                                <div className="px-3 py-1 bg-mc-black/80 mc-block-border font-pixel text-[8px] text-mc-grass flex items-center gap-2">
                                    <span className="w-1.5 h-1.5 bg-mc-grass rounded-full shadow-[0_0_5px_#4ade80]" />
                                    SYSTEM_READY: LAB_01
                                </div>
                                {gameResult && (
                                    <div className="px-3 py-1 bg-mc-black/80 mc-block-border font-pixel text-[8px] text-mc-gold flex items-center gap-2">
                                        <span className="w-1.5 h-1.5 bg-mc-gold rounded-full animate-ping" />
                                        READING_BATTLE_STREAMS
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 overflow-y-auto max-h-[300px] pr-2 custom-scrollbar">
                            {['inferno', 'storm', 'fortify', 'shadow'].map(branch => {
                                const color = '#' + BRANCH_COLORS[branch as keyof typeof BRANCH_COLORS].toString(16).padStart(6, '0');
                                const branchSkills = SKILL_TREE.filter(s => s.branch === branch).sort((a, b) => a.tier - b.tier);
                                return (
                                    <div key={branch} className="bg-mc-stone mc-block-border flex flex-col shadow-mc-raised">
                                        <div className="p-2 border-b mc-block-border font-pixel text-[10px] uppercase text-center" style={{ color }}>
                                            {branch} Codex
                                        </div>
                                        <div className="p-3 space-y-4">
                                            {branchSkills.map(skill => (
                                                <div key={skill.id} className="relative pl-3">
                                                    <div className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: color }} />
                                                    <div className="font-pixel text-[9px] text-white leading-none mb-1">{skill.name}</div>
                                                    <div className="text-[7px] text-mc-textMuted font-mono">ID: <span className="text-mc-gold">{skill.id}</span></div>
                                                    <div className="text-[7px] text-mc-textMuted uppercase opacity-70">Tier {skill.tier}</div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>

            <style jsx global>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: #000; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #333; border: 1px solid #444; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #444; }
      `}</style>
        </div>
    );
}
