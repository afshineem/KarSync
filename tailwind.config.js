/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#0284c7',
          hover: '#0369a1',
          50: '#f0f9ff',
          100: '#e0f2fe',
          200: '#bae6fd',
          300: '#7dd3fc',
          400: '#38bdf8',
          500: '#0284c7',
          600: '#0369a1',
          700: '#075985',
          800: '#0c4a6e',
          900: '#082f49',
        },
        workshop: {
          dark: '#0f172a',
          card: '#1e293b',
          amber: '#f59e0b',
          emerald: '#10b981',
          rose: '#f43f5e'
        }
      },
      spacing: {
        '4.5': '1.125rem',
        '5.5': '1.375rem',
        '6.5': '1.625rem',
      },
      boxShadow: {
        '2xs': '0 1px 1px 0 rgb(0 0 0 / 0.04)',
        'xs': '0 1px 2px 0 rgb(0 0 0 / 0.05)',
      },
      backdropBlur: {
        'xs': '2px',
      },
      zIndex: {
        '35': '35',
        '45': '45',
        '60': '60',
      },
      fontFamily: {
        sans: ['"Noto Sans Arabic"', '"Exo 2"', 'Vazirmatn', 'Inter', 'system-ui', 'sans-serif'],
        kurdish: ['"Noto Sans Arabic"', '"Exo 2"', 'Vazirmatn', 'Raza', 'Tahoma', 'sans-serif'],
        persian: ['"Noto Sans Arabic"', '"Exo 2"', 'Vazirmatn', 'Shabnam', 'Tahoma', 'sans-serif'],
        english: ['"Exo 2"', 'Inter', '"Noto Sans Arabic"', 'system-ui', 'sans-serif'],
        mono: ['"Exo 2"', '"Noto Sans Arabic"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      }
    },
  },
  plugins: [],
}
