import * as THREE from 'three';

/** 頭の横に出る、気持ちの印。 */
export type Mark = 'note' | 'shine' | 'anger' | 'gloom' | 'bang' | 'dots';

/** 大きさと、ゆれ・上る速さ。 */
export const MARKS: Record<
  Mark,
  { size: number; swing: number; rise: number }
> = {
  note: { size: 0.44, swing: 0.3, rise: 0.22 },
  shine: { size: 0.42, swing: 0.2, rise: 0 },
  anger: { size: 0.46, swing: 0.08, rise: 0 },
  gloom: { size: 0.5, swing: 0, rise: -0.08 },
  bang: { size: 0.52, swing: 0.06, rise: 0 },
  dots: { size: 0.5, swing: 0, rise: 0 },
};

const N = 128;

const DRAW: Record<Mark, (g: CanvasRenderingContext2D) => void> = {
  note(g) {
    g.beginPath();
    g.ellipse(38, 94, 17, 13, -0.3, 0, 7);
    g.ellipse(88, 82, 17, 13, -0.3, 0, 7);
    g.moveTo(54, 92);
    g.lineTo(54, 30);
    g.lineTo(104, 18);
    g.lineTo(104, 80);
    g.lineTo(94, 80);
    g.lineTo(94, 42);
    g.lineTo(64, 49);
    g.lineTo(64, 92);
    g.closePath();
    paint(g, '#ff8a1f');
  },
  shine(g) {
    for (const [x, y, r] of [
      [54, 70, 44],
      [100, 30, 22],
    ]) {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        const q = i % 2 ? r * 0.28 : r;
        g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
      }
      g.closePath();
      paint(g, '#ffd21f');
    }
  },
  anger(g) {
    // 四つのかどが向き合う、青筋
    for (let i = 0; i < 4; i++) {
      g.save();
      g.translate(64, 64);
      g.rotate((i * Math.PI) / 2 + 0.2);
      g.beginPath();
      g.moveTo(10, 46);
      g.quadraticCurveTo(12, 12, 46, 10);
      g.restore();
      g.lineCap = 'round';
      g.lineWidth = 25;
      g.strokeStyle = '#fff';
      g.stroke();
      g.lineWidth = 14;
      g.strokeStyle = '#e8262f';
      g.stroke();
    }
  },
  gloom(g) {
    // どんより、たれる線
    g.lineCap = 'round';
    for (const [i, len] of [54, 84, 66, 40].entries()) {
      const x = 28 + i * 24;
      for (const [w, c] of [
        [17, '#fff'],
        [9, '#3f6fd0'],
      ] as const) {
        g.lineWidth = w;
        g.strokeStyle = c;
        g.beginPath();
        g.moveTo(x, 18);
        g.lineTo(x, 18 + len);
        g.stroke();
      }
    }
  },
  bang(g) {
    for (const [x, tilt] of [
      [44, -0.16],
      [84, 0.16],
    ]) {
      g.save();
      g.translate(x, 64);
      g.rotate(tilt);
      g.beginPath();
      g.moveTo(-14, -50);
      g.lineTo(14, -50);
      g.lineTo(7, 14);
      g.lineTo(-7, 14);
      g.closePath();
      g.moveTo(10, 36);
      g.arc(0, 36, 10, 0, 7);
      paint(g, '#e8262f');
      g.restore();
    }
  },
  dots(g) {
    g.beginPath();
    g.roundRect(8, 34, 112, 60, 30);
    g.fillStyle = '#fff';
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = '#1d2b57';
    g.stroke();
    g.fillStyle = '#1d2b57';
    for (const x of [38, 64, 90]) {
      g.beginPath();
      g.arc(x, 64, 8, 0, 7);
      g.fill();
    }
  },
};

/** 白いふちを付けて塗る。 */
function paint(g: CanvasRenderingContext2D, color: string): void {
  g.lineJoin = 'round';
  g.lineWidth = 12;
  g.strokeStyle = '#fff';
  g.stroke();
  g.fillStyle = color;
  g.fill();
}

const made = new Map<Mark, THREE.CanvasTexture>();

export function markTexture(m: Mark): THREE.CanvasTexture {
  let t = made.get(m);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    DRAW[m](c.getContext('2d')!);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    made.set(m, t);
  }
  return t;
}
