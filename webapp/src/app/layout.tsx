import type { Metadata } from 'next';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/components/AuthProvider';
import Navbar from '@/components/Navbar';
import TournamentLiveModal from '@/components/TournamentLiveModal';
import CompetitionBanner from '@/components/CompetitionBanner';
import { CompetitionStatusProvider } from '@/components/CompetitionStatusProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'Bot Battle Royale',
  description: 'Code your bot, enter the arena, and battle for supremacy!',
};

import CompetitionGuard from '@/components/CompetitionGuard';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=VT323:wght@400&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-mono antialiased text-mc-textPrimary">
        <AuthProvider>
          <CompetitionStatusProvider>
            <CompetitionGuard>
              <Navbar />
              <CompetitionBanner />
              <main className="relative z-10">{children}</main>
              <TournamentLiveModal />
            </CompetitionGuard>
          </CompetitionStatusProvider>
        </AuthProvider>
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: '#2d2d2d',
              color: '#f5f5f5',
              fontFamily: '"Press Start 2P", monospace',
              fontSize: '0.6rem',
              border: '3px solid',
              borderColor: '#888 #333 #333 #888',
              borderRadius: '0',
              boxShadow: '0 0 0 2px #FFD700, 0 0 10px #FFD70044',
              padding: '12px 16px',
              maxWidth: '320px',
            },
            success: { iconTheme: { primary: '#5b9e2e', secondary: '#f5f5f5' } },
            error: { iconTheme: { primary: '#c0392b', secondary: '#f5f5f5' } },
          }}
        />
      </body>
    </html>
  );
}
