'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from './AuthProvider';
import { Swords, Trophy, FlaskConical, Shield, LogOut, Menu, X } from 'lucide-react';
import { useState } from 'react';

export default function Navbar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const links = [
    { href: '/playground', label: 'Playground', icon: FlaskConical },
    { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
    ...(user?.is_admin ? [{ href: '/admin', label: 'Admin', icon: Shield }] : []),
  ];

  const isActive = (href: string) => pathname === href;

  return (
    <nav className="sticky top-0 z-50 glass-strong">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 group">
            <Swords className="w-7 h-7 text-purple-400 group-hover:text-purple-300 transition-colors" />
            <span className="font-[var(--font-orbitron)] text-lg font-bold gradient-text hidden sm:block">
              Bot Battle Royale
            </span>
          </Link>

          {/* Desktop Links */}
          <div className="hidden md:flex items-center gap-1">
            {links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200
                  ${isActive(href)
                    ? 'text-purple-300 bg-purple-500/10 border border-purple-500/30'
                    : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </Link>
            ))}
          </div>

          {/* Auth Section */}
          <div className="hidden md:flex items-center gap-3">
            {user ? (
              <>
                <span className="text-sm text-slate-400">
                  <span className="text-cyan-400 font-semibold">{user.username}</span>
                  {user.is_admin && (
                    <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 font-mono">
                      ADMIN
                    </span>
                  )}
                </span>
                <button onClick={logout} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-red-400 transition-colors">
                  <LogOut className="w-4 h-4" /> Logout
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/login" className="btn-secondary !px-4 !py-2 text-sm">Login</Link>
                <Link href="/register" className="btn-primary !px-4 !py-2 text-sm">Register</Link>
              </div>
            )}
          </div>

          {/* Mobile Toggle */}
          <button className="md:hidden text-slate-400 hover:text-white" onClick={() => setMobileOpen(!mobileOpen)}>
            {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileOpen && (
        <div className="md:hidden px-4 pb-4 border-t border-[var(--border-color)] animate-slide-up">
          <div className="flex flex-col gap-2 pt-3">
            {links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all
                  ${isActive(href) ? 'text-purple-300 bg-purple-500/10' : 'text-slate-400 hover:text-white'}`}
              >
                <Icon className="w-4 h-4" /> {label}
              </Link>
            ))}
            {user ? (
              <button
                onClick={() => { logout(); setMobileOpen(false); }}
                className="flex items-center gap-2 px-4 py-2.5 text-sm text-red-400 hover:bg-red-500/10 rounded-lg"
              >
                <LogOut className="w-4 h-4" /> Logout ({user.username})
              </button>
            ) : (
              <div className="flex gap-2 pt-2">
                <Link href="/login" onClick={() => setMobileOpen(false)} className="btn-secondary !py-2 text-sm flex-1 text-center">Login</Link>
                <Link href="/register" onClick={() => setMobileOpen(false)} className="btn-primary !py-2 text-sm flex-1 text-center">Register</Link>
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
