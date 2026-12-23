import * as THREE from 'three';
import { HAND_CARDS, type Duel, type HandCardId } from '@/game/handCards';
import type { Money, Sparks } from './effects';
import type { Train } from './Train';

/** 攻防 1 回の進み（秒）。gameSpeed で割られる。 */
const LAUNCH = 0.26;
const HIT = 0.8;
/** はね返し：当たるのが早く、もどって当たる。 */
const BOUNCE = 0.68;
const RETURN = 1.08;
/** 列車ごと飛ぶカードの着く時刻。 */
const LAND = 0.95;
export const DUEL_END = 1.5;

const CARD_W = 0.72;
const CARD_H = 1.02;
const TEX = { w: 256, h: 362 };

type Actor = { train: Train; id: string; x: number; z: number };

const smooth = THREE.MathUtils.smoothstep;
const outBack = (t: number) =>
  t >= 1 ? 1 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

function roundRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const [x, y] = [w / 2, h / 2];
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}

/** 平らな形の UV を、カード 1 枚の絵に合わせる。 */
function cardUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++)
    uv.setXY(i, p.getX(i) / CARD_W + 0.5, p.getY(i) / CARD_H + 0.5);
  return g;
}
const CARD_GEO = cardUv(
  new THREE.ShapeGeometry(roundRect(CARD_W, CARD_H, 0.09)),
);
/** まん中でぎざぎざに破れた、左右の半分。 */
const HALF_GEO = [-1, 1].map((s) => {
  const zig = [0.51, 0.3, 0.12, -0.08, -0.29, -0.51];
  const pts = [
    [(s * CARD_W) / 2, -CARD_H / 2],
    [(s * CARD_W) / 2, CARD_H / 2],
    ...zig.map((y, i) => [i % 2 ? 0.06 : -0.05, y]),
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return cardUv(new THREE.ShapeGeometry(new THREE.Shape(pts)));
});
const SHIELD_GEO = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0.95);
  s.quadraticCurveTo(0.45, 0.85, 0.78, 0.68);
  s.quadraticCurveTo(0.84, -0.3, 0, -0.95);
  s.quadraticCurveTo(-0.84, -0.3, -0.78, 0.68);
  s.quadraticCurveTo(-0.45, 0.85, 0, 0.95);
  return new THREE.ExtrudeGeometry(s, {
    depth: 0.1,
    bevelSize: 0.05,
    bevelThickness: 0.04,
    bevelSegments: 2,
  });
})();
const STAR_GEO = (() => {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.075 : 0.17;
    const a = (i * Math.PI) / 5;
    s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r);
  }
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false });
})();

type Shard = {
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  spin: number;
  age: number;
  life: number;
  size: number;
  g: number;
};

