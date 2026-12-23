import type { DominoEntry } from '@/store/gameStore';
import { formatMan } from './format';

/** 結果カードに載せる内容。 */
export type ShareInfo = {
  title: string;
  rank: number;
  assets: number;
  won: boolean;
  log: DominoEntry[];
  selfId: string;
};

export type Mark = '👑' | '🟩' | '🟥' | '💥' | '⬜';

/**
 * 締め日 1 回を 1 文字で表す。
 *   💥 倒産 / 👑 入金が全社で 1 位 / 🟩 黒字 / 🟥 赤字 / ⬜ 動きなし
 */
export function markOf(d: DominoEntry, id: string): Mark {
  if (d.failed.includes(id)) return '💥';
  const got = d.income[id] ?? 0;
  const paid = d.paid[id] ?? 0;
  if (got <= 0 && paid <= 0) return '⬜';
  if (got > 0 && got >= Math.max(...Object.values(d.income))) return '👑';
  return got >= paid ? '🟩' : '🟥';
}

export const bestMult = (log: DominoEntry[], id: string): number =>
  log.reduce((m, d) => Math.max(m, d.mult[id] ?? 0), 0);

/** 貼り付けて見せられる短い文。 */
export function shareText(s: ShareInfo): string {
  const marks = s.log.map((d) => markOf(d, s.selfId)).join('');
  return [
    s.title,
    `${s.won ? '🏆 ' : ''}${s.rank}位 / 総資産 ${formatMan(s.assets)}`,
    `${marks} 最高倍率 ×${bestMult(s.log, s.selfId).toFixed(2)}`,
    '#フィン鉄',
  ].join('\n');
}

const W = 1200;
const H = 630;

const image = (src: string) =>
  new Promise<HTMLImageElement>((ok, ng) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = ng;
    i.src = src;
  });

/** 結果カードの画像（1200×630 の PNG）を描く。 */
export async function drawShareCard(s: ShareInfo): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const font = (px: number) => `${px}px "Mochiy Pop One", sans-serif`;
  // 書体は文字ごとに分けて配られるので、使う字を先に読みこんでおく
  await document.fonts.load(
    font(40),
    `${s.title}フィン鉄位総資産億万円ドミノ最高倍率倒×,.0123456789`,
  );
  const text = (
    t: string,
    x: number,
    y: number,
    px: number,
    fill: string,
    stroke = '',
  ) => {
    g.font = font(px);
    if (stroke) {
      g.lineJoin = 'round';
      g.lineWidth = px * 0.2;
      g.strokeStyle = stroke;
      g.strokeText(t, x, y);
    }
    g.fillStyle = fill;
    g.fillText(t, x, y);
  };

  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#2f8ff0');
  sky.addColorStop(1, '#8fd3ff');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.14)';
  for (let i = 0; i < 24; i++) {
    g.beginPath();
    g.moveTo(960, 330);
    g.arc(960, 330, 1200, (i * Math.PI) / 12, (i * Math.PI) / 12 + 0.13);
    g.fill();
  }
  g.fillStyle = '#fff8e3';
  g.strokeStyle = '#1f4fb0';
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(50, 150, 730, 420, 28);
  g.fill();
  g.stroke();

  text('フィン鉄', 50, 112, 78, '#d3222f', '#fff');
  text(s.title.replace('フィン鉄 ', ''), 420, 106, 34, '#fff', '#1d2b57');
  text(`${s.rank}位`, 90, 270, 92, s.won ? '#dd9500' : '#1d2b57');
  text('総資産', 330, 215, 28, '#5d678c');
  text(formatMan(s.assets), 330, 270, 52, '#1d6fe0');

  // 締め日ごとの成績を、ドミノの札で並べる
  const colors: Record<Mark, string> = {
    '👑': '#ffc62b',
    '🟩': '#37b36a',
    '🟥': '#e4525c',
    '💥': '#1d2b57',
    '⬜': '#d8d3c0',
  };
  const n = Math.max(1, s.log.length);
  const step = Math.min(96, 650 / n);
  s.log.forEach((d, i) => {
    const m = markOf(d, s.selfId);
    const x = 90 + i * step;
    g.fillStyle = colors[m];
    g.beginPath();
    g.roundRect(x, 325, step * 0.78, 120, 10);
    g.fill();
    const label = m === '💥' ? '倒' : m === '👑' ? '1' : '';
    if (label && step > 40)
      text(
        label,
        x + step * 0.39 - 17,
        400,
        34,
        m === '💥' ? '#fff' : '#7a4b00',
      );
  });
  text('ドミノ最高倍率', 90, 520, 30, '#5d678c');
  text(`×${bestMult(s.log, s.selfId).toFixed(2)}`, 330, 528, 56, '#dd9500');

  const boss = await image(`/img/boss0_${s.won ? 'happy' : 'normal'}.webp`);
  g.drawImage(boss, 770, 170, 420, 420);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
