import { NODES, NODE_BY_ID } from '@/game/mapData';

/** 1 マスのワールド長。台（1.5 ほど）のまわりに、すき間が残る広さ。x = 列, z = 行（奥が北 = -z）, y = 高さ。 */
export const UNIT = 2.5;

export const nodeX = (id: string): number => NODE_BY_ID[id].col * UNIT;
export const nodeZ = (id: string): number => NODE_BY_ID[id].row * UNIT;

const byCell = new Map(NODES.map((n) => [`${n.col},${n.row}`, n.id]));

/** 格子座標のマス（なければ undefined）。 */
export const nodeAt = (col: number, row: number): string | undefined =>
  byCell.get(`${col},${row}`);

/** 再現性のある 0〜1 の擬似乱数（景色の配置用）。 */
export function hash2(a: number, b: number, salt = 0): number {
  let h = (a * 374761393 + b * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 番号ちがいの値どうしが似ない、よく混ざった版（点をばらまくとき用）。 */
export const scatter = (a: number, b: number, salt: number): number =>
  hash2(a * 7 + salt * 57, b * 13 - salt * 131, salt & 3);
