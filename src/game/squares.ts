import { yearOf } from './calendar';
import { HAND_CARDS, drawHandCards, type HandCardId } from './handCards';
import { CITY_BY_ID, NODES, NODE_BY_ID } from './mapData';
import { graphDistance, neighborsOf } from './pathfind';

/** 特別なマス（空港・温泉・カード売り場・福引）と、ふつうのマスの出来事。 */

const UNIT = 100_000;
const round = (n: number): number => Math.max(1, Math.round(n / UNIT)) * UNIT;
/** 年が進むと、値段ももらえる額も上がる。 */
const scaleOf = (turn: number): number => 1 + 0.6 * (yearOf(turn) - 1);

// ---------------------------------------------------------------- 空港
export type Flight = {
  to: string;
  name: string;
  fare: number;
  /** 着いてから目的地までのマス数。 */
  left: number;
};
const AIRPORTS = NODES.filter((n) => n.kind === 'airport');
/** 一度に案内する便の数。 */
const FLIGHTS = 5;

/** 目的地に近い順の便。 */
export function flightsFrom(
  at: string,
  destination: string | null,
  turn: number,
): Flight[] {
  return AIRPORTS.filter((n) => n.id !== at)
    .map((n) => ({
      to: n.id,
      name: n.name ?? '空港',
      fare: round((300_000 + 15_000 * graphDistance(at, n.id)) * scaleOf(turn)),
      left: destination ? graphDistance(n.id, destination) : 0,
    }))
    .sort((a, b) => a.left - b.left)
    .slice(0, FLIGHTS);
}

// ---------------------------------------------------------------- 温泉
/** 湯上がりの商談でもらえる額。 */
export const spaBonus = (turn: number): number =>
  round(400_000 * scaleOf(turn));

// ---------------------------------------------------------------- カード売り場
export type Ware = { id: HandCardId; price: number };
const WARES = 5;

export const priceOf = (id: HandCardId, turn: number): number =>
  round(HAND_CARDS[id].price * scaleOf(turn));
/** 売るときの値段（買値の半分）。 */
export const sellPriceOf = (id: HandCardId, turn: number): number =>
  Math.round(priceOf(id, turn) / 2);

export const stockOf = (turn: number, rand: (i: number) => number): Ware[] =>
  drawHandCards(WARES, rand).map((id) => ({ id, price: priceOf(id, turn) }));

// ---------------------------------------------------------------- 福引
export type Prize = {
  rank: 1 | 2 | 3 | 4 | 5;
  name: string;
  cash: number;
  cards: HandCardId[];
};
/** 上から 1 等。当たる割合の合計は 1。 */
const ODDS = [0.05, 0.12, 0.23, 0.3, 0.3];
/** 3 回ひくときの値段。 */
export const lotteryPrice = (turn: number): number =>
  round(500_000 * scaleOf(turn));

export function drawPrize(
  turn: number,
  tries: number,
  rand: (i: number) => number,
): Prize {
  let rank = 5;
  for (let t = 0; t < tries; t++) {
    let r = rand(t);
    const k = ODDS.findIndex((o) => (r -= o) < 0);
    rank = Math.min(rank, (k < 0 ? 4 : k) + 1);
  }
  const cards = (n: number) => drawHandCards(n, (i) => rand(10 + i));
  const k = scaleOf(turn);
  switch (rank) {
    case 1:
      return {
        rank: 1,
        name: '特賞の金の列車',
        cash: round(6e6 * k),
        cards: [],
      };
    case 2:
      return { rank: 2, name: 'カード3枚セット', cash: 0, cards: cards(3) };
    case 3:
      return {
        rank: 3,
        name: '商店街の商品券',
        cash: round(1.5e6 * k),
        cards: [],
      };
    case 4:
      return { rank: 4, name: 'カード1枚', cash: 0, cards: cards(1) };
    default:
      return { rank: 5, name: 'ポケットティッシュ', cash: UNIT, cards: [] };
  }
}

// ---------------------------------------------------------------- 出来事
/** マスごとの最寄り駅（線路の歩数で数える）。 */
const NEAREST: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  let edge = NODES.filter((n) => n.kind === 'station').map((n) => n.id);
  for (const id of edge) out[id] = id;
  while (edge.length > 0) {
    const next: string[] = [];
    for (const id of edge)
      for (const n of neighborsOf(id))
        if (!out[n]) {
          out[n] = out[id];
          next.push(n);
        }
    edge = next;
  }
  return out;
})();

const GOOD = [
  '「{p}」がテレビで紹介され、注文が殺到！',
  '{c}で「{p}」まつり。大にぎわい！',
  '{c}のお客さんが「{p}」をまとめ買い！',
  '「{p}」弁当が、駅の売り上げ1位に！',
  '{c}の商店街と組んだ「{p}」セットが完売！',
  '「{p}」の動画が話題になり、行列ができた！',
];
const BAD = [
  '「{p}」を仕入れすぎて、売れ残った…',
  '{c}へ送る荷物が、まちがって届いた…',
  '「{p}」の仕入れ値が、急に上がった…',
  '{c}の倉庫が雨もり。「{p}」がだめに…',
  '{c}の店の看板が、強風で飛ばされた…',
  '「{p}」の無料券を、刷りすぎてしまった…',
];

/** 近くの町の名産にちなんだ、そのマスだけの出来事。 */
export function newsOf(
  id: string,
  kind: 'plus' | 'minus',
  turn: number,
): string {
  const city = CITY_BY_ID[NEAREST[id]];
  const n = NODE_BY_ID[id];
  if (!city || !n) return '';
  const list = kind === 'plus' ? GOOD : BAD;
  return list[(n.col * 7 + n.row * 3 + turn) % list.length]
    .replace('{p}', city.product)
    .replace('{c}', city.name);
}
