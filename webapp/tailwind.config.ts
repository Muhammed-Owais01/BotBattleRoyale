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
        sw: {
          bgDeep: '#07071a',
          bgPanel: '#0d0d2b',
          nodeTop: '#0d0d2b',
          nodeBottom: '#12123a',
          nodeLocked: '#07071a',
          cyan: '#00e5ff',
          purple: '#cc44ff',
          gold: '#FFD700',
          red: '#ff5f73',
          dim: '#2a3a4a',
          textMuted: '#98a9ba',
        },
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
        'sw-node': '0 0 8px #00e5ff88, 0 0 20px #00e5ff33, inset 0 0 8px #00e5ff11',
        'sw-node-hover': '0 0 12px #ffffff88, 0 0 24px #ffffff33',
        'sw-node-gold': '0 0 8px #FFD70088, 0 0 20px #FFD70033, inset 0 0 12px #FFD70011',
        'sw-tooltip': '0 0 8px #00e5ff88',
        'mc-raised': '3px 3px 0 #1a1a1a, inset 1px 1px 0 #888, inset -1px -1px 0 #333',
        'mc-inset': 'inset 2px 2px 0 #333, inset -2px -2px 0 #888',
        'mc-glow': '0 0 0 2px #FFD700, 0 0 10px #FFD70066',
        'mc-red': '0 0 0 2px #c0392b, 0 0 10px #c0392b66',
      },
      animation: {
        'sw-active-node': 'swActiveNodePulse 2s ease-in-out infinite',
        'sw-unlock-ring': 'swUnlockRing 400ms ease-out forwards',
        'sw-unlock-flash': 'swUnlockFlash 300ms ease-out',
        'sw-line-unlock': 'swLineUnlock 500ms ease-out',
        'pulse-glow': 'pulseGlow 2s ease-in-out infinite',
        'float': 'float 3s ease-in-out infinite',
        'slide-up': 'slideUp 0.3s ease-out',
        'fade-in': 'fadeIn 0.4s ease-out',
      },
      keyframes: {
        swActiveNodePulse: {
          '0%, 100%': { boxShadow: '0 0 8px #FFD70088, 0 0 20px #FFD70033' },
          '50%': { boxShadow: '0 0 16px #FFD700cc, 0 0 40px #FFD70066' },
        },
        swUnlockRing: {
          '0%': { transform: 'scale(1)', opacity: '0.8' },
          '100%': { transform: 'scale(2.5)', opacity: '0' },
        },
        swUnlockFlash: {
          '0%': { borderColor: '#ffffff' },
          '100%': { borderColor: '#FFD700' },
        },
        swLineUnlock: {
          '0%': { stroke: '#2a3a4a', strokeDasharray: '4 4' },
          '100%': { stroke: '#00e5ffaa', strokeDasharray: '0' },
        },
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
