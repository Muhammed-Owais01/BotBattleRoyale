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
          base: '#07071a',
          navy: '#0d1b2a',
          panel: '#111133',
          deep: '#0a0e27',
          muted: '#5566aa',
          cyan: '#00e5ff',
          cyanDark: '#008899',
          purple: '#cc44ff',
          purpleDark: '#7722aa',
          pink: '#ff66b2',
          green: '#00ff88',
          gold: '#FFD700',
          goldDark: '#b8860b',
          red: '#ff3355',
          dirt: '#8B4513',
          textPrimary: '#e0e8ff',
          textMuted: '#6677aa',
          border: '#1a2a4a',
        },
      },
      fontFamily: {
        pixel: ['"Press Start 2P"', 'monospace'],
        mono: ['"VT323"', '"Courier New"', 'monospace'],
      },
      boxShadow: {
        'sw-raised': '0 0 12px rgba(0,229,255,0.15), 0 2px 8px rgba(0,0,0,0.5)',
        'sw-inset': 'inset 0 0 12px rgba(0,229,255,0.08)',
        'sw-glow': '0 0 0 1px #00e5ff, 0 0 12px #00e5ff44',
        'sw-glow-purple': '0 0 0 1px #cc44ff, 0 0 12px #cc44ff44',
        'sw-glow-gold': '0 0 0 1px #FFD700, 0 0 12px #FFD70044',
        'sw-red': '0 0 0 1px #ff3355, 0 0 12px #ff335544',
      },
      animation: {
        'pulse-glow': 'pulseGlow 2s ease-in-out infinite',
        'float': 'float 3s ease-in-out infinite',
        'slide-up': 'slideUp 0.3s ease-out',
        'fade-in': 'fadeIn 0.4s ease-out',
      },
      keyframes: {
        pulseGlow: {
          '0%, 100%': { boxShadow: '0 0 20px rgba(0,229,255,0.2)' },
          '50%': { boxShadow: '0 0 40px rgba(0,229,255,0.5)' },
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
