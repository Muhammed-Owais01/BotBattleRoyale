'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from './AuthProvider';
import { Swords, Trophy, FlaskConical, Shield, LogOut, LayoutGrid, User as UserIcon } from 'lucide-react';
import { useState, useEffect } from 'react';

export default function Navbar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [competitionActive, setCompetitionActive] = useState<boolean | null>(null);

  useEffect(() => {
    fetch('/api/competition/status')
      .then((res) => res.json())
      .then((data) => setCompetitionActive(data.active))
      .catch(() => setCompetitionActive(false));
  }, []);

  const links = [];

  // Show all links if competition is active OR user is whitelisted/admin
  const showAll = competitionActive === true || user?.is_whitelisted || user?.is_admin;

  if (showAll) {
    links.push({ href: '/playground', label: 'Playground', icon: FlaskConical });
    links.push({ href: '/leaderboard', label: 'Leaderboard', icon: Trophy });
  } else if (user) {
    links.push({ href: '/character-selection', label: 'Character', icon: UserIcon });
  }

  if (user?.is_admin) {
    links.push({ href: '/admin', label: 'Admin', icon: Shield });
  }

  const isActive = (href: string) => pathname === href;

  return (
    <nav className="app-navbar sticky top-0 z-50 bg-mc-black border-b-4 border-mc-grass">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 group">
            <Swords className="w-7 h-7 text-mc-grass" />
            <span className="font-pixel text-lg text-mc-grass mc-title-shadow hidden sm:block">
              Bot Battle Royale
            </span>
          </Link>

          {/* Desktop Links */}
          <div className="hidden md:flex items-center gap-1">
            {links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2 font-pixel text-xs text-mc-textPrimary px-3 py-2 mc-block-border transition-all
                  ${isActive(href)
                    ? 'bg-mc-stone shadow-mc-glow'
                    : 'hover:bg-mc-stone hover:shadow-mc-glow'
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
                <span className="font-pixel text-xs text-mc-textMuted">
                  <span className="text-mc-grassLight">{user.username}</span>
                  {user.is_admin && (
                    <span className="ml-2 text-xs px-1.5 py-0.5 bg-mc-stone mc-block-border text-mc-gold font-pixel">
                      ADMIN
                    </span>
                  )}
                </span>
                <button onClick={logout} className="mc-btn mc-btn-red flex items-center gap-1.5 !text-xs !py-1 !px-3">
                  <LogOut className="w-4 h-4" /> Logout
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/login" className="mc-btn inline-block">Login</Link>
                <Link href="/register" className="mc-btn mc-btn-gold inline-block">Register</Link>
              </div>
            )}
          </div>

          {/* Mobile Toggle */}
          <button className="md:hidden text-mc-gold hover:text-mc-grassLight" onClick={() => setMobileOpen(!mobileOpen)}>
            <LayoutGrid className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileOpen && (
        <div className="md:hidden px-4 pb-4 border-t-2 border-mc-grass bg-mc-black animate-slide-up">
          <div className="flex flex-col gap-2 pt-3">
            {links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2 font-pixel text-xs text-mc-textPrimary px-3 py-2 mc-block-border transition-all
                  ${isActive(href) ? 'bg-mc-stone shadow-mc-glow' : 'hover:bg-mc-stone'}`}
              >
                <Icon className="w-4 h-4" /> {label}
              </Link>
            ))}
            {user ? (
              <button
                onClick={() => { logout(); setMobileOpen(false); }}
                className="mc-btn mc-btn-red flex items-center gap-2 !text-xs"
              >
                <LogOut className="w-4 h-4" /> Logout ({user.username})
              </button>
            ) : (
              <div className="flex gap-2 pt-2">
                <Link href="/login" onClick={() => setMobileOpen(false)} className="mc-btn flex-1 text-center">Login</Link>
                <Link href="/register" onClick={() => setMobileOpen(false)} className="mc-btn mc-btn-gold flex-1 text-center">Register</Link>
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
