'use client';

import { useState, useEffect, ReactNode } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { usePathname, useRouter } from 'next/navigation';
import { useCompetitionStatus } from '@/components/CompetitionStatusProvider';

export default function CompetitionGuard({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { status } = useCompetitionStatus();
  const pathname = usePathname();
  const router = useRouter();
  const competitionActive = status?.active ?? null;
  const submissionsLocked = status?.submissions_locked === true;

  useEffect(() => {
    if (loading || competitionActive === null) return;

    const isPublicPage = ['/', '/login', '/register', '/rules'].includes(pathname);
    const isCharacterSelection = pathname === '/character-selection';
    const isPlaygroundPage = pathname === '/playground';
    const isAdminPage = pathname.startsWith('/admin');

    // If user is missing and trying to access a protected page
    if (!user && !isPublicPage) {
      router.replace('/login');
      return;
    }

    // Hard lock routing: when submissions are locked, keep participants on Playground.
    if (competitionActive && submissionsLocked && user && !user.is_admin) {
      if (!isPlaygroundPage && !isAdminPage) {
        router.replace('/playground');
        return;
      }
    }

    // If competition hasn't started and user is logged in
    if (!competitionActive && user && !user.is_admin) {
      if (!isCharacterSelection && !isPublicPage && !isAdminPage) {
        router.replace('/character-selection');
      }
    }
  }, [user, loading, competitionActive, submissionsLocked, pathname, router]);

  // Prevent flicker: if we are supposed to redirect, show nothing
  const isPublicPage = ['/', '/login', '/register', '/rules'].includes(pathname);
  const isCharacterSelection = pathname === '/character-selection';
  const isAdminPage = pathname.startsWith('/admin');
  
  // Authorized if: Competition is active OR user is admin OR it's a public/character page
  const isAuthorized = 
    competitionActive === true || 
    (user && user.is_admin) || 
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
