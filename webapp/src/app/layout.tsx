import type { Metadata } from 'next';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/components/AuthProvider';
import Navbar from '@/components/Navbar';
import './globals.css';

export const metadata: Metadata = {
  title: 'Bot Battle Royale',
  description: 'Code your bot, enter the arena, and battle for supremacy!',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=VT323:wght@400&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-mono antialiased">
        <div id="sw-bg" aria-hidden="true">
          <div id="sw-horizon" />
        </div>
        <div id="sw-stars" aria-hidden="true" />
        <div id="sw-content" className="sw-scanlines relative z-10">
          <AuthProvider>
            <Navbar />
            <main>{children}</main>
          </AuthProvider>
        </div>
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: '#111133',
              color: '#e0e8ff',
              fontFamily: '"Press Start 2P", monospace',
              fontSize: '0.6rem',
              border: '1px solid #1a2a4a',
              borderRadius: '0',
              boxShadow: '0 0 12px rgba(0,229,255,0.15)',
              padding: '12px 16px',
              maxWidth: '320px',
            },
            success: { iconTheme: { primary: '#00ff88', secondary: '#07071a' } },
            error: { iconTheme: { primary: '#ff3355', secondary: '#07071a' } },
          }}
        />
      </body>
    </html>
  );
}
