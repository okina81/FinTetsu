import * as THREE from 'three';
import type { Assets } from './assets';
import { MARKS, markTexture, type Mark } from './marks';

export type Face =
  | 'normal'
  | 'happy'
  | 'sad'
  | 'angry'
  | 'shock'
  | 'smug'
  | 'blink';
const FACES: Face[] = [
  'normal',
  'happy',
  'sad',
  'angry',
  'shock',
  'smug',
  'blink',
];

/** 社長の芝居。cheer 喜ぶ / proud 得意 / angry 怒る / cry 泣く / shock 驚く / wave 手をふる / point 指さす / think 考える。 */
export type Act =
  | 'cheer'
  | 'proud'
  | 'angry'
  | 'cry'
  | 'shock'
  | 'wave'
  | 'point'
  | 'think';

const ACT: Record<Act, { face: Face; secs: number; mark: Mark }> = {
  cheer: { face: 'happy', secs: 2.6, mark: 'note' },
  proud: { face: 'smug', secs: 2.4, mark: 'shine' },
  angry: { face: 'angry', secs: 2.6, mark: 'anger' },
  cry: { face: 'sad', secs: 2.8, mark: 'gloom' },
  shock: { face: 'shock', secs: 1.9, mark: 'bang' },
  wave: { face: 'happy', secs: 2.2, mark: 'note' },
  point: { face: 'smug', secs: 1.9, mark: 'shine' },
  think: { face: 'normal', secs: 2.4, mark: 'dots' },
};

/** 首と肩の位置。blender/people.py と同じ数字。 */
const NECK = 0.76;
const SHOULDER = { y: 0.7, z: 0.185 };

/** 体の形。角度はラジアン、腕は [前へ, 外へ]。 */
type Pose = {
  r: [number, number];
  l: [number, number];
  /** うなずき（+ で下を向く）と、首のかたむき・ふり向き。 */
  nod: number;
  tilt: number;
  turn: number;
  /** 体の回転・前かがみ・横ゆれ・とび上がり・のび縮み。 */
  spin: number;
  lean: number;
  sway: number;
  hop: number;
  stretch: number;
};
const REST: Pose = {
  r: [0.35, 0.18],
  l: [0.12, 0.18],
  nod: 0,
  tilt: 0,
  turn: 0,
  spin: 0,
  lean: 0,
  sway: 0,
  hop: 0,
  stretch: 0,
};

const { sin, abs, PI, max, min } = Math;
const near = (a: number) => Math.atan2(sin(a), Math.cos(a));

/** 芝居 1 コマの形。t = 始まってからの秒、seat で 4 人のくせを変える。 */
function pose(act: Act, seat: number, t: number, p: Pose): void {
  const beat = abs(sin(t * 6.2));
  if (act === 'cheer') {
    p.hop = beat * 0.2;
    p.stretch = beat * 0.1 - 0.04;
    p.nod = -0.16;
    if (seat === 0) {
      // 旗をふって、ばんざいジャンプ
      p.r = [2.9 + sin(t * 14) * 0.25, 0.6];
      p.l = [2.8, 0.6];
    } else if (seat === 1) {
      // メガホンをつき上げて、くるりと一回転
      p.r = [3, 0.45];
      p.l = [1.2 + beat, 0.9];
      p.spin = min(1, t / 0.7) * PI * 2;
    } else if (seat === 2) {
      // 左右の腕をかわるがわる上げる、祝いおどり
      const s = sin(t * 6.2);
      p.r = [1.6 + s * 1.2, 0.5];
      p.l = [1.6 - s * 1.2, 0.5];
      p.sway = s * 0.2;
      p.hop *= 0.45;
      p.tilt = s * 0.2;
    } else {
      // 軽やかに、片手を高く
      p.r = [1.3, 0.3];
      p.l = [2.9 + sin(t * 10) * 0.2, 0.55];
      p.tilt = sin(t * 5) * 0.16;
      p.hop *= 0.8;
      p.spin = sin(t * 3.1) * 0.35;
    }
  } else if (act === 'proud') {
    p.r = [0.9 + sin(t * 5) * 0.12, 0.75];
    p.l = [0.25, 0.95];
    p.nod = -0.2 + abs(sin(t * 4)) * 0.1;
    p.tilt = -0.14;
    p.stretch = 0.05 + sin(t * 4) * 0.02;
  } else if (act === 'angry') {
    // 両腕をふり回して、地だんだ
    p.r = [1.5 + sin(t * 17) * 0.75, 0.55];
    p.l = [1.5 - sin(t * 17) * 0.75, 0.55];
    p.nod = 0.12 + sin(t * 34) * 0.03;
    p.lean = 0.08;
    p.hop = abs(sin(t * 11)) * 0.06;
    p.sway = sin(t * 30) * 0.03;
  } else if (act === 'cry') {
    // 肩を落とし、しゃくり上げる
    p.r = [0.55, 0.05];
    p.l = [0.95 + sin(t * 9) * 0.15, -0.35];
    p.nod = 0.16 + abs(sin(t * 5)) * 0.12;
    p.tilt = sin(t * 2.4) * 0.12;
    p.stretch = -0.07 + abs(sin(t * 5)) * 0.05;
    p.lean = 0.04;
  } else if (act === 'shock') {
    // ぎょっとのけぞってから、わなわな
    const k = max(0, 1 - t / 0.45);
    p.r = [1.7 + sin(t * 40) * 0.05, 1];
    p.l = [1.7 - sin(t * 40) * 0.05, 1];
    p.hop = sin(min(1, t / 0.45) * PI) * 0.26;
    p.stretch = 0.16 * k + 0.04;
    p.lean = -0.22;
    p.nod = -0.12;
    p.sway = sin(t * 44) * 0.018;
  } else if (act === 'wave') {
    p.l = [2.9, 0.4 + sin(t * 11) * 0.42];
    p.tilt = sin(t * 5.5) * 0.12;
  } else if (act === 'point') {
    p.r = [1.75 + sin(t * 8) * 0.08, 0.05];
    p.l = [0.2, 0.9];
    p.lean = 0.12;
    p.nod = -0.08;
  } else {
    p.l = [1.95, -0.42];
    p.r = [0.6, -0.1];
    p.tilt = 0.18 + sin(t * 1.8) * 0.06;
    p.nod = -0.08;
  }
}

