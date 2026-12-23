/**
 * 暦。1 ターン = 1 か月で、1 年目の 4 月に始まり 3 月末に決算を迎える。
 */
export const MONTHS_PER_YEAR = 12;

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** 何年目か（1 始まり）。 */
export const yearOf = (turn: number): number =>
  Math.floor((turn - 1) / MONTHS_PER_YEAR) + 1;

/** 月（1〜12）。turn 1 = 4 月。 */
export const monthOf = (turn: number): number =>
  ((turn - 1 + 3) % MONTHS_PER_YEAR) + 1;

/** このターンの終わりに決算があるか（3 月）。 */
export const isSettlementMonth = (turn: number): boolean => monthOf(turn) === 3;

/** 締め日の間隔（月）。6・9・12・3 月の終わりに来る。 */
export const CLOSING_MONTHS = 3;
/** このターンの終わりに締め日があるか。 */
export const isClosingMonth = (turn: number): boolean =>
  turn % CLOSING_MONTHS === 0;
/** 次に来る締め日のターン（今月が締め月なら今月）。 */
export const nextClosing = (turn: number): number =>
  Math.ceil(turn / CLOSING_MONTHS) * CLOSING_MONTHS;

export function seasonOf(turn: number): Season {
  const m = monthOf(turn);
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

/** 季節で青マス・赤マスの振れ幅が変わる（夏は青が、冬は赤が大きい）。 */
const SEASON_MULT: Record<Season, { plus: number; minus: number }> = {
  spring: { plus: 1, minus: 0.9 },
  summer: { plus: 1.6, minus: 0.6 },
  autumn: { plus: 1.1, minus: 1 },
  winter: { plus: 0.7, minus: 1.6 },
};

const SQUARE_UNIT = 100_000;

/** プラス / マイナスマスの金額（正の値・10 万円単位）。年が進むほど大きい。 */
export function squareAmount(
  kind: 'plus' | 'minus',
  turn: number,
  rand: number,
): number {
  const base =
    kind === 'plus' ? 500_000 + rand * 1_000_000 : 300_000 + rand * 800_000;
  const raw =
    base * SEASON_MULT[seasonOf(turn)][kind] * (1 + 0.4 * (yearOf(turn) - 1));
  return Math.max(1, Math.round(raw / SQUARE_UNIT)) * SQUARE_UNIT;
}
