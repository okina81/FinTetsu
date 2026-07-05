/**
 * 勝利演出の紙吹雪（実装タスク 4）。CSS アニメーションのみ・ライブラリ不使用。
 * 色付き矩形が画面上から舞い落ちる。ResultOverlay で人間が勝ったときだけ表示する。
 */

const CONFETTI_COLORS = [
  '#ffd44d',
  '#ff6fae',
  '#36d6c3',
  '#9b6dff',
  '#3dc6ff',
  '#5fd97a',
];

const PIECE_COUNT = 36;

/** 疑似乱数（毎回同じでも気にならない演出用途なのでシンプルな線形合同法）。 */
function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 999.7) * 10000;
  return x - Math.floor(x);
}

export function Confetti() {
  const pieces = Array.from({ length: PIECE_COUNT }, (_, i) => {
    const left = pseudoRandom(i * 3.1) * 100;
    const delay = pseudoRandom(i * 7.7) * 1.2;
    const duration = 2.2 + pseudoRandom(i * 5.3) * 1.6;
    const size = 6 + pseudoRandom(i * 2.9) * 6;
    const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    const rotate = pseudoRandom(i * 4.4) * 360;
    return { left, delay, duration, size, color, rotate, i };
  });

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] overflow-hidden"
    >
      {pieces.map((p) => (
        <span
          key={p.i}
          className="absolute top-0 animate-confetti-fall rounded-sm"
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size * 0.6,
            backgroundColor: p.color,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
            transform: `rotate(${p.rotate}deg)`,
          }}
        />
      ))}
    </div>
  );
}
