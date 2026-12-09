/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#050816',
          900: '#0a0f1e',
          800: '#0B111E',
          700: '#131C2E',
          600: '#1B273E',
        },
        accent: {
          DEFAULT: '#007BFF',
          emerald: '#10B981',
          orange: '#F97316',
          rose: '#E11D48',
        },
        muted: '#64748B',
      },
    },
  },
  darkMode: 'class',
};
