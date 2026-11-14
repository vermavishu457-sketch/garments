import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

/**
 * Design tokens — "premium industrial-textile".
 *   ink    deep charcoal / ink (text, dark sections)
 *   paper  warm off-white (page background)
 *   brand  ONE bold accent (madder / vermilion). Change it in app/globals.css (--brand*).
 *
 * Colours are RGB channel triplets in CSS variables so opacity modifiers work
 * (`bg-brand/10`) and the palette can be re-themed without touching components.
 */
const rgb = (name: string) => `rgb(var(${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ['class'],
  // `.container` is defined in app/globals.css (fluid width + fluid gutters, max 1440px).
  corePlugins: { container: false },
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
    './emails/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: rgb('--ink-900'),
          950: rgb('--ink-950'),
          900: rgb('--ink-900'),
          800: rgb('--ink-800'),
          700: rgb('--ink-700'),
          600: rgb('--ink-600'),
          500: rgb('--ink-500'),
          400: rgb('--ink-400'),
          300: rgb('--ink-300'),
          200: rgb('--ink-200'),
        },
        paper: {
          DEFAULT: rgb('--paper'),
          50: rgb('--paper-50'),
          100: rgb('--paper'),
          200: rgb('--paper-200'),
          300: rgb('--paper-300'),
        },
        brand: {
          DEFAULT: rgb('--brand'),
          strong: rgb('--brand-strong'), // AA on paper for text / links
          soft: rgb('--brand-soft'),
          foreground: rgb('--brand-foreground'),
        },
        success: rgb('--success'),
        warning: rgb('--warning'),
        // shadcn/ui semantic tokens
        border: rgb('--border'),
        input: rgb('--input'),
        ring: rgb('--ring'),
        background: rgb('--background'),
        foreground: rgb('--foreground'),
        primary: { DEFAULT: rgb('--primary'), foreground: rgb('--primary-foreground') },
        secondary: { DEFAULT: rgb('--secondary'), foreground: rgb('--secondary-foreground') },
        destructive: { DEFAULT: rgb('--destructive'), foreground: rgb('--destructive-foreground') },
        muted: { DEFAULT: rgb('--muted'), foreground: rgb('--muted-foreground') },
        accent: { DEFAULT: rgb('--accent'), foreground: rgb('--accent-foreground') },
        popover: { DEFAULT: rgb('--popover'), foreground: rgb('--popover-foreground') },
        card: { DEFAULT: rgb('--card'), foreground: rgb('--card-foreground') },
      },
      fontFamily: {
        sans: ['"Rupee Sign"', 'var(--font-sans)', 'var(--font-deva)', 'system-ui', 'sans-serif'],
        display: ['"Rupee Sign"', 'var(--font-display)', 'var(--font-deva)', 'Georgia', 'serif'],
        deva: ['var(--font-deva)', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      fontSize: {
        // fluid editorial scale
        'display-2xl': ['clamp(3rem, 7.2vw, 7.5rem)', { lineHeight: '0.95', letterSpacing: '-0.035em' }],
        'display-xl': ['clamp(2.6rem, 5.6vw, 5.5rem)', { lineHeight: '0.98', letterSpacing: '-0.03em' }],
        'display-lg': ['clamp(2.1rem, 4.2vw, 4rem)', { lineHeight: '1.02', letterSpacing: '-0.025em' }],
        'display-md': ['clamp(1.7rem, 3vw, 2.75rem)', { lineHeight: '1.08', letterSpacing: '-0.02em' }],
        'display-sm': ['clamp(1.35rem, 2vw, 1.875rem)', { lineHeight: '1.15', letterSpacing: '-0.015em' }],
        eyebrow: ['0.75rem', { lineHeight: '1', letterSpacing: '0.18em' }],
      },
      spacing: {
        section: 'clamp(4rem, 9vw, 9rem)',
        'section-sm': 'clamp(2.5rem, 5vw, 5rem)',
        header: 'var(--header-h)',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
        xl: 'calc(var(--radius) + 6px)',
        '2xl': 'calc(var(--radius) + 14px)',
      },
      boxShadow: {
        soft: '0 1px 2px rgb(20 22 26 / 0.04), 0 8px 24px -12px rgb(20 22 26 / 0.12)',
        lift: '0 2px 4px rgb(20 22 26 / 0.05), 0 24px 48px -20px rgb(20 22 26 / 0.28)',
        inset: 'inset 0 0 0 1px rgb(20 22 26 / 0.08)',
      },
      keyframes: {
        'accordion-down': { from: { height: '0' }, to: { height: 'var(--radix-accordion-content-height)' } },
        'accordion-up': { from: { height: 'var(--radix-accordion-content-height)' }, to: { height: '0' } },
        marquee: { from: { transform: 'translate3d(0,0,0)' }, to: { transform: 'translate3d(-50%,0,0)' } },
        'fade-up': {
          from: { opacity: '0', transform: 'translate3d(0,16px,0)' },
          to: { opacity: '1', transform: 'translate3d(0,0,0)' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        marquee: 'marquee var(--marquee-duration, 40s) linear infinite',
        'fade-up': 'fade-up 0.5s cubic-bezier(0.22, 1, 0.36, 1) both',
      },
      transitionTimingFunction: {
        'out-expo': 'cubic-bezier(0.16, 1, 0.3, 1)',
        'out-quart': 'cubic-bezier(0.25, 1, 0.5, 1)',
      },
    },
  },
  plugins: [animate],
};

export default config;
