import { describe, it, expect } from 'vitest';
import {
  reachableDestinations,
  graphDistance,
  neighborsOf,
  canStep,
  shortestPath,
  nextStepToward,
  shortestDirections,
} from './pathfind';
import { ROUTES, CITIES, NODES, NODE_BY_ID } from './mapData';

/** 実マップ（格子盤面）に対する到達計算の検証。 */
const adjacency = (id: string) => {
  const set = new Set<string>();
  for (const r of ROUTES) {
    if (r.from === id) set.add(r.to);
    if (r.to === id) set.add(r.from);
  }
  return set;
};

// 隣接が 2 つ以上ある駅を 1 つ選ぶ（分岐の検証用）。
const hub = CITIES.find((c) => adjacency(c.id).size >= 2)!;

describe('reachableDestinations', () => {
  it('1 歩で隣接駅すべてに到達できる', () => {
    const neigh = adjacency(hub.id);
    const dests = new Set(reachableDestinations(hub.id, 1).map((o) => o.dest));
    expect(dests).toEqual(neigh);
  });

  it('返す経路は [start, ..., dest] で長さ = steps + 1', () => {
    for (const o of reachableDestinations(hub.id, 1)) {
      expect(o.path[0]).toBe(hub.id);
      expect(o.path[o.path.length - 1]).toBe(o.dest);
      expect(o.path).toHaveLength(2);
    }
  });

  it('即時引き返しを禁止する（出発駅に戻らない）', () => {
    const dests = reachableDestinations(hub.id, 2).map((o) => o.dest);
    expect(dests).not.toContain(hub.id);
  });

  it('cameFrom を渡すと最初の 1 歩にも引き返し禁止が効く', () => {
    const neigh = [...adjacency(hub.id)];
    const from = neigh[0];
    const dests = reachableDestinations(hub.id, 1, from).map((o) => o.dest);
    expect(dests).not.toContain(from);
  });

  it('連結グラフでは歩数を増やすと到達先が広がる', () => {
    const one = reachableDestinations(hub.id, 1).length;
    const three = reachableDestinations(hub.id, 3).length;
    expect(three).toBeGreaterThanOrEqual(one);
  });
});

describe('canStep / neighborsOf', () => {
  it('隣接駅へは進め、非隣接駅へは進めない', () => {
    const neigh = [...adjacency(hub.id)];
    expect(canStep(hub.id, neigh[0], null)).toBe(true);
    const far = CITIES.find(
      (c) => c.id !== hub.id && !adjacency(hub.id).has(c.id),
    )!;
    expect(canStep(hub.id, far.id, null)).toBe(false);
  });

  it('直前にいた駅へは引き返せない（分岐がある場合）', () => {
    const neigh = [...adjacency(hub.id)];
    expect(canStep(hub.id, neigh[0], neigh[0])).toBe(false);
  });

  it('行き止まり（隣接 1 駅）では戻れる', () => {
    const deadEnd = CITIES.find((c) => adjacency(c.id).size === 1);
    if (!deadEnd) return; // マップに行き止まりが無ければスキップ
    const only = neighborsOf(deadEnd.id)[0];
    expect(canStep(deadEnd.id, only, only)).toBe(true);
  });
});

describe('shortestPath / nextStepToward / graphDistance', () => {
  const goal = CITIES.find((c) => graphDistance(hub.id, c.id) >= 3)!;

  it('shortestPath は [start, ..., goal] を返す', () => {
    const path = shortestPath(hub.id, goal.id)!;
    expect(path[0]).toBe(hub.id);
    expect(path[path.length - 1]).toBe(goal.id);
    for (let i = 1; i < path.length; i++) {
      expect(adjacency(path[i - 1]).has(path[i])).toBe(true);
    }
  });

  it('nextStepToward は最短経路の次の駅を返す', () => {
    const path = shortestPath(hub.id, goal.id)!;
    expect(nextStepToward(hub.id, goal.id)).toBe(path[1]);
  });

  it('shortestDirections は最短の方向を返し、おまかせの 1 歩を含む', () => {
    const ids = NODES.map((n) => n.id);
    for (let i = 0; i < ids.length; i += 3) {
      const [from, goal] = [ids[i], ids[(i * 7 + 11) % ids.length]];
      if (from === goal) continue;
      const ways = shortestDirections(from, goal);
      expect(ways).toContain(nextStepToward(from, goal));
      for (const w of ways)
        expect(graphDistance(w, goal)).toBe(graphDistance(from, goal) - 1);
      // 行き止まりでなければ、来た方向には戻らない
      if (neighborsOf(from).length > 1)
        expect(shortestDirections(from, goal, ways[0])).not.toEqual(ways);
    }
  });
  it('graphDistance は最短経路長と一致する', () => {
    const path = shortestPath(hub.id, goal.id)!;
    expect(graphDistance(hub.id, goal.id)).toBe(path.length - 1);
    expect(graphDistance(hub.id, hub.id)).toBe(0);
  });
});

describe('盤面データ', () => {
  it('すべての線路は上下左右の隣同士を結ぶ（十字キーと一致する）', () => {
    for (const r of ROUTES) {
      const a = NODE_BY_ID[r.from];
      const b = NODE_BY_ID[r.to];
      expect(Math.abs(a.col - b.col) + Math.abs(a.row - b.row)).toBe(1);
    }
  });

  it('全マスが東京からつながっている', () => {
    for (const n of NODES)
      expect(graphDistance('tokyo', n.id)).toBeLessThan(Infinity);
  });

  it('サイコロ 4 個ぶん（24 歩）でも経路がつながっている', () => {
    const opts = reachableDestinations('tokyo', 24);
    expect(opts.length).toBeGreaterThan(20);
    for (const o of opts) {
      expect(o.path).toHaveLength(25);
      for (let i = 1; i < o.path.length; i++)
        expect(neighborsOf(o.path[i - 1])).toContain(o.path[i]);
    }
  });
});
