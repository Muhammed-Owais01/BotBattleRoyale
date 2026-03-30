'use client';

import { useState, useEffect, ReactNode } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { usePathname, useRouter } from 'next/navigation';

export default function CompetitionGuard({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [competitionActive, setCompetitionActive] = useState<boolean | null>(null);

  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const res = await fetch('/api/competition/status');
        if (res.ok) {
          const data = await res.json();
          setCompetitionActive(data.active);
        }
      } catch {
        setCompetitionActive(false);
      }
    };
    fetchStatus();
  }, []);

  useEffect(() => {
    if (loading || competitionActive === null) return;

    const isPublicPage = ['/', '/login', '/register'].includes(pathname);
    const isCharacterSelection = pathname === '/character-selection';
    const isAdminPage = pathname.startsWith('/admin');

    // If user is missing and trying to access a protected page
    if (!user && !isPublicPage) {
      router.replace('/login');
      return;
    }

    // If competition hasn't started and user is logged in
    if (!competitionActive && user && !user.is_admin && !user.is_whitelisted) {
      if (!isCharacterSelection && !isPublicPage && !isAdminPage) {
        router.replace('/character-selection');
      }
    }
  }, [user, loading, competitionActive, pathname, router]);

  // Prevent flicker: if we are supposed to redirect, show nothing
  const isPublicPage = ['/', '/login', '/register'].includes(pathname);
  const isCharacterSelection = pathname === '/character-selection';
  const isAdminPage = pathname.startsWith('/admin');
  
  // Authorized if: Competition is active OR user is admin/whitelisted OR it's a public/character page
  const isAuthorized = 
    competitionActive === true || 
    (user && (user.is_admin || user.is_whitelisted)) || 
    isPublicPage || 
    isCharacterSelection ||
    isAdminPage;

  if (!loading && competitionActive !== null && !isAuthorized) {
    return (
      <div className="min-h-screen bg-mc-black flex items-center justify-center">
        <div className="font-pixel text-mc-gold animate-pulse">RE-ROUTING...</div>
      </div>
    );
  }

  return <>{children}</>;
}
