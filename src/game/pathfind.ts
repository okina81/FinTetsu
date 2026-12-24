import { ROUTES } from './mapData';

/**
 * 路線グラフ上の移動計算。「出目ちょうどの歩数」で到達できる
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
  // 「今いるマス × 直前のマス」を状態にして 1 歩ずつ広げる。状態数は線路の
  // 2 倍で頭打ちなので、サイコロ 4 個（最大 24 歩）でも重くならない。
  type State = { node: string; prev: string | null; parent: State | null };
  let frontier: State[] = [{ node: start, prev: cameFrom, parent: null }];
  for (let i = 0; i < steps; i++) {
    const next = new Map<string, State>();
    for (const st of frontier) {
      for (const nb of neighborsOf(st.node)) {
        if (!canStep(st.node, nb, st.prev)) continue;
        const key = `${nb}|${st.node}`;
        if (!next.has(key))
          next.set(key, { node: nb, prev: st.node, parent: st });
      }
    }
    frontier = [...next.values()];
  }

  const found = new Map<string, string[]>();
  for (const st of frontier) {
    if (st.node === start || found.has(st.node)) continue;
    const path: string[] = [];
    for (let cur: State | null = st; cur; cur = cur.parent)
      path.unshift(cur.node);
    found.set(st.node, path);
  }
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
 * goal へ最短で着ける、次の 1 歩（同じ長さなら全部）。引き返しは含めない。
 */
export function shortestDirections(
  start: string,
  goal: string,
  cameFrom: string | null = null,
): string[] {
  if (start === goal) return [];
  const ways = neighborsOf(start)
    .filter((n) => canStep(start, n, cameFrom))
    .map((n) => ({
      n,
      d: n === goal ? 0 : (shortestPath(n, goal, start)?.length ?? Infinity),
    }));
  const min = Math.min(...ways.map((w) => w.d));
  return min === Infinity
    ? []
    : ways.filter((w) => w.d === min).map((w) => w.n);
}

/**
 * from → to の最短ホップ数（BFS）。到達不能なら Infinity。
 * 目的地の抽選（近すぎる都市を除外）と CPU の目的地追跡に使う。
 */
export function graphDistance(from: string, to: string): number {
  if (from === to) return 0;
  return distancesFrom(to).get(from) ?? Infinity;
}

/** 盤面は不変なので、起点ごとの距離表を使い回す。 */
const distCache = new Map<string, Map<string, number>>();
function distancesFrom(origin: string): Map<string, number> {
  const hit = distCache.get(origin);
  if (hit) return hit;
  const dist = new Map<string, number>([[origin, 0]]);
  const queue = [origin];
  for (let i = 0; i < queue.length; i++) {
    const d = dist.get(queue[i])!;
    for (const nb of neighborsOf(queue[i])) {
      if (dist.has(nb)) continue;
      dist.set(nb, d + 1);
      queue.push(nb);
    }
  }
  distCache.set(origin, dist);
  return dist;
}
