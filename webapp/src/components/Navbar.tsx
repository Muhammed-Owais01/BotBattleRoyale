'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from './AuthProvider';
import { Swords, Trophy, FlaskConical, Shield, LogOut, LayoutGrid } from 'lucide-react';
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
    <nav className="sticky top-0 z-50 bg-sw-base/90 backdrop-blur-sm border-b border-sw-cyan/30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 group">
            <Swords className="w-7 h-7 text-sw-cyan" />
            <span className="font-pixel text-lg text-sw-cyan sw-title-cyan hidden sm:block">
              Bot Battle Royale
            </span>
          </Link>

          {/* Desktop Links */}
          <div className="hidden md:flex items-center gap-1">
            {links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2 font-pixel text-xs px-3 py-2 border border-transparent transition-all
                  ${isActive(href)
                    ? 'text-sw-cyan border-sw-cyan/40 bg-sw-navy shadow-sw-glow'
                    : 'text-sw-textPrimary hover:text-sw-cyan hover:border-sw-border hover:bg-sw-navy'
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
                <span className="font-pixel text-xs text-sw-textMuted">
                  <span className="text-sw-green">{user.username}</span>
                  {user.is_admin && (
                    <span className="ml-2 text-xs px-1.5 py-0.5 bg-sw-deep border border-sw-gold/30 text-sw-gold font-pixel">
                      ADMIN
                    </span>
                  )}
                </span>
                <button onClick={logout} className="sw-btn sw-btn-red flex items-center gap-1.5 !text-xs !py-1 !px-3">
                  <LogOut className="w-4 h-4" /> Logout
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/login" className="sw-btn inline-block">Login</Link>
                <Link href="/register" className="sw-btn sw-btn-gold inline-block">Register</Link>
              </div>
            )}
          </div>

          {/* Mobile Toggle */}
          <button className="md:hidden text-sw-cyan hover:text-sw-purple" onClick={() => setMobileOpen(!mobileOpen)}>
            <LayoutGrid className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileOpen && (
        <div className="md:hidden px-4 pb-4 border-t border-sw-cyan/30 bg-sw-base/95 backdrop-blur-sm animate-slide-up">
          <div className="flex flex-col gap-2 pt-3">
            {links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2 font-pixel text-xs text-sw-textPrimary px-3 py-2 border border-sw-border transition-all
                  ${isActive(href) ? 'bg-sw-navy shadow-sw-glow text-sw-cyan' : 'hover:bg-sw-navy'}`}
              >
                <Icon className="w-4 h-4" /> {label}
              </Link>
            ))}
            {user ? (
              <button
                onClick={() => { logout(); setMobileOpen(false); }}
                className="sw-btn sw-btn-red flex items-center gap-2 !text-xs"
              >
                <LogOut className="w-4 h-4" /> Logout ({user.username})
              </button>
            ) : (
              <div className="flex gap-2 pt-2">
                <Link href="/login" onClick={() => setMobileOpen(false)} className="sw-btn flex-1 text-center">Login</Link>
                <Link href="/register" onClick={() => setMobileOpen(false)} className="sw-btn sw-btn-gold flex-1 text-center">Register</Link>
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
