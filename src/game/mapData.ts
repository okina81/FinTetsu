import type { BoardNode, City, Route } from './types';
import { SQUARE_ROWS, STATION_ROWS, TRACK_ROWS } from './boardData';

/**
 * 盤面データ。格子上の「マス」と、上下左右に隣り合うマスを結ぶ線路。
 * 実データは scripts/build-board.mjs が生成する boardData に集約。
 */

/** 駅（出店できるマス）。 */
export const CITIES: City[] = STATION_ROWS.map(({ col, row, ...s }) => ({
  ...s,
  x: col,
  y: row,
}));

/** 全マス（駅 + プラス / マイナス / カード / 特別なマス）。 */
export const NODES: BoardNode[] = [
  ...STATION_ROWS.map((s) => ({
    id: s.id,
    kind: 'station' as const,
    col: s.col,
    row: s.row,
  })),
  ...SQUARE_ROWS.map(([col, row, kind, name]) => ({
    id: `m${col}_${row}`,
    kind,
    name,
    col,
    row,
  })),
];

export const ROUTES: Route[] = TRACK_ROWS.map(([from, to]) => ({ from, to }));

/** id から駅を引く索引（駅でないマスは undefined）。 */
export const CITY_BY_ID: Record<string, City | undefined> = Object.fromEntries(
  CITIES.map((c) => [c.id, c]),
);

/** id からマスを引く索引。 */
export const NODE_BY_ID: Record<string, BoardNode> = Object.fromEntries(
  NODES.map((n) => [n.id, n]),
);
