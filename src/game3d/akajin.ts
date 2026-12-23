import * as THREE from 'three';
import { FORMS, type AkajinForm, type Mischief } from '@/game/akajin';
import { ACT_TIME, MORPH_AT } from '@/game/akajinShow';
import { formatMan } from '@/game/format';
import { sfx } from '@/audio/sfx';
import type { Assets } from './assets';
import type { Money, Sparks } from './effects';
import { Shards } from './duel';
import type { Imp } from './imp';
import type { Train } from './Train';

const { smoothstep: smooth, lerp } = THREE.MathUtils;
const outBack = (t: number) =>
  t >= 1 ? 1 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
/** a→b の間で 0→1→0 と山をえがく。 */
const hump = (t: number, a: number, b: number) =>
  t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI);

/** 芝居の舞台は、列車の少し上。 */
const STAGE = { y: 1.5, z: 0.55 };
/** 舞台に立つときの大きさ。背の高い姿は、画面に収まるよう小さめに。 */
const sizeOf = (imp: Imp) => Math.min(1.25, 1.85 / imp.top);

export type Where = { x: number; z: number };
export type Cast = {
  imp: Imp;
  /** とりつかれている社長の列車。 */
  train: Train;
  /** 道づれになる会社の列車。 */
  hits: Train[];
  /** 叩き売られる店。 */
  shop: Where | null;
  /** 飛ばされた先。 */
  to: Where | null;
  /** カメラの遠さ（道づれの全員を収めるとき）。 */
  dist?: number;
};

const CARD = new THREE.PlaneGeometry(0.85, 0.85);
const LINKS = 220;

/** アカジンの悪さと変身の芝居。どの悪さも、盤面の上で実演する。 */
export class AkajinShow {
  readonly group = new THREE.Group();
  /** 注目してほしい場所と、カメラの寄り。 */
  readonly focus = new THREE.Vector3();
  zoom = 11;
  pitch = 0.6;
  /** 引いた画面でも見えるようにする倍率。 */
  private k = 1;
  private t = 0;
  private end = 0;
  private m: Mischief | null = null;
  private cast: Cast | null = null;
  private cues: { at: number; run: () => void }[] = [];
  private acts: ((t: number, dt: number) => void)[] = [];
  private held = false;
  private shopHeld = false;
  private readonly from = new THREE.Vector3();
  private readonly home = new THREE.Vector3();
  private readonly smoke: Shards;
  private readonly papers: Shards;
  private readonly ball: THREE.Group;
  private readonly card: THREE.Mesh;
  private readonly links: THREE.InstancedMesh[];
  private readonly o = new THREE.Object3D();

  /** 揺れと閃光。 */
  onImpact: (power: number, color: string) => void = () => undefined;
  /** お金の増減を見せるとき。 */
  onMoney: () => void = () => undefined;
  /** 列車・店を、新しい状態に置いてよい。 */
  onLand: (id: string) => void = () => undefined;
  onShop: () => void = () => undefined;
  onGray: () => void = () => undefined;
  onText: (text: string, good: boolean, x: number, z: number) => void = () =>
    undefined;

  constructor(
    assets: Assets,
    private readonly sparks: Sparks,
    private readonly money: Money,
  ) {
    const lit = (o: THREE.MeshStandardMaterialParameters) =>
      new THREE.MeshStandardMaterial({ transparent: true, ...o });
    this.smoke = new Shards(
      new THREE.IcosahedronGeometry(0.42, 2),
      lit({ roughness: 1 }),
      90,
      true,
    );
    this.papers = new Shards(
      new THREE.PlaneGeometry(0.2, 0.15),
      lit({ roughness: 0.6, side: THREE.DoubleSide }),
      120,
    );
    this.ball = assets.make('ak_debt');
    this.card = new THREE.Mesh(
      CARD,
      new THREE.MeshStandardMaterial({
        map: new THREE.TextureLoader().load(
          `${import.meta.env.BASE_URL}img/ic_card.webp`,
          (t) => (t.colorSpace = THREE.SRGBColorSpace),
        ),
        alphaTest: 0.5,
        side: THREE.DoubleSide,
      }),
    );
    this.ball.visible = this.card.visible = false;
    this.links = assets.pool('ak_link', LINKS);
    for (const l of this.links) l.visible = false;
    this.group.add(
      this.smoke.mesh,
      this.papers.mesh,
      this.ball,
      this.card,
      ...this.links,
    );
  }

