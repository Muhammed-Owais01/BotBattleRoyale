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
  const competitionActive = status?.active === true;
  const submissionsLocked = status?.submissions_locked === true;

  useEffect(() => {
    if (loading) return;

    const isPublicPage = ['/', '/login', '/register'].includes(pathname);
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

    // If user is not whitelisted, keep them on character selection/public routes.
    if (user && !user.is_admin && !user.is_whitelisted) {
      if (!isCharacterSelection && !isPublicPage && !isAdminPage) {
        router.replace('/character-selection');
      }
    }
  }, [user, loading, competitionActive, submissionsLocked, pathname, router]);

  // Prevent flicker: if we are supposed to redirect, show nothing
  const isPublicPage = ['/', '/login', '/register'].includes(pathname);
  const isCharacterSelection = pathname === '/character-selection';
  const isAdminPage = pathname.startsWith('/admin');
  
  // Authorized if: user is admin/whitelisted OR it's a public/character page
  const isAuthorized = 
    (user && (user.is_admin || user.is_whitelisted)) || 
    isPublicPage || 
    isCharacterSelection ||
    isAdminPage;

  if (!loading && !isAuthorized) {
    return (
      <div className="min-h-screen bg-mc-black flex items-center justify-center">
        <div className="font-pixel text-mc-gold animate-pulse">RE-ROUTING...</div>
      </div>
    );
  }

  return <>{children}</>;
}
