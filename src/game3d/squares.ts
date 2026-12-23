import * as THREE from 'three';
import { CITIES } from '@/game/mapData';
import type { Season } from '@/game/calendar';
import type { SquareKind } from '@/game/types';
import { place, type Assets, type Batch, type BatchItem } from './assets';
import { UNIT, hash2 } from './coords';
import type { Nook, PlainSpot, SpecialSpot } from './squarePlan';

/** マスの台の色。 */
export const SQUARE_COLOR: Record<SquareKind, string> = {
  plus: '#2b7bff',
  minus: '#f0352b',
  card: '#ffc81f',
  airport: '#19b3d6',
  spa: '#ff7fa6',
  shop: '#8a4fe0',
  lottery: '#ff8a1e',
};

/** マスのわきに置く小物。座標から 1 つえらぶ。 */
const PROPS: Partial<Record<SquareKind, string[]>> = {
  plus: ['p_coins', 'p_chest', 'p_cat', 'p_bag', 'p_tree'],
  minus: ['m_piggy', 'm_bills', 'm_pit', 'm_block', 'm_storm'],
  card: ['c_stack', 'c_fan', 'c_stand', 'c_gacha', 'c_box'],
};

/** 土地がらの小物。 */
const LOCAL = {
  sea: ['g_life', 'g_fish'],
  city: ['g_post', 'g_vend', 'g_fence'],
  hill: ['g_logs', 'g_sign', 'g_jizo'],
  north: ['g_hay', 'g_fence', 'g_logs'],
  south: ['g_shisa', 'g_fence', 'g_jizo'],
  field: ['g_fence', 'g_crow', 'g_jizo', 'g_sign'],
} as const;

/** 動く部品。at は台座の原点、dy は軸の高さ。 */
type Mover = {
  i: number;
  x: number;
  y: number;
  z: number;
  /** 動きのずれ。 */
  ph: number;
  k: number;
  spin: (o: THREE.Object3D, t: number, ph: number) => void;
};

const SPIN: Record<string, Mover['spin']> = {
  mv_radar: (o, t, ph) => o.rotation.set(0, t * 1.6 + ph, 0),
  mv_sock: (o, t, ph) =>
    o.rotation.set(0, 0.5 + Math.sin(t * 0.7 + ph) * 0.5, -0.22, 'YXZ'),
  mv_bigcard: (o, t, ph) => {
    o.rotation.set(0, Math.sin(t * 0.8 + ph) * 0.55, 0);
    o.position.y += Math.abs(Math.sin(t * 1.6 + ph)) * 0.03;
  },
  mv_drum: (o, t, ph) => o.rotation.set(0, 0, -t * 0.9 - ph),
  mv_kusudama: (o, t, ph) =>
    o.rotation.set(0, 0, Math.sin(t * 1.5 + ph) * 0.14),
  mv_card: (o, t, ph) => {
    o.rotation.set(0, t * 1.5 + ph, 0);
    o.position.y += Math.sin(t * 2 + ph) * 0.025;
  },
  mv_paw: (o, t, ph) =>
    o.rotation.set(0.25 + Math.sin(t * 3.4 + ph) * 0.45, 0, 0),
  mv_storm: (o, t, ph) => {
    o.position.y += Math.sin(t * 1.7 + ph) * 0.03;
    o.position.x += Math.sin(t * 0.9 + ph) * 0.03;
  },
  mv_buoy: (o, t, ph) => {
    o.position.y += Math.sin(t * 1.4 + ph) * 0.05;
    o.rotation.set(Math.sin(t * 1.1 + ph) * 0.2, ph, Math.cos(t + ph) * 0.18);
  },
  mv_jet: (o) => o.rotation.set(0, 0, 0),
};

/** わきの小物の大きさ。 */
const PROP = 1.22;

