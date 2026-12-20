/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        cream: {
          50: '#fdfbf6',
          100: '#faf6ec',
          200: '#f3ecdb',
          300: '#e8dec4',
          400: '#d9cba7',
        },
        leaf: {
          50: '#f2f6ef',
          100: '#e0eadb',
          200: '#c2d6b9',
          300: '#9bbb8f',
          400: '#74a068',
          500: '#548449',
          600: '#416b3a',
          700: '#33552f',
          800: '#294327',
          900: '#1d311c',
        },
        ink: {
          DEFAULT: '#2a2722',
          soft: '#5b564c',
          faint: '#8a8475',
        },
        saffron: {
          100: '#fbefd0',
          200: '#f5dc9d',
          500: '#c98a1b',
          700: '#8a5b0c',
        },
        clay: {
          100: '#f8e4d9',
          500: '#b8643a',
          600: '#9c502b',
        },
      },
      fontFamily: {
        display: ['Fraunces', 'Georgia', 'Cambria', 'serif'],
        sans: [
          '"Plus Jakarta Sans"',
          'Inter',
          'system-ui',
          '-apple-system',
          '"Segoe UI"',
          'Roboto',
          '"Noto Sans Tamil"',
          '"Noto Sans Devanagari"',
          '"Noto Sans Telugu"',
          '"Noto Sans Malayalam"',
          'sans-serif',
        ],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(42,39,34,0.04), 0 8px 24px -8px rgba(42,39,34,0.10)',
        lift: '0 2px 4px rgba(42,39,34,0.05), 0 18px 40px -12px rgba(65,107,58,0.25)',
      },
      keyframes: {
        'ring-out': {
          '0%': { transform: 'scale(1)', opacity: '0.45' },
          '100%': { transform: 'scale(1.9)', opacity: '0' },
        },
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        blink: {
          '0%,100%': { opacity: '1' },
          '50%': { opacity: '0.25' },
        },
      },
      animation: {
        'ring-out': 'ring-out 2.2s ease-out infinite',
        'ring-out-slow': 'ring-out 2.2s ease-out 1.1s infinite',
        'fade-up': 'fade-up 0.5s ease-out both',
        blink: 'blink 1.2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
