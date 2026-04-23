/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50:  '#f0f4fa',
          100: '#d9e3f3',
          200: '#b3c7e7',
          300: '#7da0d3',
          400: '#4d7bbf',
          500: '#2c5fa8',
          600: '#1e4a8c',
          700: '#163872',
          800: '#10295a',
          900: '#0b1e42',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
