import { CITIES, NODES, NODE_BY_ID, ROUTES } from '@/game/mapData';
import type { BoardNode, SquareKind } from '@/game/types';

/** 特別なマス（奥に建物が建つ）。 */
export const SPECIAL: readonly SquareKind[] = [
  'airport',
  'spa',
  'shop',
  'lottery',
];

/** マスのわきの、ものを置く場所（単位はマス）。 */
export type Nook = { col: number; row: number };

/** 四角どうしが重なる深さ（重ならなければ 0）。 */
const lap = (
  c: number,
  r: number,
  half: number,
  x: number,
  y: number,
  hx: number,
  hy: number,
) =>
  Math.max(0, half + hx - Math.abs(c - x)) *
  Math.max(0, half + hy - Math.abs(r - y));

/** 富士山の裾野。 */
const FUJI = { x: 37, y: 41.1, r: 0.6 };

const SQUARES = NODES.filter((n) => n.kind !== 'station');
const RAILS = ROUTES.map(({ from, to }) => {
  const [a, b] = [NODE_BY_ID[from], NODE_BY_ID[to]];
  const flat = a.row === b.row;
  return {
    x: (a.col + b.col) / 2,
    y: (a.row + b.row) / 2,
    hx: flat ? 0.5 : 0.2,
    hy: flat ? 0.2 : 0.5,
  };
});

/** 駅の施設（ホーム・駅舎・店・名札）や線路、ほかのマスとどれだけぶつかるか。 */
function crowd(c: number, r: number, half: number): number {
  let n = lap(c, r, half, FUJI.x, FUJI.y, FUJI.r, FUJI.r) * 3;
  for (const s of CITIES) {
    if (Math.abs(s.x - c) > 2 || Math.abs(s.y - r) > 2) continue;
    n +=
      lap(c, r, half, s.x, s.y, 0.38, 0.38) * 2 +
      lap(c, r, half, s.x - 0.49, s.y - 0.52, 0.3, 0.17) * 3 +
      lap(c, r, half, s.x + 0.51, s.y - 0.49, 0.26, 0.24) * 3 +
      lap(c, r, half, s.x, s.y + 0.56, 0.4, 0.14) * 0.5;
  }
  for (const s of SQUARES) n += lap(c, r, half, s.col, s.row, 0.24, 0.24) * 2;
  for (const t of RAILS) n += lap(c, r, half, t.x, t.y, t.hx, t.hy) * 4;
  return n;
}

export type SpecialSpot = {
  node: BoardNode;
  at: Nook;
  /** まわりが広ければ、建物を少し大きくする。 */
  scale: number;
};
export type PlainSpot = { node: BoardNode; main: Nook; side: Nook | null };

/** 建物と小物の置き場所を、駅舎や店とぶつからないように決める。 */
export function planSquares(): { special: SpecialSpot[]; plain: PlainSpot[] } {
  const special: SpecialSpot[] = [];
  const plain: PlainSpot[] = [];
  const free = (c: number, r: number, d: number) =>
    special.every(({ at }) => Math.hypot(at.col - c, at.row - r) > d);
  for (const node of SQUARES) {
    if (!SPECIAL.includes(node.kind as SquareKind)) continue;
    // 奥に線路がなければ真うしろ、あれば左奥・右奥。だめなら手前
    const tries: [number, number, number][] = [];
    for (const dr of [-0.62, -0.5, -0.74])
      for (const dc of [0, -0.12, 0.12, -0.25, 0.25, -0.5, 0.5])
        tries.push([dc, dr, Math.abs(dc) * 0.02 + Math.abs(dr + 0.62) * 0.02]);
    for (const dc of [-0.58, 0.58, -0.66, 0.66])
      for (const dr of [-0.5, -0.42, -0.34])
        tries.push([dc, dr, Math.abs(dc) * 0.02 + (dr + 0.62) * 0.05]);
    for (const dc of [-0.5, 0.5]) tries.push([dc, 0.5, 0.1]);
    let at: Nook = node;
    let min = Infinity;
    for (const [dc, dr, base] of tries) {
      const [c, r] = [node.col + dc, node.row + dr];
      const cost = base + crowd(c, r, 0.28) + (free(c, r, 0.62) ? 0 : 1);
      if (cost < min) [min, at] = [cost, { col: c, row: r }];
    }
    const roomy = crowd(at.col, at.row, 0.33) < 0.006;
    special.push({ node, at, scale: roomy ? 1.16 : 1 });
  }
  for (const node of SQUARES) {
    if (SPECIAL.includes(node.kind as SquareKind)) continue;
    const nooks = [
      [-1, -1, 0],
      [1, -1, 0.001],
      [-1, 1, 0.002],
      [1, 1, 0.003],
    ]
      .map(([sc, sr, base]) => {
        const at = { col: node.col + sc * 0.34, row: node.row + sr * 0.34 };
        const cost =
          base +
          crowd(at.col, at.row, 0.1) +
          (free(at.col, at.row, 0.36) ? 0 : 1);
        return { at, cost };
      })
      .sort((a, b) => a.cost - b.cost);
    plain.push({
      node,
      main: nooks[0].at,
      side: nooks[1].cost < 0.02 ? nooks[1].at : null,
    });
  }
  return { special, plain };
}
