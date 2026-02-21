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
    <div className="relative min-h-[calc(100vh-64px)]">
      {/* Hero */}
      <section className="relative flex flex-col items-center justify-center text-center px-4 pt-20 pb-16 overflow-hidden">
        {/* Background glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />

        <div className="animate-slide-up relative z-10">
          <div className="flex items-center justify-center gap-3 mb-6">
            <Swords className="w-12 h-12 text-purple-400 animate-float" />
          </div>

          <h1 className="font-[var(--font-orbitron)] text-5xl md:text-7xl font-black mb-4 tracking-tight">
            <span className="gradient-text">Bot Battle</span>{' '}
            <span className="text-white">Royale</span>
          </h1>

          <p className="text-lg md:text-xl text-slate-400 max-w-2xl mx-auto mb-8 leading-relaxed">
            Code your JavaScript bot, deploy it into a deadly arena, and watch it fight
            for survival against other players&apos; creations.
          </p>

          <div className="flex flex-wrap justify-center gap-4">
            {user ? (
              <Link href="/playground" className="btn-primary text-lg !px-8 !py-4">
                <span className="flex items-center gap-2">
                  <Zap className="w-5 h-5" /> Enter Playground
                </span>
              </Link>
            ) : (
              <>
                <Link href="/register" className="btn-primary text-lg !px-8 !py-4">
                  Get Started
                </Link>
                <Link href="/login" className="btn-secondary text-lg !px-8 !py-4">
                  Login
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section className="max-w-6xl mx-auto px-4 pb-20">
        <h2 className="font-[var(--font-orbitron)] text-3xl font-bold text-center mb-12 gradient-text">
          How It Works
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {features.map((f, i) => (
            <div
              key={f.title}
              className="card group animate-slide-up"
              style={{ animationDelay: `${i * 100}ms` }}
            >
              <f.icon className={`w-10 h-10 ${f.color} mb-4 group-hover:scale-110 transition-transform`} />
              <h3 className="font-[var(--font-orbitron)] text-lg font-semibold mb-2 text-white">
                {f.title}
              </h3>
              <p className="text-slate-400 text-sm leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="relative py-20 px-4">
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-purple-900/10 to-transparent pointer-events-none" />
        <div className="max-w-3xl mx-auto text-center relative z-10">
          <h2 className="font-[var(--font-orbitron)] text-3xl md:text-4xl font-bold mb-4 text-white">
            Ready to Enter the Arena?
          </h2>
          <p className="text-slate-400 mb-8 text-lg">
            Write your strategy in JavaScript, test it in the playground, and submit for competition.
          </p>
          <Link
            href={user ? '/playground' : '/register'}
            className="btn-primary text-lg !px-10 !py-4 animate-pulse-glow"
          >
            {user ? 'Go to Playground' : 'Create Account'}
          </Link>
        </div>
      </section>
    </div>
  );
}
