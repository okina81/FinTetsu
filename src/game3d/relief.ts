import * as THREE from 'three';
import { COASTLINE, GRID_COLS, GRID_ROWS } from '@/game/boardData';
import { CITIES, NODES, NODE_BY_ID, ROUTES } from '@/game/mapData';
import { UNIT, hash2 } from './coords';

/** 1 マスあたりの標本数。 */
const R = 8;
const W = GRID_COLS * R + 1;
const H = GRID_ROWS * R + 1;
/** 地形メッシュを分ける区画（マス数）。 */
const CHUNK = 14;

/** 山深い地域を高くする（中央高地・奥羽・北海道・紀伊・四国・九州）。 */
const RANGES: [station: string, radius: number, height: number][] = [
  ['takayama', 5.5, 1.5],
  ['matsumoto', 4.5, 1.4],
  ['nagano', 3.5, 0.9],
  ['furano', 5, 1.3],
  ['asahikawa', 4, 0.8],
  ['aizu', 4, 0.9],
  ['yamagata', 4, 0.7],
  ['kofu', 3.5, 0.8],
  ['kochi', 4, 0.7],
  ['hitoyoshi', 3.5, 0.7],
  ['shingu', 4, 0.8],
];

function lattice(x: number, y: number, salt: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, salt);
  const b = hash2(xi + 1, yi, salt);
  const c = hash2(xi, yi + 1, salt);
  const d = hash2(xi + 1, yi + 1, salt);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const ridge = (x: number, y: number, s: number) =>
  1 - Math.abs(lattice(x, y, s) * 2 - 1);
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 2 値マスクからの距離（マス単位）。前後 2 回の走査で近似する。 */
function distance(isSource: (i: number) => boolean): Float32Array {
  const d = new Float32Array(W * H).fill(1e6);
  for (let i = 0; i < d.length; i++) if (isSource(i)) d[i] = 0;
  const S = Math.SQRT2;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (x > 0) d[i] = Math.min(d[i], d[i - 1] + 1);
      if (y > 0) {
        d[i] = Math.min(d[i], d[i - W] + 1);
        if (x > 0) d[i] = Math.min(d[i], d[i - W - 1] + S);
        if (x < W - 1) d[i] = Math.min(d[i], d[i - W + 1] + S);
      }
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (x < W - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
      if (y < H - 1) {
        d[i] = Math.min(d[i], d[i + W] + 1);
        if (x < W - 1) d[i] = Math.min(d[i], d[i + W + 1] + S);
        if (x > 0) d[i] = Math.min(d[i], d[i + W - 1] + S);
      }
    }
  for (let i = 0; i < d.length; i++) d[i] /= R;
  return d;
}

/**
 * 山と丘の起伏。線路・駅・名所・海岸のまわりは必ず平らにし、
 * そこから離れるほど高くするので、盤面の読みやすさは変わらない。
 */
export class Relief {
  private readonly h = new Float32Array(W * H);
  private readonly rail: Float32Array;
  private readonly coast: Float32Array;