/** 動かせる社長 1 人。+X を向いて客車に乗る。 */
export class BossRig {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly faces: THREE.Group[];
  private readonly mark: THREE.Sprite;
  private now: Pose = structuredClone(REST);
  private act: Act | null = null;
  private t = 0;
  private secs = 0;
  private next: Act | undefined;
  /** 次のまばたきと、次のひとり芝居までの秒。 */
  private blinkIn = 2;
  private idleIn: number;
  private idle: Act | null = null;
  private idleT = 0;

  constructor(
    assets: Assets,
    color: string,
    private readonly seat: number,
  ) {
    const i = seat % 4;
    this.idleIn = 4 + i * 2.3;
    this.group.add(this.body);
    this.body.add(assets.make(`bo_body_${i}`, color));
    this.neck.position.y = NECK;
    this.neck.add(assets.make(`bo_head_${i}`, color));
    this.faces = FACES.map((f) => {
      const g = assets.make(`bf_${i}_${f}`, color);
      g.traverse((o) => (o.castShadow = false));
      this.neck.add(g);
      return g;
    });
    // 前へふってから外へ開くのではなく、外へ開いた腕を前へふる
    for (const [g, side, s] of [
      [this.armR, 'r', 1],
      [this.armL, 'l', -1],
    ] as const) {
      g.position.set(0, SHOULDER.y, s * SHOULDER.z);
      g.rotation.order = 'ZYX';
      g.add(assets.make(`bo_arm_${i}_${side}`, color));
    }
    this.body.add(this.neck, this.armR, this.armL);
    this.mark = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: false }),
    );
    this.mark.renderOrder = 20;
    this.mark.visible = false;
    this.group.add(this.mark);
    this.show('normal');
  }

  /** 芝居を始める。secs を省くと、その芝居のふだんの長さ。next は続けてする芝居。 */
  play(act: Act, secs?: number, next?: Act): void {
    this.act = act;
    this.next = next;
    this.t = 0;
    this.secs = secs ?? ACT[act].secs;
    const m = MARKS[ACT[act].mark];
    this.mark.material.map = markTexture(ACT[act].mark);
    this.mark.material.needsUpdate = true;
    this.mark.scale.setScalar(m.size);
  }

  /** 芝居の途中か。 */
  get busy(): boolean {
    return this.act != null;
  }

  private show(f: Face): void {
    this.faces.forEach((g, i) => (g.visible = FACES[i] === f));
  }

  /**
   * @param o.yaw  乗っている客車の向き
   * @param o.look 見たい方向（ワールドの角度）。null なら前
   * @param o.front カメラのほうへ体を向ける割合 0〜1
   */
  update(
    dt: number,
    time: number,
    o: { moving: boolean; yaw: number; look: number | null; front: number },
  ): void {
    const { seat } = this;
    const want: Pose = { ...REST, r: [...REST.r], l: [...REST.l] };
    let face: Face = 'normal';
    let front = o.front;
    // 息づかい
    want.stretch = sin(time * 2.6 + seat) * 0.012;
    if (o.look != null)
      want.turn = THREE.MathUtils.clamp(near(o.look - o.yaw), -1.15, 1.15);

    if (this.act) {
      this.t += dt;
      pose(this.act, seat % 4, this.t, want);
      face = ACT[this.act].face;
      want.turn = 0;
      front = 1;
      if (this.t > this.secs) {
        this.act = null;
        if (this.next) this.play(this.next);
      }
    } else if (o.moving) {
      // 走っている間は、行く手を指して前のめり
      want.r = [1.75 + sin(time * 16) * 0.05, 0.05];
      want.l = [0.5, 0.35];
      want.lean = 0.14;
      want.sway = sin(time * 16) * 0.05;
      face = 'smug';
      want.turn = 0;
      front = 0;
    } else {
      this.idleIn -= dt;
      if (this.idleIn < 0) {
        this.idleIn = 9 + ((seat * 3.7 + time) % 6);
        this.idle = (['wave', 'proud', 'cry', 'think'] as const)[seat % 4];
        this.idleT = 0;
      }
      if (this.idle) {
        this.idleT += dt;
        if (seat % 4 === 2) {
          // ご隠居は、うとうと → はっ
          const k = this.idleT;
          want.nod = k < 2.4 ? min(0.42, k * 0.2) : -0.12;
          want.turn = 0;
          face = k < 2.4 ? 'blink' : 'shock';
        } else {
          const { turn } = want;
          pose(this.idle, seat % 4, this.idleT, want);
          want.turn = turn;
          face = ACT[this.idle].face;
        }
        if (this.idleT > 2.8) this.idle = null;
      }
    }

    // まばたき
    this.blinkIn -= dt;
    if (this.blinkIn < 0) this.blinkIn = 1.6 + ((time * 7.3 + seat) % 3);
    if (face === 'normal' && this.blinkIn < 0.13) face = 'blink';
    this.show(face);

    // カメラ（手前）を向く
    want.spin += near(-PI / 2 - o.yaw) * front * 0.85;
    // 上から見下ろすので、帽子で隠れないよう顔を上げる
    want.nod -= 0.34 * front;

    const n = this.now;
    const k = 1 - Math.exp(-dt * 18);
    for (const key of [
      'nod',
      'tilt',
      'turn',
      'spin',
      'lean',
      'sway',
      'hop',
      'stretch',
    ] as const)
      n[key] += (want[key] - n[key]) * k;
    for (const key of ['r', 'l'] as const)
      for (const j of [0, 1]) n[key][j] += (want[key][j] - n[key][j]) * k;
    // 一回転したあと、逆もどりしない
    if (!this.act && abs(n.spin) > PI) n.spin = near(n.spin);

    this.body.position.y = n.hop;
    this.body.rotation.set(n.sway, n.spin, -n.lean, 'YXZ');
    const y = 1 + n.stretch;
    this.body.scale.set(1 / Math.sqrt(y), y, 1 / Math.sqrt(y));
    this.neck.rotation.set(n.tilt, n.turn, -n.nod, 'YXZ');
    this.armR.rotation.set(-n.r[1], 0, n.r[0]);
    this.armL.rotation.set(n.l[1], 0, n.l[0]);

    // 頭の横に出る、気持ちの印
    this.mark.visible = this.act != null;
    if (this.act) {
      const m = MARKS[ACT[this.act].mark];
      const a = min(1, this.t * 7);
      this.mark.scale.setScalar(
        m.size * (a + sin(a * PI) * 0.45) * (1 + sin(this.t * 9) * 0.06),
      );
      this.mark.material.opacity = min(1, (this.secs - this.t) * 5);
      this.mark.material.rotation = sin(this.t * 7) * m.swing;
      // 列車の向きによらず、画面の右上に
      const c = Math.cos(o.yaw);
      const s = sin(o.yaw);
      const [dx, dy] = [0.42, 1.34 + m.rise * (this.t % 0.9)];
      this.mark.position.set(dx * c, dy, dx * s);
    }
  }
}
