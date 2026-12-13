/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { 900: '#101010', 800: '#181818', 700: '#292929', 600: '#404040', 500: '#525252' },
        primary: { DEFAULT: '#DC2626', hover: '#B91C1C', light: '#FEF2F2' },
        accent: { DEFAULT: '#DC2626', hover: '#B91C1C', light: '#FEF2F2' },
        warning: { DEFAULT: '#B45309', light: '#FFFBEB' },
        danger: { DEFAULT: '#B91C1C', light: '#FEF2F2' },
        surface: { DEFAULT: '#FFFFFF', secondary: '#F4F4F4', tertiary: '#EAEAEA' },
        border: { DEFAULT: '#D4D4D4', dark: '#737373' },
        text: { primary: '#101010', secondary: '#525252', tertiary: '#737373' },
        gray: { 50: '#F9FAFB', 100: '#F4F4F4', 200: '#E5E5E5', 300: '#D4D4D4', 400: '#A3A3A3', 500: '#737373', 600: '#525252', 700: '#404040', 800: '#292929', 900: '#101010', 950: '#080808' },
        slate: { 50: '#F8FAFC', 100: '#F1F5F9', 200: '#E2E8F0', 300: '#CBD5E1', 400: '#94A3B8', 500: '#64748B', 600: '#475569', 700: '#334155', 800: '#1E293B', 900: '#0F172A', 950: '#020617' },
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'system-ui', 'sans-serif'],
        display: ['Syne', 'sans-serif'],
        headline: ['Syne', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}