  get active(): boolean {
    return this.m != null;
  }
  /** 変身の間は、あたりを暗くする。 */
  get dark(): boolean {
    return (
      this.m?.act === 'morph' && this.m.form !== 'black' && this.t < this.end
    );
  }
  holds(id: string): boolean {
    return this.held && this.m?.playerId === id;
  }
  get holdsShops(): boolean {
    return this.shopHeld;
  }

  start(m: Mischief, was: AkajinForm, cast: Cast): void {
    this.finish();
    this.m = m;
    this.cast = cast;
    this.t = 0;
    this.end = ACT_TIME[m.act];
    this.held = m.act === 'fly';
    this.shopHeld = m.act === 'sell' && cast.shop != null;
    const { imp, train } = cast;
    this.k = THREE.MathUtils.clamp((cast.dist ?? 13) / 13, 1, 5);
    for (const t of cast.hits.length ? [train, ...cast.hits] : [])
      t.zoom = Math.max(1, this.k * 0.8);
    imp.setForm(was);
    imp.setMood('grin');
    this.from.copy(imp.group.position);
    this.stageAt(train.head.x, train.head.y);
    this.zoom = 11;
    this.pitch = 0.6;
    this.cue(0, () => sfx.boing());
    this[m.act](m, cast);
    if (m.ends && m.act !== 'burst' && m.act !== 'morph')
      this.cue(this.end - 0.3, () => this.become('normal', 14));
  }

  /** 途中でも終わらせる（次の番へ進んだとき）。 */
  finish(): void {
    const { m, cast } = this;
    if (!m || !cast) return;
    // 見せていない結果は、ここでまとめて反映する
    const rest = this.cues;
    this.cues = [];
    this.m = null;
    this.acts = [];
    for (const c of rest) if (c.run === this.pay) c.run();
    this.release(m.playerId);
    this.ball.visible = this.card.visible = false;
    for (const l of this.links) l.visible = false;
    cast.train.lift = cast.train.spin = 0;
    for (const t of [cast.train, ...cast.hits]) t.zoom = 1;
    cast.imp.rest();
    cast.imp.setMood('grin');
    this.cast = null;
  }

  update(dt: number): void {
    this.smoke.update(dt);
    this.papers.update(dt);
    if (!this.m || !this.cast) return;
    this.t += dt;
    const { t } = this;
    const { imp } = this.cast;
    // 舞台へ飛び乗る
    const k = smooth(t, 0, 0.38);
    imp.group.position.lerpVectors(this.from, this.home, k);
    imp.group.position.y +=
      Math.sin(k * Math.PI) * 1.3 + Math.sin(t * 5) * 0.05;
    // 上から見下ろすので、顔を少し上へ向ける
    imp.group.rotation.set(-0.3 * k * Math.min(2, this.k), 0, 0);
    imp.group.scale.setScalar(lerp(0.85, sizeOf(imp) * this.k, k));
    for (const c of this.cues.filter((c) => c.at <= t)) c.run();
    this.cues = this.cues.filter((c) => c.at > t);
    for (const a of this.acts) a(t, dt);
  }

