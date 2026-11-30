import type { Config } from 'tailwindcss';

// Normalize to POSIX forward slashes so Tailwind's fast-glob matches all source files on Windows and Linux.
const appRoot = __dirname.replace(/\\/g, '/');

const config: Config = {
  content: [`${appRoot}/src/**/*.{js,ts,jsx,tsx,mdx}`],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef6ff',
          100: '#d9ebff',
          200: '#b9dbff',
          400: '#4b93ff',
          500: '#1d6feb',
          600: '#1456c4',
          700: '#10439c',
          900: '#0b2559',
          950: '#071738',
        },
      },
      boxShadow: {
        card: '0 1px 2px 0 rgba(15, 23, 42, 0.04), 0 1px 3px 0 rgba(15, 23, 42, 0.06)',
        elevated: '0 10px 30px -10px rgba(15, 23, 42, 0.14)',
      },
    },
  },
  plugins: [],
};

export default config;
