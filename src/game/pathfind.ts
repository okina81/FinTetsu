import { ROUTES } from './mapData';

/**
 * 路線グラフ上の移動計算。桃鉄式に「出目ちょうどの歩数」で到達できる
 * 都市を列挙する（来た道への即時引き返しは禁止）。
 */

/** 隣接リスト（無向グラフ）。 */
const ADJ: Record<string, string[]> = (() => {
  const adj: Record<string, string[]> = {};
  const add = (a: string, b: string) => {
    (adj[a] ??= []).push(b);
  };
  for (const r of ROUTES) {
    add(r.from, r.to);
    add(r.to, r.from);
  }
  return adj;
})();

/** 隣接駅の一覧。 */
export function neighborsOf(cityId: string): string[] {
  return ADJ[cityId] ?? [];
}

/**
 * from から to へ 1 歩で移動できるか。直前にいた駅（cameFrom）への
 * 即時引き返しは禁止。ただし行き止まり（隣接が 1 つだけ）なら戻れる。
 */
export function canStep(
  from: string,
  to: string,
  cameFrom: string | null,
): boolean {
  const neighbors = neighborsOf(from);
  if (!neighbors.includes(to)) return false;
  if (to === cameFrom && neighbors.length > 1) return false;
  return true;
}

export type MoveOption = {
  /** 到達する都市 id。 */
  dest: string;
  /** 出発地を含む通過経路（[start, ..., dest]、長さ = steps + 1）。 */
  path: string[];
};

/**
 * start から exactly `steps` 歩で到達できる移動先を列挙する。
 *
 * - 各ステップで隣接ノードへ進む。
 * - 直前にいたノードへは引き返せない（行き止まりを除く一般的なボードゲーム挙動）。
 * - `cameFrom` を渡すと最初の 1 歩にも引き返し禁止を適用する（移動途中用）。
 * - 同一都市へ複数経路がある場合は最初に見つかった経路を採用する。
 */
export function reachableDestinations(
  start: string,
  steps: number,
  cameFrom: string | null = null,
): MoveOption[] {
  const found = new Map<string, string[]>();

  const walk = (
    node: string,
    prev: string | null,
    remaining: number,
    path: string[],
  ) => {
    if (remaining === 0) {
      if (node !== start && !found.has(node)) found.set(node, path);
      return;
    }
    for (const next of neighborsOf(node)) {
      if (!canStep(node, next, prev)) continue;
      walk(next, node, remaining - 1, [...path, next]);
    }
  };

  walk(start, cameFrom, steps, [start]);
  return [...found.entries()].map(([dest, path]) => ({ dest, path }));
}

/**
 * start から goal への最短経路（BFS、[start, ..., goal]）。
 * `cameFrom` を渡すと最初の 1 歩に引き返し禁止を適用する。
 * 到達不能（または start === goal）なら null。
 */
export function shortestPath(
  start: string,
  goal: string,
  cameFrom: string | null = null,
): string[] | null {
  if (start === goal) return null;
  const prevOf = new Map<string, string>();
  const queue: string[] = [start];
  prevOf.set(start, '');

  while (queue.length > 0) {
    const node = queue.shift()!;
    for (const next of neighborsOf(node)) {
      if (node === start && !canStep(start, next, cameFrom)) continue;
      if (prevOf.has(next)) continue;
      prevOf.set(next, node);
      if (next === goal) {
        const path = [goal];
        let cur = goal;
        while (cur !== start) {
          cur = prevOf.get(cur)!;
          path.unshift(cur);
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

/**
 * おまかせ移動の次の 1 歩：goal へ向かう最短経路上の隣接駅を返す。
 * 経路が無い場合（引き返し禁止で詰み等）は進める隣接駅のどれかを返す。
 */
export function nextStepToward(
  start: string,
  goal: string,
  cameFrom: string | null = null,
): string | null {
  const path = shortestPath(start, goal, cameFrom);
  if (path && path.length >= 2) return path[1];
  const fallback = neighborsOf(start).filter((n) =>
    canStep(start, n, cameFrom),
  );
  return fallback[0] ?? null;
}

/**
 * from → to の最短ホップ数（BFS）。到達不能なら Infinity。
 * 目的地の抽選（近すぎる都市を除外）と CPU の目的地追跡に使う。
 */
export function graphDistance(from: string, to: string): number {
  if (from === to) return 0;
  const seen = new Set<string>([from]);
  let frontier = [from];
  let dist = 0;
  while (frontier.length > 0) {
    dist++;
    const next: string[] = [];
    for (const node of frontier) {
      for (const nb of ADJ[node] ?? []) {
        if (seen.has(nb)) continue;
        if (nb === to) return dist;
        seen.add(nb);
        next.push(nb);
      }
    }
    frontier = next;
  }
  return Infinity;
}
