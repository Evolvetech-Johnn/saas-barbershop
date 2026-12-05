import type { Config } from 'tailwindcss'

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: '#0F0F23',
        card: '#1B1B30',
        primary: '#1E1B4B',
        accent: {
          DEFAULT: '#CA8A04',
          hover: '#A16207', // Adding hover to match standard tailwind variants
        },
        foreground: '#F8FAFC',
        'muted-foreground': '#94A3B8',
        border: {
          DEFAULT: '#4338CA',
          subtle: 'var(--border-subtle)',
          strong: 'var(--border-strong)',
        },
        // escalas neutras usadas nas telas (sem elas as classes não geram CSS)
        base: {
          600: '#4a4a4a', 700: '#333333', 750: '#2b2b2b', 800: '#242424',
          900: '#1a1a1a', 950: '#111111',
        },
        support: {
          100: '#f5f5f5', 200: '#e5e5e5', 300: '#c4c4c4', 400: '#9a9a9a', 600: '#6b6b6b',
        },
        destructive: '#EF4444',
        
        // Preserving non-related tokens
        surface: {
          1: 'var(--surface-1)',
          2: 'var(--surface-2)',
          raised: 'var(--surface-raised)',
        },
        text: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
        },
        status: {
          success: 'var(--success)',
          warning: 'var(--warning)',
          danger: 'var(--danger)',
        },
        ring: 'var(--focus-ring)',
      },
      fontFamily: {
        heading: ['Playfair Display', 'serif'],
        sans: ['Inter', 'sans-serif'],
      },
      borderRadius: {
        'sm': '8px',
        'md': '10px',
        'lg': '12px',
        'xl': '14px',
      }
    },
  },
  plugins: [],
} satisfies Config