  constructor(flats: { col: number; row: number; r: number }[]) {
    this.coast = distance(this.seaMask());
    this.rail = distance(this.flatMask(flats));
    const ranges = RANGES.map(([id, r, k]) => ({ n: NODE_BY_ID[id], r, k }));
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const d = Math.min(this.rail[i], this.coast[i] - 0.15);
        if (d < 0.06) continue;
        const c = x / R;
        const r = y / R;
        let amp = 0.45 + lattice(c * 0.22, r * 0.22, 1) * 0.9;
        for (const m of ranges)
          amp +=
            m.k *
            Math.exp(-((c - m.n.col) ** 2 + (r - m.n.row) ** 2) / (m.r * m.r));
        const shape =
          ridge(c * 0.9, r * 0.9, 2) * 0.48 +
          ridge(c * 2.1 + 5, r * 2.1, 3) * 0.36 +
          ridge(c * 4.3, r * 4.3 + 9, 4) * 0.16;
        this.h[i] = smooth(0.06, 1.35, d) * amp * (0.2 + shape * 1.3) * 0.82;
      }
  }

  private seaMask(): (i: number) => boolean {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    ctx.beginPath();
    for (const ring of COASTLINE) {
      ring.forEach(([x, y], i) =>
        i ? ctx.lineTo(x * R, y * R) : ctx.moveTo(x * R, y * R),
      );
      ctx.closePath();
    }
    ctx.fill();
    const a = ctx.getImageData(0, 0, W, H).data;
    return (i) => a[i * 4 + 3] < 128;
  }

  private flatMask(
    flats: { col: number; row: number; r: number }[],
  ): (i: number) => boolean {
    const m = new Uint8Array(W * H);
    const disk = (c: number, r: number, rad: number) => {
      for (
        let y = Math.max(0, Math.floor((r - rad) * R));
        y <= Math.min(H - 1, (r + rad) * R);
        y++
      )
        for (
          let x = Math.max(0, Math.floor((c - rad) * R));
          x <= Math.min(W - 1, (c + rad) * R);
          x++
        )
          if (Math.hypot(x / R - c, y / R - r) <= rad) m[y * W + x] = 1;
    };
    for (const n of NODES) disk(n.col, n.row, 0.42);
    for (const e of ROUTES) {
      const a = NODE_BY_ID[e.from];
      const b = NODE_BY_ID[e.to];
      for (let t = 0; t <= 1; t += 0.125)
        disk(a.col + (b.col - a.col) * t, a.row + (b.row - a.row) * t, 0.24);
    }
    for (const c of CITIES) {
      disk(c.x - 0.5, c.y - 0.5, 0.42); // 駅舎
      disk(c.x + 0.5, c.y - 0.5, 0.36); // 店
      disk(c.x, c.y + 0.58, 0.32); // 名札
    }
    for (const f of flats) disk(f.col, f.row, f.r);
    return (i) => m[i] === 1;
  }

  private at(a: Float32Array, col: number, row: number): number {
    const x = Math.max(0, Math.min(W - 1.001, col * R));
    const y = Math.max(0, Math.min(H - 1.001, row * R));
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const i = yi * W + xi;
    return (
      (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) +
      (a[i + W] * (1 - fx) + a[i + W + 1] * fx) * fy
    );
  }
  /** 地面の高さ（ワールド長）。 */
  height = (col: number, row: number): number => this.at(this.h, col, row);
  /** 線路や建物からの距離（マス）。 */
  clear = (col: number, row: number): number => this.at(this.rail, col, row);
  /** 海岸からの距離（マス。海の上は 0）。 */
  inland = (col: number, row: number): number => this.at(this.coast, col, row);

  build(mat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const { h } = this;
    for (let cy = 0; cy < GRID_ROWS; cy += CHUNK)
      for (let cx = 0; cx < GRID_COLS; cx += CHUNK) {
        const idx = new Map<number, number>();
        const pos: number[] = [];
        const nor: number[] = [];
        const uv: number[] = [];
        const tri: number[] = [];
        const n = new THREE.Vector3();
        const vert = (x: number, y: number): number => {
          const k = y * W + x;
          const had = idx.get(k);
          if (had !== undefined) return had;
          const v = pos.length / 3;
          idx.set(k, v);
          // 平らな所は地面に少しもぐらせ、境目のちらつきを防ぐ
          pos.push((x / R) * UNIT, h[k] > 0 ? h[k] : -0.05, (y / R) * UNIT);
          const e = (2 * UNIT) / R;
          n.set(
            (h[k - (x > 0 ? 1 : 0)] - h[k + (x < W - 1 ? 1 : 0)]) / e,
            1,
            (h[k - (y > 0 ? W : 0)] - h[k + (y < H - 1 ? W : 0)]) / e,
          ).normalize();
          nor.push(n.x, n.y, n.z);
          uv.push(x / R / GRID_COLS, 1 - y / R / GRID_ROWS);
          return v;
        };
        const x1 = Math.min(GRID_COLS, cx + CHUNK) * R;
        const y1 = Math.min(GRID_ROWS, cy + CHUNK) * R;
        for (let y = cy * R; y < y1; y++)
          for (let x = cx * R; x < x1; x++) {
            const k = y * W + x;
            if (h[k] + h[k + 1] + h[k + W] + h[k + W + 1] < 0.02) continue;
            const a = vert(x, y);
            const b = vert(x + 1, y);
            const c = vert(x, y + 1);
            const d = vert(x + 1, y + 1);
            tri.push(a, c, b, b, c, d);
          }
        if (tri.length === 0) continue;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(tri);
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = m.receiveShadow = true;
        g.add(m);
      }
    return g;
  }
}
