'use client';

import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { Swords, Zap, Trophy, Code2, Target, Sparkles } from 'lucide-react';

const features = [
  {
    icon: Code2,
    title: 'Code Your Bot',
    desc: 'Write JavaScript bots with full access to the game state. Your strategy, your rules.',
    color: 'text-purple-400',
  },
  {
    icon: Swords,
    title: 'Battle Arena',
    desc: 'Bots fight in a shrinking arena with obstacles, items, and pulse waves.',
    color: 'text-cyan-400',
  },
  {
    icon: Zap,
    title: 'Real-time Rendering',
    desc: 'Watch battles with smooth WebGL rendering, particle effects, and pixel art.',
    color: 'text-pink-400',
  },
  {
    icon: Trophy,
    title: 'Compete & Climb',
    desc: 'Submit your bot and climb the leaderboard in automated competitions.',
    color: 'text-green-400',
  },
  {
    icon: Target,
    title: 'Rich Mechanics',
    desc: 'Push enemies into pits, ride ramps, collect power-ups, survive the pulse.',
    color: 'text-yellow-400',
  },
  {
    icon: Sparkles,
    title: 'Pixel Art Style',
    desc: 'Each bot gets a unique pixel art character generated from its identity.',
    color: 'text-orange-400',
  },
];

export default function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="relative min-h-[calc(100vh-64px)] overflow-hidden">
      {/* Dynamic Background Elements */}
      <div className="absolute top-0 left-1/4 w-[500px] h-[500px] bg-purple-600/10 rounded-full blur-[120px] animate-pulse-glow pointer-events-none" />
      <div className="absolute bottom-0 right-1/4 w-[600px] h-[600px] bg-cyan-600/10 rounded-full blur-[120px] animate-float pointer-events-none" />

      {/* Hero */}
      <section className="relative flex flex-col items-center justify-center text-center px-4 pt-32 pb-24 z-10">
        <div className="animate-slide-up bg-white/5 border border-white/10 px-4 py-1.5 rounded-full mb-8 backdrop-blur-md">
          <span className="text-xs font-bold uppercase tracking-widest text-purple-400">Beta Version 2.0</span>
        </div>

        <div className="animate-slide-up">
          <div className="flex items-center justify-center gap-4 mb-8">
            <div className="h-[1px] w-12 bg-gradient-to-r from-transparent to-purple-500" />
            <Swords className="w-10 h-10 text-purple-400 animate-float" />
            <div className="h-[1px] w-12 bg-gradient-to-l from-transparent to-purple-500" />
          </div>

          <h1 className="font-[var(--font-orbitron)] text-6xl md:text-8xl font-black mb-6 tracking-tighter">
            <span className="gradient-text drop-shadow-[0_0_30px_rgba(139,92,246,0.3)]">BOT BATTLE</span><br />
            <span className="text-white drop-shadow-[0_0_20px_rgba(255,255,255,0.1)]">ROYALE</span>
          </h1>

          <p className="text-xl md:text-2xl text-slate-400 max-w-3xl mx-auto mb-12 leading-relaxed font-light">
            Architect the ultimate survival strategy. Code your JavaScript bot,
            deploy it into a deadly arena, and dominate the digital battlefield.
          </p>

          <div className="flex flex-wrap justify-center gap-6">
            {user ? (
              <Link href="/playground" className="btn-primary text-xl px-10 py-5 group">
                <Zap className="w-6 h-6 group-hover:fill-current transition-all" />
                <span>Enter Arena</span>
              </Link>
            ) : (
              <>
                <Link href="/register" className="btn-primary text-xl px-10 py-5">
                  Start Coding
                </Link>
                <Link href="/login" className="btn-secondary text-xl px-10 py-5">
                  Login
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Stats/Social Proof (Optional visually) */}
      <section className="max-w-4xl mx-auto px-4 py-12 border-y border-white/5 bg-white/[0.02] backdrop-blur-sm relative z-10 mb-20">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center text-slate-500 uppercase tracking-widest text-xs font-bold">
          <div><span className="block text-2xl text-white font-[var(--font-orbitron)] mb-1">10k+</span> Battles Fought</div>
          <div><span className="block text-2xl text-white font-[var(--font-orbitron)] mb-1">500+</span> Bot Strategies</div>
          <div><span className="block text-2xl text-white font-[var(--font-orbitron)] mb-1">24/7</span> Arena Uptime</div>
          <div><span className="block text-2xl text-white font-[var(--font-orbitron)] mb-1">Free</span> To Play</div>
        </div>
      </section>

      {/* Features Grid */}
      <section className="max-w-7xl mx-auto px-4 pb-32 relative z-10">
        <div className="text-center mb-20">
          <h2 className="font-[var(--font-orbitron)] text-4xl font-bold mb-4 text-white">
            Forge Your <span className="text-purple-400">Legacy</span>
          </h2>
          <div className="h-1 w-20 bg-purple-500 mx-auto rounded-full" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {features.map((f, i) => (
            <div
              key={f.title}
              className="card group animate-slide-up"
              style={{ animationDelay: `${i * 100}ms` }}
            >
              <div className={`p-3 rounded-xl bg-white/5 w-fit mb-6 border border-white/10 ${f.color} group-hover:scale-110 transition-transform duration-500`}>
                <f.icon className="w-8 h-8" />
              </div>
              <h3 className="font-[var(--font-orbitron)] text-xl font-bold mb-3 text-white">
                {f.title}
              </h3>
              <p className="text-slate-400 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative py-32 px-4 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-purple-600/5 to-transparent" />
        <div className="max-w-4xl mx-auto text-center relative z-10">
          <h2 className="font-[var(--font-orbitron)] text-4xl md:text-6xl font-black mb-8 text-white tracking-tight">
            THE ARENA <span className="text-purple-500">AWAITS</span>
          </h2>
          <p className="text-slate-400 mb-12 text-xl max-w-2xl mx-auto">
            Will your code stand the test of time? Join the competition today and prove your strategy.
          </p>
          <Link
            href={user ? '/playground' : '/register'}
            className="btn-primary text-xl !px-12 !py-5 animate-pulse-glow"
          >
            {user ? 'Go to Playground' : 'Forge Your Destiny'}
          </Link>
        </div>
      </section>
    </div>

  );
}