/** 離陸して空港の上をひとまわりし、降りてくる道すじ（空港が原点）。 */
const RUNWAY = { x: -0.42, y: 0.145, z: 0.4 };
const FLIGHT = new THREE.CatmullRomCurve3(
  [
    [-0.42, 0.145, 0.4],
    [0.1, 0.145, 0.4],
    [0.6, 0.19, 0.4],
    [1.9, 0.8, 0.35],
    [3.3, 1.35, -0.2],
    [3.2, 1.65, -1.4],
    [0.6, 1.7, -1.9],
    [-2.6, 1.6, -1.6],
    [-3.8, 1.25, -0.5],
    [-2.9, 0.8, 0.35],
    [-1.2, 0.3, 0.4],
    [-0.62, 0.145, 0.4],
    [-0.42, 0.145, 0.4],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  false,
  'centripetal',
);
/** 1 便にかかる時間と、便の間隔（秒）。 */
const FLIGHT_S = 13;
const FLIGHT_EVERY = 21;

/** 雪が積もる地方か（terrain の雪のグラデーションに合わせる）。 */
const snowy = (c: number, r: number) =>
  ((c - 15.5) * 22.9 + (r - 19.6) * 32.9) / 1607 < 0.56;

/**
 * 駅以外のマスと、そのまわりの建物・小物。
 * 形の種類が多いので、材質ごとに 1 つへまとめて描く。
 */
export class Squares {
  readonly group = new THREE.Group();
  /** 湯けむりの出る場所。 */
  readonly steam: THREE.Matrix4[] = [];
  private readonly winter: THREE.Group;
  private readonly moving: Batch;
  private readonly fixed: THREE.Group[];
  private odd = false;
  private readonly movers: Mover[] = [];
  private readonly jets: Mover[] = [];
  private flying: { jet: Mover; t0: number } | null = null;
  private nextFlight = 4;
  private readonly o = new THREE.Object3D();
  private readonly v = new THREE.Vector3();

  constructor(
    assets: Assets,
    plan: { special: SpecialSpot[]; plain: PlainSpot[] },
    lots: Nook[],
    land: {
      isLand: (c: number, r: number) => boolean;
      height: (c: number, r: number) => number;
    },
    /** いっしょに描く、ほかの動かない小物。 */
    extra: BatchItem[],
  ) {
    const flat: BatchItem[] = []; // 台と記号（影は落とさない）
    const solid: BatchItem[] = [...extra];
    const snow: BatchItem[] = [];
    const moving: BatchItem[] = [];
    const add = (
      l: BatchItem[],
      name: string,
      c: number,
      r: number,
      rot = 0,
      k = 1,
      y = 0,
    ) => l.push({ name, m: place(c * UNIT, y, r * UNIT, rot, k) });
    const mover = (name: string, x: number, y: number, z: number, k = 1) => {
      const m: Mover = {
        i: moving.length,
        x,
        y,
        z,
        k,
        ph: hash2(Math.round(x * 9), Math.round(z * 9), 7) * 6.28,
        spin: SPIN[name],
      };
      moving.push({ name, m: place(x, y, z, 0, k) });
      this.movers.push(m);
      return m;
    };
    const base = (n: PlainSpot['node'], kind: SquareKind) => {
      flat.push({
        name: `base_${kind}`,
        m: place(n.col * UNIT, 0, n.row * UNIT),
        color: SQUARE_COLOR[kind],
      });
      add(flat, `icon_${kind}`, n.col, n.row);
    };
    const near = (c: number, r: number, type: string, d: number) =>
      CITIES.some((s) => s.type === type && Math.hypot(s.x - c, s.y - r) < d);
    const local = (c: number, r: number): readonly string[] => {
      let top = 0;
      for (let i = 0; i < 8; i++)
        top = Math.max(
          top,
          land.height(c + Math.cos(i * 0.785), r + Math.sin(i * 0.785)),
        );
      if (near(c, r, 'urban', 2.3)) return LOCAL.city;
      if (top > 0.5) return LOCAL.hill;
      if (r < 18) return LOCAL.north;
      if (r > 50) return LOCAL.south;
      return LOCAL.field;
    };
    const pick = (l: readonly string[], c: number, r: number, salt: number) =>
      l[
        Math.floor(hash2(Math.round(c * 7), Math.round(r * 7), salt) * l.length)
      ];

    for (const { node, at, scale } of plan.special) {
      const kind = node.kind as SquareKind;
      base(node, kind);
      if (!land.isLand(node.col, node.row))
        add(flat, 'deck', node.col, node.row);
      const dry = [-0.3, 0.3].every((dc) =>
        [-0.3, 0.3].every((dr) => land.isLand(at.col + dc, at.row + dr)),
      );
      if (!dry) add(solid, 'islet', at.col, at.row, 0, scale);
      const y = dry ? 0 : 0.02;
      const k = scale;
      add(solid, `sq_${kind}`, at.col, at.row, 0, k, y);
      const X = at.col * UNIT;
      const Z = at.row * UNIT;
      const on = (name: string, dx: number, dy: number, dz: number, big = 1) =>
        mover(name, X + dx * k, y + dy * k, Z + dz * k, k * big);
      if (kind === 'airport') {
        on('mv_radar', 0.38, 0.33, -0.38);
        on('mv_sock', -0.52, 0.29, 0.12);
        this.jets.push(on('mv_jet', RUNWAY.x, RUNWAY.y, RUNWAY.z));
      } else if (kind === 'spa') {
        this.steam.push(place(X - 0.06, 0, Z + 0.2));
      } else if (kind === 'shop') {
        on('mv_bigcard', 0, 0.86, -0.12);
      } else {
        on('mv_drum', -0.16, 0.5, 0.18, 1.12);
        on('mv_kusudama', -0.16, 0.98, -0.3);
      }
      if (snowy(at.col, at.row) && dry)
        add(snow, 'w_snow', at.col, at.row + 0.36, 0, 0.7);
    }

    plan.plain.forEach(({ node, main, side }, i) => {
      const kind = node.kind as SquareKind;
      const { col, row } = node;
      base(node, kind);
      const sea = !land.isLand(col, row);
      const deck = sea || !land.isLand(main.col, main.row);
      if (deck) add(flat, 'deck', col, row);
      const y = deck ? 0.045 : 0;
      // となりのマスと同じ小物が続かないよう、番号でもずらす
      const list = PROPS[kind]!;
      const name =
        list[(Math.floor(hash2(col, row, 31) * 5) + i) % list.length];
      const rot = (hash2(col, row, 32) - 0.5) * 0.5;
      add(solid, name, main.col, main.row, rot, PROP, y);
      const X = main.col * UNIT;
      const Z = main.row * UNIT;
      if (name === 'c_stand') mover('mv_card', X, y + 0.29 * PROP, Z, PROP);
      if (name === 'm_storm')
        mover('mv_storm', X + 0.05, y + 0.44 * PROP, Z, PROP);
      if (name === 'p_cat')
        mover(
          'mv_paw',
          X - Math.cos(rot) * 0.105 * PROP,
          y + 0.24 * PROP,
          Z + Math.sin(rot) * 0.105 * PROP,
          PROP,
        );
      if (side && (deck || land.isLand(side.col, side.row))) {
        const l = sea ? LOCAL.sea : local(col, row);
        const cold = !sea && snowy(col, row);
        // 雪国の冬は、小物のとなりに雪だまりやかまくらができる
        add(
          solid,
          pick(l, col, row, 33),
          side.col,
          side.row,
          (hash2(col, row, 34) - 0.5) * 0.7,
          1.1,
          y,
        );
        if (cold)
          add(
            snow,
            'w_snow',
            side.col + Math.sign(side.col - col) * 0.09,
            side.row + 0.09,
            hash2(col, row, 35) * 3,
            0.8,
          );
      }
      if (sea)
        for (const [dc, dr] of [
          [0.5, 0.5],
          [-0.5, 0.5],
          [0.5, -0.5],
        ])
          if (
            hash2(col, row, 36 + dc) < 0.4 &&
            !land.isLand(col + dc, row + dr) &&
            plan.special.every(
              ({ at }) =>
                Math.hypot(at.col - col - dc, at.row - row - dr) > 0.6,
            )
          ) {
            mover('mv_buoy', (col + dc) * UNIT, -0.26, (row + dr) * UNIT);
            break;
          }
    });

    for (const [i, { col, row }] of lots.entries()) {
      const y = land.height(col, row) - 0.01;
      const cold = snowy(col, row);
      add(
        solid,
        pick(local(col, row), col, row, 40 + (i % 3)),
        col,
        row,
        (hash2(i, 1, 41) - 0.5) * 0.9,
        1.25,
        y,
      );
      if (cold)
        add(
          snow,
          i % 3 === 0 ? 'w_kamakura' : 'w_snow',
          col + 0.14,
          row + 0.1,
          0,
          1,
          y,
        );
    }

    this.winter = assets.baked(snow);
    this.fixed = [assets.baked(flat, false), assets.baked(solid), this.winter];
    this.moving = assets.batch(moving, false);
    // 動くものは囲みが変わるので、画面外の判定は update の範囲だけで行う
    for (const m of this.moving.group.children) {
      m.frustumCulled = false;
      (m as THREE.BatchedMesh).perObjectFrustumCulled = false;
    }
    this.group.add(...this.fixed, this.moving.group);
  }

  setSeason(s: Season): void {
    this.winter.visible = s === 'winter';
  }

  update(t: number, focus: THREE.Vector3, dist: number): void {
    // 行列の転送が重いので、ゆっくりした動きは 1 コマおきに進める
    this.odd = !this.odd;
    if (this.odd && !this.flying) return;
    const seen = dist < 45;
    const range = 14 + dist * 0.75;
    const { o } = this;
    for (const m of this.movers) {
      if (m === this.flying?.jet) continue;
      const near =
        Math.abs(m.x - focus.x) < range && Math.abs(m.z - focus.z) < range;
      this.moving.show(m.i, near || !seen); // 遠くからは、止まったまま全部
      if (!near || !seen) continue;
      o.position.set(m.x, m.y, m.z);
      o.scale.setScalar(m.k);
      m.spin(o, t, m.ph);
      o.updateMatrix();
      this.moving.move(m.i, o.matrix);
      o.rotation.order = 'XYZ';
    }
    this.fly(t, focus, seen ? range : 0);
  }

  /** ときどき、見ているところの近くの空港から 1 機が飛び立つ。 */
  private fly(t: number, focus: THREE.Vector3, range: number): void {
    if (!this.flying) {
      if (t < this.nextFlight) return;
      let best: Mover | null = null;
      let min = range;
      for (const j of this.jets) {
        const d = Math.hypot(j.x - focus.x, j.z - focus.z);
        if (d < min) [min, best] = [d, j];
      }
      if (!best) return;
      this.flying = { jet: best, t0: t };
      this.nextFlight = t + FLIGHT_EVERY;
    }
    const { jet, t0 } = this.flying;
    const k = Math.min(1, (t - t0) / FLIGHT_S);
    // 滑走は加速、着陸は減速
    const e =
      k < 0.16
        ? (k * k) / 0.32
        : k > 0.84
          ? 1 - ((1 - k) * (1 - k)) / 0.32
          : 0.08 + ((k - 0.16) / 0.68) * 0.84;
    const { o, v } = this;
    FLIGHT.getPointAt(e, o.position);
    const high = o.position.y;
    o.position.x += jet.x - RUNWAY.x;
    o.position.y += jet.y - RUNWAY.y;
    o.position.z += jet.z - RUNWAY.z;
    FLIGHT.getTangentAt(Math.min(0.999, e), v);
    const yaw = Math.atan2(-v.z, v.x);
    const air = THREE.MathUtils.smoothstep(high, 0.3, 1.2);
    o.rotation.set(air * 0.42, yaw, Math.asin(v.y) * 0.9, 'YZX');
    o.scale.setScalar(jet.k + air * 0.35);
    o.updateMatrix();
    this.moving.move(jet.i, o.matrix);
    o.rotation.order = 'XYZ';
    if (k >= 1) this.flying = null;
  }

  dispose(): void {
    this.moving.dispose();
    for (const g of this.fixed)
      for (const m of g.children) (m as THREE.Mesh).geometry.dispose();
  }
}
