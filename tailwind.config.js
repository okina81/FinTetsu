/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    screens: {
      xs: '400px',
      sm: '640px',
      md: '768px',
      lg: '1024px',
      xl: '1280px',
      short: { raw: '(max-height: 480px)' }, // スマホの横向き
    },
    extend: {
      colors: {
        ink: '#1d2b57', // 文字
        'ink-soft': '#5d678c', // 補足文字
        frame: '#2f6fe0', // ウィンドウの青枠（明）
        'frame-dark': '#1f4fb0',
        paper: '#fff8e3', // 地
        'paper-2': '#f3e6bf',
        gold: '#ffc62b',
        plus: '#1d6fe0', // 青マス・黒字
        minus: '#d3222f', // 赤マス・赤字
        card: '#f2b300', // カードマス
        good: '#23924a',
      },
      fontFamily: {
        display: ['"Mochiy Pop One"', 'sans-serif'],
        sans: ['"M PLUS Rounded 1c"', 'sans-serif'],
      },
      keyframes: {
        cursorNudge: {
          '0%,100%': { transform: 'translateX(0)' },
          '50%': { transform: 'translateX(3px)' },
        },
        popIn: {
          '0%': { transform: 'scale(0.7)', opacity: '0' },
          '70%': { transform: 'scale(1.05)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(16px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        bob: {
          '0%,100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
        shake: {
          '0%,100%': { transform: 'translateX(0) rotate(0)' },
          '25%': { transform: 'translateX(-5px) rotate(-3deg)' },
          '75%': { transform: 'translateX(5px) rotate(3deg)' },
        },
        shiver: {
          '0%,100%': { transform: 'translateX(0)' },
          '50%': { transform: 'translateX(2px) rotate(1deg)' },
        },
        stamp: {
          '0%': { transform: 'scale(2.2)', opacity: '0' },
          '60%': { transform: 'scale(0.94)', opacity: '1' },
          '100%': { transform: 'scale(1)' },
        },
        reel: {
          '0%': { transform: 'translateY(-83%)' },
          '100%': { transform: 'translateY(-50%)' },
        },
        barDown: { '0%': { transform: 'translateY(-100%)' } },
        barUp: { '0%': { transform: 'translateY(100%)' } },
        paperSpin: {
          '0%': { transform: 'scale(0.05) rotate(-1080deg)', opacity: '0' },
          '100%': { transform: 'scale(1) rotate(0)', opacity: '1' },
        },
        diceTumble: {
          '0%': { transform: 'rotateX(0deg) rotateY(0deg) rotateZ(0deg)' },
          '100%': {
            transform: 'rotateX(720deg) rotateY(1080deg) rotateZ(360deg)',
          },
        },
        confettiFall: {
          '0%': { transform: 'translateY(-10vh) rotate(0deg)', opacity: '1' },
          '100%': {
            transform: 'translateY(110vh) rotate(540deg)',
            opacity: '0.9',
          },
        },
        // 手番の切り替わり：左から走り込んで右へ抜ける
        bannerRun: {
          '0%': { transform: 'translateX(-110%)' },
          '22%,74%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(110%)' },
        },
      },
      animation: {
        'pop-in': 'popIn 0.32s cubic-bezier(0.34,1.56,0.64,1)',
        'slide-up': 'slideUp 0.2s ease-out',
        bob: 'bob 2.4s ease-in-out infinite',
        shiver: 'shiver 0.14s linear infinite',
        stamp: 'stamp 0.42s cubic-bezier(0.3,0.8,0.4,1)',
        reel: 'reel 0.075s linear',
        'bar-down': 'barDown 0.35s ease-out',
        'bar-up': 'barUp 0.35s ease-out',
        'paper-spin': 'paperSpin 0.8s cubic-bezier(0.2,0.7,0.3,1)',
        shake: 'shake 0.4s ease-in-out infinite',
        'dice-tumble': 'diceTumble 0.6s linear infinite',
        'confetti-fall': 'confettiFall linear forwards',
        'banner-run': 'bannerRun 1.4s cubic-bezier(0.3,0.8,0.4,1) forwards',
      },
    },
  },
  plugins: [],
};
