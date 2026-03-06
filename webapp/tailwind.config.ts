import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    borderRadius: {
      none: '0',
      DEFAULT: '0',
      sm: '0',
      md: '0',
      lg: '0',
      xl: '0',
      full: '0',
    },
    extend: {
      colors: {
        mc: {
          black: '#1a1a1a',
          stone: '#3b3b3b',
          cobble: '#4a4a4a',
          cobbleLight: '#7a7a7a',
          grass: '#5b9e2e',
          grassLight: '#7dc142',
          dirt: '#8B4513',
          gold: '#FFD700',
          goldDark: '#b8860b',
          redstone: '#c0392b',
          sky: '#87CEEB',
          textPrimary: '#f5f5f5',
          textMuted: '#aaaaaa',
          border: '#555555',
        },
      },
      fontFamily: {
        pixel: ['"Press Start 2P"', 'monospace'],
        mono: ['"VT323"', '"Courier New"', 'monospace'],
      },
      boxShadow: {
        'mc-raised': '3px 3px 0 #1a1a1a, inset 1px 1px 0 #888, inset -1px -1px 0 #333',
        'mc-inset': 'inset 2px 2px 0 #333, inset -2px -2px 0 #888',
        'mc-glow': '0 0 0 2px #FFD700, 0 0 10px #FFD70066',
        'mc-red': '0 0 0 2px #c0392b, 0 0 10px #c0392b66',
      },
      animation: {
        'pulse-glow': 'pulseGlow 2s ease-in-out infinite',
        'float': 'float 3s ease-in-out infinite',
        'slide-up': 'slideUp 0.3s ease-out',
        'fade-in': 'fadeIn 0.4s ease-out',
      },
      keyframes: {
        pulseGlow: {
          '0%, 100%': { boxShadow: '0 0 20px rgba(91, 158, 46, 0.3)' },
          '50%': { boxShadow: '0 0 40px rgba(91, 158, 46, 0.6)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-8px)' },
        },
        slideUp: {
          from: { opacity: '0', transform: 'translateY(20px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        fadeIn: {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
      },
    },
  },
  plugins: [],
};

export default config;
