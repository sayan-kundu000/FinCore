import type { Config } from 'tailwindcss';
import path from 'node:path';

const config: Config = {
  content: [path.join(__dirname, 'src/**/*.{js,ts,jsx,tsx,mdx}')],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef6ff',
          100: '#d9ebff',
          500: '#1d6feb',
          600: '#1456c4',
          700: '#10439c',
          900: '#0b2559',
        },
      },
    },
  },
  plugins: [],
};

export default config;