  // ------------------------------------------------------------ 道具
  private readonly pay = (): void => this.onMoney();
  private cue(at: number, run: () => void): void {
    this.cues.push({ at, run });
  }
  private stageAt(x: number, z: number): void {
    this.home.set(x, STAGE.y * this.k, z + STAGE.z);
    this.focus.set(x, 1.35, z + 1.1);
  }
  private release(id: string): void {
    const { held, shopHeld } = this;
    this.held = this.shopHeld = false;
    if (held) this.onLand(id);
    if (shopHeld) this.onShop();
  }
  private spot(up = 0.7): THREE.Vector3 {
    const p = this.cast!.imp.group.position;
    return new THREE.Vector3(p.x, p.y + up, p.z);
  }
  private puff(p: THREE.Vector3, color: string, n: number, power = 3.4): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = power * (0.4 + Math.random() * 0.8);
      this.smoke.add(
        {
          p: p.clone(),
          v: new THREE.Vector3(
            Math.cos(a) * s,
            (Math.random() - 0.2) * power,
            Math.sin(a) * s,
          ),
          life: 0.55 + Math.random() * 0.45,
          size: 0.7 + Math.random() * 0.7,
          spin: 2,
          g: -0.6,
        },
        i % 3 ? color : '#ffffff',
      );
    }
  }
  private shred(p: THREE.Vector3, colors: string[], n: number): void {
    for (let i = 0; i < n; i++)
      this.papers.add(
        {
          p: p.clone(),
          v: new THREE.Vector3(
            (Math.random() - 0.5) * 6,
            2 + Math.random() * 4,
            (Math.random() - 0.5) * 6,
          ),
          life: 1.2 + Math.random() * 0.7,
          size: 0.8 + Math.random() * 0.8,
          spin: 5 + Math.random() * 6,
          g: 5,
        },
        colors[i % colors.length],
      );
  }
  private become(f: AkajinForm, n: number): void {
    const { color } = FORMS[f];
    this.cast!.imp.setForm(f);
    this.puff(this.spot(), color, n);
  }
  private glitter(colors: string[], n: number, power = 5): void {
    const p = this.spot();
    this.sparks.burst(p.x, p.y, p.z, colors, n, power, 5, 0.22);
  }

  // ------------------------------------------------------------ 変身
  private morph(m: Mischief, { imp, train }: Cast): void {
    const lucky = m.form === 'black';
    const { color } = FORMS[m.form];
    this.zoom = 8.6;
    this.pitch = 0.42;
    this.focus.y = 1.5;
    this.cue(0.35, () => {
      sfx.brew();
      imp.setMood('shock');
    });
    // 体からあふれる気が、だんだん激しくなる
    for (let i = 0; i < 16; i++)
      this.cue(0.4 + 1.3 * (1 - 0.86 ** i), () => {
        this.puff(this.spot(0.5), i % 2 ? color : '#2b1030', 2, 2);
        this.onImpact(0.12 + i * 0.022, color);
      });
    this.cue(MORPH_AT, () => {
      sfx.morph(lucky);
      this.become(m.form, 30);
      imp.setMood('laugh');
      this.glitter([color, '#ffffff', '#ffe36b'], 160, 8);
      this.onImpact(1.1, color);
      train.knock(0.7);
      this.zoom = 9.6;
    });
    this.cue(MORPH_AT + 0.55, () =>
      sfx.cackle(m.form === 'big' ? 0.62 : lucky ? 1.5 : 1),
    );
    this.cue(MORPH_AT + 1.5, () => imp.setMood(lucky ? 'laugh' : 'grin'));
    this.acts.push((t) => {
      const w = smooth(t, 0.35, MORPH_AT);
      const u = t - MORPH_AT;
      if (u < 0) {
        // もだえながら、ふくらみ、回りだす
        imp.arms.l = imp.arms.r = lerp(-0.6, 1.15, w);
        imp.stretch = Math.sin(t * 34) * 0.16 * w;
        imp.body.rotation.y = w ** 3 * Math.PI * 6;
        imp.body.scale.setScalar(1 + w * 0.3);
        imp.body.position.y = w * 0.5;
        return;
      }
      imp.body.rotation.y = 0;
      imp.body.position.y = 0.5 * (1 - smooth(u, 0.2, 0.7));
      imp.body.scale.setScalar(0.3 + 1.0 * outBack(Math.min(1, u / 0.45)));
      imp.stretch =
        Math.exp(-u * 4) * Math.sin(u * 22) * 0.35 +
        Math.abs(Math.sin(u * 11)) * 0.05 * hump(u, 0.55, 1.5);
      imp.arms.l = 0.85 + Math.sin(u * 13) * 0.25;
      imp.arms.r = 0.85 - Math.sin(u * 13) * 0.25;
    });
  }

  // ------------------------------------------------------------ 悪さ
  private waste(_: Mischief, { imp, train }: Cast): void {
    const big = imp.form === 'big';
    const beats = big ? [0.75, 1.15, 1.55] : [0.75, 1.25];
    this.cue(0.45, () => {
      imp.setMood('laugh');
      sfx.cackle(big ? 0.62 : 1.15);
    });
    this.cue(beats[0], this.pay);
    for (const at of beats)
      this.cue(at, () => {
        const p = this.spot();
        if (big) sfx.slam();
        this.shred(p, ['#ffffff', '#cfeecb', '#ffd9d3'], big ? 26 : 14);
        this.money.burst('bill', p.x, p.z, big ? 16 : 8);
        this.onImpact(big ? 0.7 : 0.25, '#e8402f');
        train.knock(big ? 0.9 : 0.35);
      });
    this.acts.push((t) => {
      const hop = beats.reduce((s, b) => s + hump(t, b - 0.32, b), 0);
      const land = beats.reduce((s, b) => s + hump(t, b, b + 0.2), 0);
      imp.body.position.y = hop * (big ? 0.95 : 0.6);
      imp.stretch = hop * 0.14 - land * 0.28;
      // 左右の手で、かわるがわる札束をばらまく
      const side = Math.sin(t * 12);
      imp.arms.l = t < 0.4 ? -0.6 : 0.5 + side * 0.8;
      imp.arms.r = t < 0.4 ? -0.6 : 0.5 - side * 0.8;
      imp.body.rotation.z = side * 0.09;
    });
  }

  private drop(_: Mischief, { imp }: Cast): void {
    this.card.visible = true;
    this.cue(1.15, () => {
      sfx.rip();
      imp.setMood('laugh');
      this.card.visible = false;
      this.shred(this.card.position, ['#ffcf3a', '#ffffff', '#f08a24'], 34);
      this.onImpact(0.3, '#ffcf3a');
    });
    this.cue(1.3, () => sfx.cackle(1.2));
    this.acts.push((t) => {
      const up = smooth(t, 0.3, 0.7);
      const p = this.spot(imp.top + 0.5);
      this.card.position.set(p.x, lerp(p.y - 1.2, p.y, up), p.z + 0.3);
      this.card.scale.setScalar(0.2 + up);
      this.card.rotation.set(-0.35, t * 5 * (1 - up), Math.sin(t * 30) * 0.05);
      // 頭の上で両手につかみ、左右にひきさく
      const tear = smooth(t, 1.05, 1.2);
      imp.arms.l = imp.arms.r = lerp(lerp(-0.6, 1.25, up), 0.35, tear);
      imp.stretch = hump(t, 0.9, 1.15) * -0.16 + hump(t, 1.15, 1.45) * 0.2;
    });
  }

  private sell(m: Mischief, { imp, train, shop }: Cast): void {
    if (!shop) return this.waste(m, { imp, train, hits: [], shop, to: null });
    const x = shop.x;
    const z = shop.z;
    const start = this.home.clone();
    const top = new THREE.Vector3(x, 1.25, z + 0.1);
    this.cue(0.4, () => {
      imp.setMood('laugh');
      sfx.whistle();
    });
    this.cue(1.25, () => {
      sfx.slam();
      this.onImpact(0.6, '#e8402f');
      this.puff(new THREE.Vector3(x, 0.5, z), '#d9c7a8', 8, 2.4);
    });
    // もう一度とびあがり、店ごとたたきつぶす
    this.cue(2, () => {
      this.shopHeld = false;
      this.onShop();
      sfx.crash();
      this.onImpact(1, '#e8402f');
      this.puff(new THREE.Vector3(x, 0.6, z), '#d9c7a8', 26, 4.4);
      this.shred(
        new THREE.Vector3(x, 1, z),
        ['#e8402f', '#fff', '#ffcf3a'],
        40,
      );
      this.money.burst('coin', x, z, 14);
      this.onText(`+${formatMan(m.cash)}`, true, x, z);
    });
    this.cue(2.25, () => sfx.cackle(0.62));
    this.acts.push((t) => {
      const go = smooth(t, 0.45, 1.25);
      this.home.lerpVectors(start, top, go);
      this.focus.set(lerp(start.x, x, go), 0.9, lerp(start.z, z, go) + 0.6);
      const far = Math.min(2.4, start.distanceTo(top) * 0.12 + 1);
      imp.body.position.y =
        hump(t, 0.45, 1.25) * far +
        hump(t, 1.4, 2) * 1.1 -
        smooth(t, 1.94, 2) * 1.1;
      imp.stretch =
        hump(t, 1.25, 1.42) * -0.35 +
        hump(t, 1.5, 1.98) * 0.18 +
        hump(t, 2, 2.3) * -0.4;
      imp.body.rotation.x = go < 1 ? go * Math.PI * 2 : 0;
      imp.arms.l = imp.arms.r = t < 0.4 ? -0.6 : 1 + Math.sin(t * 20) * 0.2;
    });
  }

  private sleep(_: Mischief, { imp }: Cast): void {
    this.cue(0.4, () => {
      imp.setMood('sleep');
      sfx.snore();
    });
    for (const at of [0.7, 1.25])
      this.cue(at, () =>
        this.onText('Z z z…', true, this.home.x + 0.5, this.home.z - 0.6),
      );
    this.acts.push((t) => {
      const lie = smooth(t, 0.35, 0.75);
      imp.body.rotation.z = -lie * 0.42;
      imp.stretch = Math.sin(t * 3.4) * 0.1 * lie - lie * 0.06;
      imp.arms.l = imp.arms.r = lerp(-0.6, -1.2, lie);
    });
  }

  private poor(_: Mischief, { imp }: Cast): void {
    this.cue(0.4, () => imp.setMood('shock'));
    this.cue(0.95, () => {
      sfx.minus();
      this.shred(this.spot(0.4), ['#c9c2b2', '#8f8877'], 7);
    });
    this.acts.push((t) => {
      // さかさにふっても、何も出ない
      const shake = hump(t, 0.4, 1.1);
      const slump = smooth(t, 1.05, 1.3);
      imp.body.position.x = Math.sin(t * 40) * 0.09 * shake;
      imp.arms.l = imp.arms.r = lerp(0.7, -1.2, slump);
      imp.stretch = -0.2 * slump;
    });
  }

  private debt(m: Mischief, { imp, train }: Cast): void {
    // 額が大きいほど玉も大きい
    const size = 0.75 + Math.min(3, Math.log2(1 + m.debt / 1_500_000)) * 0.38;
    const hit = 1.7;
    this.zoom = 13;
    this.focus.y = 2;
    this.ball.visible = true;
    this.cue(0.45, () => {
      imp.setMood('laugh');
      sfx.cackle(1.05);
    });
    for (let i = 0; i < 5; i++)
      this.cue(0.5 + i * 0.2, () =>
        this.shred(this.ball.position, ['#ffffff', '#ffd9e4'], 4),
      );
    this.cue(hit, () => {
      sfx.slam();
      this.onImpact(0.6 + size * 0.3, '#7a3fc4');
      train.knock(1.2);
      this.puff(
        new THREE.Vector3(train.head.x, 0.7, train.head.y),
        '#8a4fd6',
        20,
        4,
      );
      this.shred(this.ball.position, ['#ffffff', '#ffd9e4', '#e8402f'], 34);
      this.onText(
        `借入 +${Math.round(m.debt / 10_000)}万円`,
        false,
        train.head.x,
        train.head.y,
      );
    });
    this.acts.push((t, dt) => {
      // 頭の上で玉をころがして育て、列車に落とす
      const grow = smooth(t, 0.35, 1.35);
      const fall = Math.max(0, (t - 1.42) / (hit - 1.42));
      const r = 0.5 * size * (0.25 + grow * 0.75);
      const above = this.home.y + imp.top * sizeOf(imp) + r + 0.15;
      const y = lerp(above, 0.75 + r * 0.6, Math.min(1, fall) ** 2);
      this.ball.position.set(
        this.home.x + Math.sin(t * 7) * 0.2 * (1 - fall),
        y + hump(t, 1.3, 1.45) * 0.4,
        this.home.z + smooth(fall, 0, 0.6) * 0.2 - 0.3 * fall,
      );
      this.ball.rotation.x += dt * 5;
      this.ball.rotation.z -= dt * 7;
      const gone = 1 - smooth(t, hit, hit + 0.22);
      this.ball.scale.setScalar(Math.max(0.001, r * 2 * gone));
      this.ball.visible = gone > 0;
      imp.arms.l = 1.2 + Math.sin(t * 14) * 0.2 * (1 - fall);
      imp.arms.r = 1.2 - Math.sin(t * 14) * 0.2 * (1 - fall);
      // 落とすときは、玉のわきへとびのく
      imp.body.position.x = smooth(t, 1.36, 1.6) * 1.35;
      imp.body.position.y = hump(t, 1.36, 1.75) * 0.6;
    });
  }

  private chain(_: Mischief, { imp, train, hits }: Cast): void {
    const all = hits.length > 0 ? hits : [train];
    const hit = 1.35;
    this.cue(0.45, () => {
      sfx.rattle();
      imp.setMood('laugh');
    });
    this.cue(0.9, () => sfx.rattle());
    this.cue(hit, () => {
      sfx.slam();
      this.onImpact(0.85, '#2fb8c9');
      this.pay();
      for (const h of new Set([train, ...hits])) {
        h.knock(1);
        this.puff(new THREE.Vector3(h.head.x, 0.7, h.head.y), '#2f9fae', 10, 3);
      }
    });
    this.cue(hit + 0.3, () => sfx.cackle(0.85));
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const q = new THREE.Vector3();
    const v = new THREE.Vector3();
    const arc = (k: number, high: number, out: THREE.Vector3) => {
      out.lerpVectors(a, b, k);
      out.y += Math.sin(k * Math.PI) * high;
      return out;
    };
    for (const l of this.links) l.visible = true;
    this.acts.push((t) => {
      const reach = smooth(t, 0.55, hit - 0.15);
      const back = 1 - smooth(t, hit + 0.45, this.end - 0.25);
      let n = 0;
      const each = Math.floor(LINKS / all.length);
      for (const [i, h] of all.entries()) {
        a.copy(this.spot(0.6 * this.k));
        b.set(h.head.x, 0.9 * this.k, h.head.y);
        const len = a.distanceTo(b);
        // 遠い相手には、輪を大きくして数をおさえる
        const size = Math.max(this.k * 1.5, len / (each * 0.24));
        const count = Math.min(each, Math.ceil(len / (0.24 * size)));
        const tight = smooth(t, hit - 0.15, hit);
        const high = (1.4 * this.k + len * 0.1) * (1 - tight * 0.75);
        for (let j = 0; j < count; j++) {
          const k = (j + 0.5) / count;
          if (k > Math.min(reach, back)) break;
          arc(k, high, q);
          arc(Math.min(1, k + 0.01), high, v);
          q.y += Math.sin(k * 20 - t * 22 + i) * 0.16 * this.k * (1 - tight);
          this.o.position.copy(q);
          this.o.rotation.set(0, 0, 0);
          this.o.lookAt(v);
          this.o.rotateY(Math.PI / 2);
          this.o.rotateX((j % 2) * (Math.PI / 2));
          this.o.scale.setScalar(size);
          this.o.updateMatrix();
          for (const l of this.links) l.setMatrixAt(n, this.o.matrix);
          n++;
        }
      }
      for (const l of this.links) {
        l.count = n;
        l.instanceMatrix.needsUpdate = true;
      }
      // 頭の上でふりまわし、投げて、ひっぱる
      imp.arms.r = 0.9 + Math.sin(t * 18) * 0.35 * (1 - reach);
      imp.arms.l = 0.3;
      imp.body.rotation.z = hump(t, hit - 0.2, hit + 0.3) * 0.35;
      imp.stretch = hump(t, hit - 0.1, hit + 0.25) * -0.22;
    });
  }

  private boom(_: Mischief, { imp, train }: Cast): void {
    const beats = [0.7, 1, 1.3, 1.6];
    this.cue(0.45, () => imp.setMood('laugh'));
    this.cue(beats[0], this.pay);
    for (const [i, at] of beats.entries())
      this.cue(at, () => {
        const p = this.spot();
        sfx.domino(i * 2 + 2);
        this.money.burst('coin', p.x, p.z, 10);
        this.glitter(['#ff9fce', '#8fe0ff', '#ffe36b', '#ffffff'], 26, 4);
        train.joy();
      });
    this.acts.push((t) => {
      // ひと声ごとに、ぷくっとふくらむ
      const n = beats.reduce((s, b) => s + smooth(t, b - 0.08, b + 0.12), 0);
      imp.body.scale.setScalar(
        (1 + n * 0.11) * (1 - smooth(t, 1.95, 2.2) * 0.3),
      );
      imp.stretch = beats.reduce((s, b) => s + hump(t, b, b + 0.24), 0) * 0.13;
      imp.arms.r = 0.7 + Math.sin(t * 15) * 0.55;
      imp.arms.l = 0.3 - Math.sin(t * 15) * 0.4;
      imp.body.rotation.z = Math.sin(t * 7.5) * 0.14;
    });
  }

  private burst(_: Mischief, { imp, train }: Cast): void {
    const pop = 1.5;
    this.zoom = 9.5;
    this.cue(0.4, () => {
      imp.setMood('laugh');
      sfx.cackle(1.3);
    });
    this.cue(0.95, () => {
      imp.setMood('shock');
      sfx.alarm();
    });
    this.cue(pop, () => {
      sfx.pop();
      this.glitter(['#ff7ab8', '#ffd0e6', '#8fe0ff', '#ffffff'], 190, 9);
      this.onImpact(1.2, '#ffb3d6');
      this.onGray();
      this.become('normal', 22);
      imp.setMood('shock');
      this.shred(this.spot(), ['#ffffff', '#cfeecb', '#ff9fce'], 60);
      train.knock(1.3);
      this.pay();
    });
    this.acts.push((t) => {
      const u = t - pop;
      if (u < 0) {
        const g = smooth(t, 0.4, pop);
        imp.body.scale.setScalar(1 + g * 1.0);
        imp.body.position.x = Math.sin(t * 60) * 0.06 * smooth(t, 0.9, pop);
        imp.stretch = -0.06 * g;
        imp.arms.l = imp.arms.r = 0.4 + g * 0.6;
        return;
      }
      // すすけて、ひらひら落ちてくる
      const d = Math.min(1, u / 0.9);
      imp.body.scale.setScalar(0.9);
      imp.body.position.set(Math.sin(u * 7) * 0.3 * (1 - d), 1.6 * (1 - d), 0);
      imp.body.rotation.z = Math.sin(u * 7) * 0.4 * (1 - d);
      imp.stretch = hump(u, 0.9, 1.15) * -0.35;
      imp.arms.l = imp.arms.r = lerp(1.1, -1.1, d);
    });
  }

  private fly(m: Mischief, { imp, train, to }: Cast): void {
    if (!to) return;
    const a = { x: train.head.x, z: train.head.y };
    const [t0, t1] = [0.95, 2.45];
    this.zoom = 14;
    this.cue(0.4, () => {
      imp.setMood('laugh');
      sfx.cackle(1.25);
    });
    this.cue(t0 - 0.1, () => {
      sfx.rocket();
      this.onImpact(0.8, '#ff8a1e');
      this.puff(new THREE.Vector3(a.x, 0.3, a.z), '#e9dcc6', 30, 5);
      this.shred(new THREE.Vector3(a.x, 1, a.z), ['#ffffff', '#ffd9b0'], 26);
    });
    const hot = ['#ff7a1e', '#ffd34a', '#ffffff'].map(
      (c) => new THREE.Color(c),
    );
    this.cue(t1, () => {
      this.held = false;
      train.lift = train.spin = 0;
      this.onLand(m.playerId);
      sfx.slam();
      this.onImpact(1, '#ffcf8a');
      this.puff(new THREE.Vector3(to.x, 0.3, to.z), '#e9dcc6', 26, 4.6);
      this.sparks.dust(to.x, to.z);
      train.knock(1.1);
      imp.setMood('laugh');
    });
    this.acts.push((t) => {
      const k = THREE.MathUtils.clamp((t - t0) / (t1 - t0), 0, 1);
      const e = k * k * (3 - 2 * k);
      const x = lerp(a.x, to.x, e);
      const z = lerp(a.z, to.z, e);
      if (k < 1) {
        train.moveTo(x, z);
        train.lift = Math.sin(k * Math.PI) * 6.5;
        train.spin = -e * Math.PI * 4;
      }
      this.stageAt(x, z);
      this.home.y += k < 1 ? train.lift + 0.4 : 0;
      this.focus.y += k < 1 ? train.lift * 0.6 : 0;
      imp.arms.l = imp.arms.r = k > 0 && k < 1 ? 1.1 : 0.2 + Math.sin(t * 14);
      imp.body.rotation.z = hump(k, 0, 1) * -0.5;
      imp.stretch = hump(k, 0, 1) * 0.12;
      if (k > 0 && k < 1)
        this.sparks.emit(5, (i) => ({
          p: [x, train.lift + 0.4, z],
          v: [(Math.random() - 0.5) * 2, -2.5, (Math.random() - 0.5) * 2],
          c: hot[i % 3],
          life: 0.6,
          size: 0.42,
          g: 0,
        }));
    });
  }

  private gift(_: Mischief, { imp, train }: Cast): void {
    const beats = [0.75, 1.15, 1.55];
    this.cue(0.4, () => imp.setMood('laugh'));
    this.cue(beats[0], this.pay);
    for (const [i, at] of beats.entries())
      this.cue(at, () => {
        sfx.domino(i * 3 + 3);
        this.money.burst('coin', train.head.x, train.head.y, 14);
        this.glitter(['#ffe36b', '#fff6c9', '#ffb300'], 40, 4.5);
        train.joy();
      });
    this.cue(1.6, () => sfx.plus());
    this.acts.push((t) => {
      // 小づちを、三度ふる
      const swing = beats.reduce((s, b) => s + hump(t, b - 0.26, b + 0.06), 0);
      imp.arms.r = -0.35 + swing * 1.5;
      imp.arms.l = 0.35;
      imp.body.position.y = swing * 0.32;
      imp.stretch = swing * 0.12;
      imp.body.rotation.z = Math.sin(t * 6) * 0.08;
    });
  }
}

/** 列車のうしろについて回るときの、しぐさ。 */
export function idleImp(imp: Imp, time: number, lucky: boolean): void {
  // ときどき、うれしそうに笑う
  const laugh = (time % 7) / 7 > 0.8;
  imp.setMood(laugh || lucky ? 'laugh' : 'grin');
  imp.arms.l = laugh ? 0.7 + Math.sin(time * 14) * 0.3 : -0.55;
  imp.arms.r = laugh ? 0.7 - Math.sin(time * 14) * 0.3 : -0.55;
  imp.stretch = Math.cos(time * 6.4) * 0.05;
}