/** 星・煙・紙片のまとめ描き。 */
export class Shards {
  readonly mesh: THREE.InstancedMesh;
  private readonly live: Shard[] = [];
  private readonly colors: THREE.Color[] = [];
  private readonly o = new THREE.Object3D();
  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    private readonly max: number,
    /** 煙：ふくらんでから消える。 */
    private readonly puff = false,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 14;
  }
  add(s: Omit<Shard, 'age' | 'r'>, color: string): void {
    if (this.live.length >= this.max) return;
    const a = () => Math.random() * 6;
    this.live.push({ ...s, age: 0, r: new THREE.Euler(a(), a(), a()) });
    this.colors.push(new THREE.Color(color));
  }
  update(dt: number): void {
    if (!this.live.length && !this.mesh.visible) return;
    let n = 0;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i];
      if ((s.age += dt) > s.life) {
        this.live.splice(i, 1);
        this.colors.splice(i, 1);
      }
    }
    for (const [i, s] of this.live.entries()) {
      s.v.y -= s.g * dt;
      s.v.multiplyScalar(Math.exp(-dt * (this.puff ? 4 : 1.4)));
      s.p.addScaledVector(s.v, dt);
      s.r.x += dt * s.spin;
      s.r.y += dt * s.spin * 0.7;
      const k = s.age / s.life;
      this.o.position.copy(s.p);
      this.o.rotation.copy(s.r);
      this.o.scale.setScalar(
        s.size *
          (this.puff
            ? Math.sin(Math.PI * Math.min(1, 0.18 + k * 0.82))
            : Math.min(1, (1 - k) * 2.5)),
      );
      this.o.updateMatrix();
      this.mesh.setMatrixAt(n, this.o.matrix);
      this.mesh.setColorAt(n++, this.colors[i]);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

type Flight = {
  curve: THREE.QuadraticBezierCurve3;
  t0: number;
  t1: number;
  body: THREE.Object3D;
  trail: THREE.Mesh<THREE.TubeGeometry, THREE.ShaderMaterial>;
  color: string;
  done: boolean;
  land: () => void;
};
type Piece = { o: THREE.Object3D; step: (t: number) => void };

/**
 * カードの攻防の演出。カードが光の尾を引いて飛び、相手で
 * はじける（hit）・盾に防がれる（guard）・鏡で返される（mirror）。
 */
export class DuelShow {
  readonly group = new THREE.Group();
  /** 演出が終わるまで、store の新しい場所へ動かさずに待たせる列車。 */
  private readonly held = new Set<string>();
  private t = 0;
  private on = false;
  private calm = false;
  /** 引いたカメラでも見えるようにする倍率。 */
  private k = 1;
  private color = '#ffffff';
  private actors: Actor[] = [];
  private flights: Flight[] = [];
  private pieces: Piece[] = [];
  private cues: { at: number; run: () => void }[] = [];
  private readonly spare = new THREE.Group();
  private readonly faces = new Map<HandCardId, THREE.CanvasTexture>();
  private readonly icons = new Map<string, THREE.Texture>();
  private readonly stars: Shards;
  private readonly papers: Shards;
  private readonly smoke: Shards;
  /** 舞台を暗くし、関わる列車のまわりだけ照らす幕。 */
  private readonly veil = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: {
        uA: { value: 0 },
        uAspect: { value: 1 },
        uS: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(9, 9, 0.1)) },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: `varying vec2 vP;
        void main(){ vP=position.xy; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: `varying vec2 vP; uniform float uA,uAspect; uniform vec3 uS[4];
        void main(){ float a=1.;
          for(int i=0;i<4;i++){ vec2 d=(vP-uS[i].xy)*vec2(uAspect,1.);
            a=min(a,smoothstep(.55,1.25,length(d)/uS[i].z)); }
          gl_FragColor=vec4(.01,.02,.09,a*uA); }`,
    }),
  );
  /** 当たった瞬間の揺れ・閃光（World が受け持つ）。 */
  onImpact: (power: number, color: string) => void = () => undefined;
  /** 列車を新しい場所に出してよい。 */
  onLand: (id: string) => void = () => undefined;

  constructor(
    private readonly sparks: Sparks,
    private readonly money: Money,
  ) {
    const lit = (o: THREE.MeshStandardMaterialParameters) =>
      new THREE.MeshStandardMaterial({
        roughness: 0.6,
        // 暗幕より後に描かせるため、不透明でも透明の組に入れる
        transparent: true,
        ...o,
      });
    this.stars = new Shards(
      STAR_GEO,
      lit({ emissive: '#ffb300', emissiveIntensity: 0.5 }),
      64,
    );
    this.papers = new Shards(
      new THREE.PlaneGeometry(0.2, 0.15),
      lit({ side: THREE.DoubleSide }),
      120,
    );
    this.smoke = new Shards(
      new THREE.IcosahedronGeometry(0.42, 2),
      lit({ roughness: 1 }),
      48,
      true,
    );
    this.veil.frustumCulled = false;
    this.veil.renderOrder = 11;
    this.veil.visible = false;
    this.group.add(
      this.veil,
      this.stars.mesh,
      this.papers.mesh,
      this.smoke.mesh,
    );
  }

  get active(): boolean {
    return this.on;
  }
  holds(id: string): boolean {
    return this.held.has(id);
  }

  start(d: Duel, from: Actor, to: Actor[], dist: number, calm: boolean): void {
    this.finish();
    this.on = true;
    this.veil.visible = true;
    this.calm = calm;
    this.t = 0;
    this.k = THREE.MathUtils.clamp(dist / 21, 1, 9);
    this.color = HAND_CARDS[d.card].color;
    this.actors = [from, ...to];
    for (const a of this.actors) this.beacon(a, a === from);
    const far = d.outcome === 'hit';
    if (d.card === 'swap' && far && to[0]) this.swap(from, to[0]);
    else if (d.card === 'gather' && far) this.gather(from, to);
    else if (d.card === 'cancel' && far) this.cancel(from, to);
    else for (const a of to) this.shoot(d, from, a);
    if (to.length === 0) this.cue(HIT, () => this.boom(from, d.card));
  }

  /**
   * 使う材質をひととおり、見えない大きさで描いておく。最初の攻防で
   * シェーダーの用意に引っかからないように。描いたら cool() でしまう。
   */
  warm(at: THREE.Vector3): void {
    const spare = { train: null as unknown as Train, id: '', x: at.x, z: at.z };
    const p = this.above(spare);
    this.shield(spare, spare);
    this.mirror(spare, spare);
    this.icon('strike', spare, 0);
    this.ring(p, '#ffffff', 1, 1);
    this.pillar(spare, '#ffffff');
    this.slash(p);
    this.fly(
      p,
      p.clone().setX(p.x + 1),
      0,
      1,
      this.card('strike', 1),
      '#fff',
      () => undefined,
    );
    this.fly(
      p,
      p.clone().setX(p.x + 1),
      0,
      1,
      this.orb('#fff'),
      '#fff',
      () => undefined,
    );
    for (const o of [
      ...this.pieces.map((q) => q.o),
      ...this.flights.flatMap((f) => [f.body, f.trail]),
    ]) {
      o.visible = true;
      o.scale.setScalar(1e-4);
      o.position.copy(at);
      o.traverse((c) => (c.frustumCulled = false));
      this.spare.add(o);
    }
    this.group.add(this.spare);
    this.pieces = [];
    this.flights = [];
    this.cues = [];
    for (const s of [this.stars, this.papers, this.smoke]) {
      s.mesh.count = 1;
      s.mesh.visible = true;
      s.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    }
    this.veil.visible = true; // 濃さ 0 なので見えない
  }

  /** 材質は捨てずに持っておく（捨てると、また用意が要る）。 */
  cool(): void {
    this.spare.visible = false;
    if (!this.on) this.veil.visible = false;
  }

  /** 途中でも終わらせる（次の手が始まったとき）。 */
  finish(): void {
    for (const id of [...this.held]) this.release(id);
    for (const a of this.actors) a.train.warp = a.train.zoom = 1;
    for (const f of this.flights) this.drop(f);
    for (const p of this.pieces) this.discard(p.o);
    this.flights = [];
    this.pieces = [];
    this.cues = [];
    this.actors = [];
    this.on = false;
    this.veil.visible = false;
  }

  // ------------------------------------------------------------ 筋書き
  private shoot(d: Duel, from: Actor, to: Actor): void {
    const { k } = this;
    const a = this.above(from);
    const b = this.above(to);
    const hit = d.outcome === 'mirror' ? BOUNCE : HIT;
    this.fly(a, b, LAUNCH, hit, this.card(d.card, 1.5 * k), this.color, () => {
      if (d.outcome === 'hit') {
        this.boom(to, d.card);
        this.after(d.card, from, to);
        return;
      }
      const c = d.outcome === 'guard' ? '#35b58f' : '#8fd0ff';
      this.ring(b, c, 3.2, 0.35);
      this.burst(b, [c, '#ffffff', '#ffe36b'], 44, 1);
      this.onImpact(0.35, c);
      if (d.outcome === 'mirror') {
        this.fly(
          b,
          a,
          hit,
          RETURN,
          this.card(d.card, 1.5 * k),
          '#8fd0ff',
          () => this.boom(from, d.card),
          0.5,
        );
        return;
      }
      // 防がれたカードは紙片になって散る
      this.tear(b, this.color, 26);
      this.scatterStars(b, 8);
    });
    if (d.outcome === 'guard') this.shield(from, to);
    if (d.outcome === 'mirror') this.mirror(from, to);
  }

  /** カードごとの追い打ち。 */
  private after(card: HandCardId, from: Actor, to: Actor): void {
    const p = this.above(to);
    const { k } = this;
    switch (card) {
      case 'steal': // うばったカードが手もとへ
        this.fly(
          p,
          this.above(from),
          HIT + 0.08,
          1.36,
          this.card('steal', 1.1 * k),
          '#d9a8ff',
          () => {
            this.burst(this.above(from), ['#d9a8ff', '#ffffff'], 26, 0.7);
            from.train.joy();
          },
          0.6,
        );
        break;
      case 'claim':
        this.money.burst('bill', to.x, to.z, 22);
        break;
      case 'takeover':
        this.money.burst('coin', to.x, to.z, 20);
        break;
      case 'cutter':
        this.slash(p);
        break;
      case 'rumor':
        for (let i = 0; i < 3; i++)
          this.cue(HIT + 0.06 + i * 0.13, () =>
            this.ring(p, i % 2 ? '#ffd27a' : this.color, 4.2, 0.45),
          );
        break;
      case 'invite':
        for (let i = 0; i < 12; i++)
          this.puff(p, i % 2 ? '#b8283c' : '#5b1020', 0.8);
        break;
      case 'slow':
        for (let i = 0; i < 9; i++) this.puff(p, '#c9b26a', 0.65);
        break;
      default:
        break;
    }
  }

  private swap(a: Actor, b: Actor): void {
    const cross = (x: Actor, y: Actor, color: string, side: number) => {
      this.hold(x);
      this.vanish(x, color);
      this.fly(
        this.above(x),
        this.above(y),
        LAUNCH,
        LAND,
        this.orb(color),
        color,
        () => {
          this.appear(x, color);
          this.ring(this.above(y), color, 3.4, 0.4);
        },
        0.75,
        side,
      );
    };
    cross(a, b, '#35d0ea', 1);
    cross(b, a, '#ffa640', -1);
    this.cue(LAND, () => this.onImpact(0.3, this.color));
  }

  private gather(from: Actor, to: Actor[]): void {
    this.ring(this.above(from), '#8fe0ff', 5, 0.5);
    this.icon('gather', from, 0.05);
    to.forEach((a, i) => {
      this.hold(a);
      this.pillar(a, '#8fe0ff');
      this.vanish(a, '#8fe0ff');
      this.fly(
        this.above(a),
        this.above(from),
        LAUNCH + 0.06,
        LAND + i * 0.06,
        this.orb('#8fe0ff'),
        '#8fe0ff',
        () => {
          this.appear(a, '#8fe0ff');
          if (i === 0) {
            this.pillar(from, '#ffe9a0', LAND);
            this.scatterStars(this.above(from), 16);
            this.onImpact(0.4, this.color);
          }
        },
        0.8,
        i % 2 ? 1 : -1,
      );
    });
  }

  /** 全員の頭の上の伝票が、いっせいに破れて散る。 */
  private cancel(from: Actor, to: Actor[]): void {
    this.cue(0.42, () =>
      this.ring(this.above(from), '#bcd4ff', 4 + this.reach(from, to), 0.4),
    );
    for (const a of [from, ...to]) {
      const p = this.above(a).add(new THREE.Vector3(0, 0.75 * this.k, 0));
      const mat = this.cardMat('cancel');
      for (const [i, geo] of HALF_GEO.entries()) {
        const s = i ? 1 : -1;
        const m = new THREE.Mesh(geo, mat);
        m.renderOrder = 15;
        this.piece(m, (t) => {
          const pop = outBack(smooth(t, 0.05, 0.38));
          const rip = Math.max(0, t - HIT);
          m.visible = t < 1.5;
          m.scale.setScalar(
            Math.max(0.01, 1.7 * this.k * pop * (1 - smooth(t, 1.25, 1.5))),
          );
          m.position
            .copy(p)
            .add(
              this.right
                .clone()
                .multiplyScalar(
                  s * (rip * 2.6 + (t > HIT ? 0.08 : 0)) * this.k,
                ),
            );
          m.position.y += (rip * 1.6 - rip * rip * 5.5) * this.k;
          m.quaternion.copy(this.facing);
          m.rotateZ(
            -s * rip * 2.4 +
              (t < HIT && t > 0.6 && !this.calm ? Math.sin(t * 90) * 0.05 : 0),
          );
        });
      }
      this.cue(HIT, () => {
        this.tear(p, '#4a6a9a', 16);
        this.burst(p, ['#ffffff', '#bcd4ff'], 24, 0.8);
        a.train.joy();
      });
    }
    this.cue(HIT, () => this.onImpact(0.35, '#ffffff'));
  }

  // ------------------------------------------------------------ 部品
  private boom(a: Actor, card: HandCardId): void {
    const p = this.above(a);
    this.ring(p, this.color, 4.4, 0.42);
    this.ring(p, '#ffffff', 2.8, 0.3);
    this.burst(p, [this.color, '#ffe36b', '#ffffff', '#ff8a3a'], 90, 1.25);
    this.scatterStars(p, 16);
    this.tear(p, this.color, 24);
    for (let i = 0; i < 9; i++)
      this.puff(p, i % 3 ? '#f6efe2' : '#cfc4b4', 0.72);
    this.icon(card, a, this.t);
    a.train.knock(this.calm ? 0.35 : 1);
    this.onImpact(0.75, this.color);
  }

  private count(n: number): number {
    return this.calm ? Math.ceil(n * 0.4) : n;
  }

  private burst(p: THREE.Vector3, c: string[], n: number, pow: number): void {
    const { k } = this;
    this.sparks.burst(
      p.x,
      p.y,
      p.z,
      c,
      this.count(n),
      4.4 * pow * k ** 0.8,
      6 * k ** 0.6,
      0.24 * k ** 0.9,
    );
  }

  private scatterStars(p: THREE.Vector3, n: number): void {
    const m = this.count(n);
    for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2 + Math.random() * 0.4;
      const s = (3.2 + Math.random() * 2.4) * this.k;
      this.stars.add(
        {
          p: p.clone(),
          v: new THREE.Vector3(
            Math.cos(a) * s,
            (2.4 + Math.random() * 2.6) * this.k,
            Math.sin(a) * s,
          ),
          spin: 7,
          life: 0.55 + Math.random() * 0.2,
          size: (0.9 + Math.random() * 0.9) * this.k,
          g: 9 * this.k,
        },
        i % 3 ? '#ffd23a' : '#fff6cf',
      );
    }
  }

  private tear(p: THREE.Vector3, color: string, n: number): void {
    const m = this.count(n);
    for (let i = 0; i < m; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (1.4 + Math.random() * 3.4) * this.k;
      this.papers.add(
        {
          p: p.clone(),
          v: new THREE.Vector3(
            Math.cos(a) * s,
            (1.5 + Math.random() * 4) * this.k,
            Math.sin(a) * s,
          ),
          spin: 9 + Math.random() * 8,
          life: 0.6 + Math.random() * 0.15,
          size: (0.8 + Math.random() * 0.9) * this.k,
          g: 7 * this.k,
        },
        i % 2 ? color : '#fffaf0',
      );
    }
  }

  private puff(p: THREE.Vector3, color: string, size: number): void {
    const a = Math.random() * Math.PI * 2;
    const s = (2 + Math.random() * 3.4) * this.k;
    this.smoke.add(
      {
        p: p.clone().add(new THREE.Vector3(0, -0.5 * this.k, 0)),
        v: new THREE.Vector3(
          Math.cos(a) * s,
          (0.6 + Math.random() * 2) * this.k,
          Math.sin(a) * s,
        ),
        spin: 1,
        life: 0.4 + Math.random() * 0.28,
        size: size * (0.8 + Math.random() * 0.7) * this.k,
        g: 0,
      },
      color,
    );
  }

  private fly(
    a: THREE.Vector3,
    b: THREE.Vector3,
    t0: number,
    t1: number,
    body: THREE.Object3D,
    color: string,
    land: () => void,
    lift = 1,
    side = 0,
  ): void {
    const len = a.distanceTo(b);
    const mid = a.clone().lerp(b, 0.5);
    // 弧の高さは 2 次曲線の制御点なので、見た目の倍にする
    mid.y += Math.min(20, 3 + len * 0.55) * lift;
    if (side)
      mid.add(
        new THREE.Vector3(a.z - b.z, 0, b.x - a.x)
          .normalize()
          .multiplyScalar(side * Math.min(9, 1.2 + len * 0.28)),
      );
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    const trail = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 48, 0.17 * this.k, 8),
      new THREE.ShaderMaterial({
        uniforms: {
          uHead: { value: 0 },
          uTail: { value: 0 },
          uC: {
            value: new THREE.Color(color).lerp(new THREE.Color('#ffd98a'), 0.3),
          },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vUv; varying float vF;
          void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.);
            vF=max(0.,dot(normalize(normalMatrix*normal),normalize(-mv.xyz)));
            gl_Position=projectionMatrix*mv; }`,
        fragmentShader: `varying vec2 vUv; varying float vF;
          uniform float uHead,uTail; uniform vec3 uC;
          void main(){ float w=(vUv.x-uTail)/max(.001,uHead-uTail);
            if(w<0.||w>1.) discard;
            float f=clamp(vF,0.,1.); float a=w*w*pow(f,1.2);
            gl_FragColor=vec4(mix(uC,vec3(1.),w*w*pow(f,3.)*.75)*a*2.2,1.); }`,
      }),
    );
    trail.renderOrder = 13;
    trail.frustumCulled = false;
    this.group.add(trail, body);
    this.flights.push({
      curve,
      t0,
      t1,
      body,
      trail,
      color,
      done: false,
      land,
    });
  }

  private shield(from: Actor, to: Actor): void {
    const p = this.front(from, to);
    const mat = new THREE.MeshStandardMaterial({
      color: '#4fd6ac',
      emissive: '#1f8f6c',
      emissiveIntensity: 0.55,
      metalness: 0.2,
      roughness: 0.25,
      transparent: true,
    });
    const m = new THREE.Mesh(SHIELD_GEO, [
      mat,
      new THREE.MeshStandardMaterial({
        color: '#ffcf4a',
        emissive: '#b87a00',
        emissiveIntensity: 0.5,
        metalness: 0.4,
        roughness: 0.3,
        transparent: true,
      }),
    ]);
    const badge = new THREE.Mesh(STAR_GEO, m.material[1]);
    badge.position.z = 0.14;
    badge.scale.setScalar(2.4);
    badge.renderOrder = 15;
    m.add(badge);
    m.renderOrder = 15;
    const gone = 1.2;
    this.piece(m, (t) => {
      const pulse = t > HIT ? Math.max(0, 1 - (t - HIT) / 0.22) : 0;
      m.visible = t > 0.42 && t < gone;
      m.position.copy(p);
      m.quaternion.copy(this.facing);
      m.scale.setScalar(
        Math.max(
          0.01,
          1.15 * this.k * outBack(smooth(t, 0.42, 0.7)) * (1 + pulse * 0.28),
        ),
      );
      if (!this.calm) mat.emissiveIntensity = 0.55 + pulse * 1.6;
    });
    this.cue(gone, () => {
      this.tear(p, '#4fd6ac', 20);
      this.burst(p, ['#4fd6ac', '#ffe36b', '#ffffff'], 30, 0.8);
      to.train.joy();
    });
  }

  private mirror(from: Actor, to: Actor): void {
    const p = this.front(from, to);
    const g = new THREE.Group();
    const glass = new THREE.Mesh(
      new THREE.CircleGeometry(0.8, 40),
      new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `varying vec2 vUv; uniform float uT;
          void main(){ float d=vUv.x+vUv.y*.6;
            vec3 c=mix(vec3(.28,.56,.86),vec3(.78,.93,1.),vUv.y);
            c+=smoothstep(.09,.0,abs(d-.55))*.35+smoothstep(.03,.0,abs(d-.74))*.3;
            c+=smoothstep(.16,.0,abs(d-uT))*.8;
            gl_FragColor=vec4(min(c,vec3(1.25)),1.);
            #include <colorspace_fragment>
          }`,
        transparent: true,
      }),
    );
    const gold = new THREE.MeshStandardMaterial({
      color: '#ffc63a',
      emissive: '#a86a00',
      emissiveIntensity: 0.4,
      metalness: 0.5,
      roughness: 0.25,
      transparent: true,
    });
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.84, 0.11, 10, 40),
      gold,
    );
    const grip = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.1, 0.5, 4, 10),
      gold,
    );
    grip.position.y = -1.25;
    g.add(glass, rim, grip);
    for (const m of g.children) m.renderOrder = 15;
    this.piece(g, (t) => {
      const pulse = t > BOUNCE ? Math.max(0, 1 - (t - BOUNCE) / 0.25) : 0;
      const out = 1 - smooth(t, 1.2, 1.4);
      g.visible = t > 0.32 && out > 0.01;
      g.position.copy(p);
      g.quaternion.copy(this.facing);
      g.rotateY((1 - smooth(t, 0.32, 0.6)) * 3.1);
      g.rotateZ(pulse * 0.25);
      g.scale.setScalar(
        Math.max(0.01, 1.1 * this.k * out * (1 + pulse * 0.25)),
      );
      glass.material.uniforms.uT.value = (t - BOUNCE) * 4;
    });
  }

  /** 使ったカードの絵が、相手の頭上に大きく出る。 */
  private icon(id: string, a: Actor, t0: number): void {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.iconTex(id),
        transparent: true,
        depthTest: false,
      }),
    );
    s.renderOrder = 18;
    const drop = id === 'strike' || id === 'claim';
    this.piece(s, (t) => {
      const u = (t - t0) / 0.7;
      const e = outBack(Math.min(1, u * 3.2));
      s.position.set(
        a.x,
        (2.6 + (drop ? (1 - e) * 2.4 : e * 0.5)) * this.k,
        a.z,
      );
      s.scale.setScalar(
        Math.max(0.01, 2.1 * this.k * (drop ? Math.min(1, u * 8) : e)),
      );
      s.material.rotation =
        id === 'slow' || id === 'rumor' ? Math.sin(u * 14) * 0.14 : 0;
      s.material.opacity = Math.min(1, (1 - u) * 5);
      s.visible = u >= 0 && u < 1;
    });
  }

  private ring(p: THREE.Vector3, color: string, r: number, dur: number): void {
    const t0 = this.t;
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    m.renderOrder = 13;
    m.position.set(p.x, 0.5, p.z);
    this.piece(m, (t) => {
      const u = (t - t0) / dur;
      m.visible = u < 1;
      m.scale.setScalar(Math.max(0.01, r * this.k * (1 - (1 - u) ** 2.4)));
      m.material.opacity = Math.max(0, 1 - u);
    });
  }

  /** 光の柱。 */
  private pillar(a: Actor, color: string, t0 = 0): void {
    const m = this.column(color, 0.75, 5);
    m.position.set(a.x, 2.5 * this.k, a.z);
    this.piece(m, (t) => {
      const u = (t - t0) / 0.55;
      m.visible = u > 0 && u < 1;
      const w = Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
      m.scale.set(this.k * w, this.k, this.k * w);
    });
  }

  /** 攻め手と受け手の足もとを照らす目じるし。 */
  private beacon(a: Actor, attacker: boolean): void {
    const m = this.column(attacker ? '#ffe9a0' : this.color, 1, 1.5);
    this.piece(m, (t) => {
      const w = smooth(t, 0, 0.2) * (1 - smooth(t, 1.2, 1.5));
      m.visible = w > 0.01;
      m.position.set(a.x, 0.75 * this.k, a.z);
      m.scale.setScalar(this.k * w);
    });
  }

  private column(color: string, r: number, h: number) {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, h, 28, 1, true),
      new THREE.ShaderMaterial({
        uniforms: { uC: { value: new THREE.Color(color) } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying float vY; void main(){ vY=uv.y;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `varying float vY; uniform vec3 uC;
          void main(){ gl_FragColor=vec4(uC*pow(clamp(1.-vY,0.,1.),1.7)*.8,1.); }`,
      }),
    );
    m.renderOrder = 12;
    return m;
  }

  /** 取引線を断つ、ななめの一閃。 */
  private slash(p: THREE.Vector3): void {
    const t0 = this.t;
    const s = new THREE.Shape();
    s.moveTo(-2.6, 0);
    s.quadraticCurveTo(0, 0.24, 2.6, 0);
    s.quadraticCurveTo(0, -0.24, -2.6, 0);
    const m = new THREE.Mesh(
      new THREE.ShapeGeometry(s),
      new THREE.MeshBasicMaterial({
        color: '#ffd7e8',
        transparent: true,
        depthTest: false,
        side: THREE.DoubleSide,
      }),
    );
    m.renderOrder = 17;
    this.piece(m, (t) => {
      const u = (t - t0) / 0.42;
      m.visible = u < 1;
      m.position.copy(p);
      m.quaternion.copy(this.facing);
      m.rotateZ(0.7);
      m.scale.set(
        this.k * outBack(Math.min(1, u * 3)),
        this.k * Math.max(0.01, 1 - u),
        1,
      );
    });
  }

  private vanish(a: Actor, color: string): void {
    this.piece(new THREE.Group(), (t) => {
      if (this.held.has(a.id))
        a.train.warp = Math.max(0.02, 1 - smooth(t, 0.1, LAUNCH + 0.04));
    });
    this.cue(LAUNCH, () => this.burst(this.above(a), [color, '#fff'], 26, 0.7));
  }
  private appear(a: Actor, color: string): void {
    const t0 = this.t;
    this.release(a.id);
    a.train.warp = 0.02;
    this.piece(new THREE.Group(), (t) => {
      a.train.warp = Math.max(0.02, outBack(Math.min(1, (t - t0) / 0.3)));
    });
    const { x, y } = a.train.head;
    this.burst(new THREE.Vector3(x, 1, y), [color, '#ffffff'], 44, 1);
  }
  private hold(a: Actor): void {
    this.held.add(a.id);
  }
  private release(id: string): void {
    if (this.held.delete(id)) this.onLand(id);
  }

  private above(a: Actor): THREE.Vector3 {
    return new THREE.Vector3(a.x, 1.15 * this.k ** 0.5, a.z);
  }
  /** 受け手の、攻め手側の少し手前。 */
  private front(from: Actor, to: Actor): THREE.Vector3 {
    const p = this.above(to);
    const d = this.above(from).sub(p).setY(0);
    if (d.lengthSq() < 0.01) d.set(-1, 0, 0);
    return p
      .addScaledVector(d.normalize(), 0.7 * this.k)
      .setY(p.y + 0.45 * this.k);
  }
  private reach(from: Actor, to: Actor[]): number {
    return (
      Math.max(0, ...to.map((a) => Math.hypot(a.x - from.x, a.z - from.z))) /
      this.k
    );
  }

  private card(id: HandCardId, size: number): THREE.Object3D {
    const m = new THREE.Mesh(CARD_GEO, this.cardMat(id));
    m.userData.size = size;
    m.renderOrder = 16;
    return m;
  }
  private orb(color: string): THREE.Object3D {
    const m = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.34, 3),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45),
        transparent: true,
      }),
    );
    m.userData.size = this.k;
    m.userData.orb = true;
    m.renderOrder = 16;
    return m;
  }
  private cardMat(id: HandCardId): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      map: this.face(id),
      color: '#e6e6e6',
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
    });
  }

  private readonly images = new Map<string, HTMLImageElement>();
  private image(id: string): HTMLImageElement {
    let im = this.images.get(id);
    if (!im) {
      im = new Image();
      im.src = `${import.meta.env.BASE_URL}img/ic_${id}.webp`;
      this.images.set(id, im);
    }
    return im;
  }
  /** 先に絵を読んでおく（初めての攻防で白いカードを飛ばさない）。 */
  preload(): void {
    for (const c of Object.values(HAND_CARDS))
      if (c.group === 'attack' || c.group === 'guard' || c.id === 'swap')
        this.image(c.id);
  }
  private iconTex(id: string): THREE.Texture {
    let t = this.icons.get(id);
    if (!t) {
      const im = this.image(id);
      t = new THREE.Texture(im);
      t.colorSpace = THREE.SRGBColorSpace;
      const ready = () => (t!.needsUpdate = true);
      if (im.complete) ready();
      else im.addEventListener('load', ready, { once: true });
      this.icons.set(id, t);
    }
    return t;
  }

  /** カードの面。帯の色と絵と名前。 */
  private face(id: HandCardId): THREE.CanvasTexture {
    const had = this.faces.get(id);
    if (had) return had;
    const def = HAND_CARDS[id];
    const cv = document.createElement('canvas');
    cv.width = TEX.w;
    cv.height = TEX.h;
    const x = cv.getContext('2d')!;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const im = this.image(id);
    const box = (c: string, m: number, y0: number, y1: number, r: number) => {
      x.fillStyle = c;
      x.beginPath();
      x.roundRect(m, y0, TEX.w - m * 2, y1 - y0, r);
      x.fill();
    };
    const paint = () => {
      x.fillStyle = '#fffdf4';
      x.fillRect(0, 0, TEX.w, TEX.h);
      box(def.color, 12, 12, TEX.h - 12, 24);
      box('#fff6de', 24, 24, TEX.h - 92, 16);
      if (im.complete && im.naturalWidth) x.drawImage(im, 26, 38, 204, 204);
      x.fillStyle = '#ffffff';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      let px = 40;
      do x.font = `800 ${px}px "M PLUS Rounded 1c", sans-serif`;
      while (x.measureText(def.name).width > TEX.w - 36 && --px > 16);
      x.fillText(def.name, TEX.w / 2, TEX.h - 50);
      tex.needsUpdate = true;
    };
    paint();
    if (!im.complete) im.addEventListener('load', paint, { once: true });
    this.faces.set(id, tex);
    return tex;
  }

  // ------------------------------------------------------------ 進行
  private readonly facing = new THREE.Quaternion();
  private readonly right = new THREE.Vector3(1, 0, 0);

  private cue(at: number, run: () => void): void {
    this.cues.push({ at, run });
  }
  private piece(o: THREE.Object3D, step: (t: number) => void): void {
    this.group.add(o);
    step(this.t);
    this.pieces.push({ o, step });
  }
  private discard(o: THREE.Object3D): void {
    this.group.remove(o);
    o.traverse((c) => {
      if (!(c instanceof THREE.Mesh || c instanceof THREE.Sprite)) return;
      const shared =
        c instanceof THREE.Sprite ||
        c.geometry === CARD_GEO ||
        c.geometry === SHIELD_GEO ||
        c.geometry === STAR_GEO ||
        HALF_GEO.includes(c.geometry);
      if (!shared) c.geometry.dispose();
      for (const m of [c.material].flat() as THREE.Material[]) m.dispose();
    });
  }
  private drop(f: Flight): void {
    this.discard(f.trail);
    this.discard(f.body);
  }

  /** 幕の濃さと、照らす場所。 */
  private shade(camera: THREE.PerspectiveCamera): void {
    const u = this.veil.material.uniforms;
    u.uA.value =
      0.62 * smooth(this.t, 0, 0.22) * (1 - smooth(this.t, 1.2, DUEL_END));
    u.uAspect.value = camera.aspect;
    for (const [i, s] of (u.uS.value as THREE.Vector3[]).entries()) {
      const a = this.actors[i];
      if (!a) {
        s.set(9, 9, 0.1);
        continue;
      }
      const p = this.above(a);
      const far = p.distanceTo(camera.position);
      p.project(camera);
      s.set(
        p.x,
        p.y,
        (2.5 * this.k * camera.projectionMatrix.elements[5]) / far,
      );
    }
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    this.stars.update(dt);
    this.papers.update(dt);
    this.smoke.update(dt);
    if (!this.on) return;
    this.t += dt;
    const { t } = this;
    this.shade(camera);
    // 引いた画面では、関わる列車も大きくして誰と誰かを見せる
    const grow = smooth(t, 0, 0.25) * (1 - smooth(t, 1.28, DUEL_END));
    for (const a of this.actors)
      a.train.zoom = 1 + Math.max(0, this.k * 0.6 - 1) * grow;
    this.facing.copy(camera.quaternion);
    this.right.set(1, 0, 0).applyQuaternion(this.facing);

    for (const f of [...this.flights]) {
      const u = (t - f.t0) / (f.t1 - f.t0);
      const e = u <= 0 ? 0 : u >= 1 ? 1 : u * u * (2.2 - 1.2 * u);
      f.curve.getPoint(e, f.body.position);
      const { size, orb } = f.body.userData as { size: number; orb?: boolean };
      const rise = f.t0 > 0.5 ? 1 : outBack(smooth(t, 0, f.t0));
      f.body.visible = u < 1 && (!orb || u > 0);
      f.body.scale.setScalar(Math.max(0.01, size * rise));
      if (!orb) {
        // 頭上でかまえ、回りながら飛ぶ
        f.body.position.y += (1 - e) * 0.9 * this.k * (f.t0 > 0.5 ? 0 : 1);
        f.body.quaternion.copy(this.facing);
        f.body.rotateZ(-e * Math.PI * (this.calm ? 2 : 4));
      }
      const uni = f.trail.material.uniforms;
      uni.uHead.value = e;
      uni.uTail.value = Math.max(0, u >= 1 ? 0.4 + (u - 1) * 1.6 : e - 0.6);
      f.trail.visible = u > 0 && uni.uTail.value < 1;
      if (u > 0 && u < 1 && !this.calm) this.glitter(f);
      if (u >= 1 && !f.done) {
        f.done = true;
        f.land();
      }
    }
    for (const c of [...this.cues])
      if (t >= c.at) {
        this.cues.splice(this.cues.indexOf(c), 1);
        c.run();
      }
    for (const p of this.pieces) p.step(t);
    if (t >= DUEL_END) this.finish();
  }

  /** 飛ぶカードからこぼれる光。 */
  private glitter(f: Flight): void {
    const c = [new THREE.Color(f.color), new THREE.Color('#ffffff')];
    const { x, y, z } = f.body.position;
    const s = this.k;
    this.sparks.emit(3, (i) => ({
      p: [
        x + (Math.random() - 0.5) * 0.5 * s,
        y + (Math.random() - 0.5) * 0.5 * s,
        z + (Math.random() - 0.5) * 0.5 * s,
      ],
      v: [(Math.random() - 0.5) * s, Math.random() * s, 0],
      c: c[i % 2],
      life: 0.45,
      size: 0.2 * s,
      g: 2,
    }));
  }

  dispose(): void {
    this.finish();
    for (const o of [...this.spare.children]) this.discard(o);
    this.veil.geometry.dispose();
    this.veil.material.dispose();
    for (const t of [...this.faces.values(), ...this.icons.values()])
      t.dispose();
    for (const s of [this.stars, this.papers, this.smoke]) {
      s.mesh.geometry.dispose();
      (s.mesh.material as THREE.Material).dispose();
      s.mesh.dispose();
    }
  }
}
