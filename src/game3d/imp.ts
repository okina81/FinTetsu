import * as THREE from 'three';
import type { AkajinForm } from '@/game/akajin';
import type { Assets } from './assets';

export type Mood = 'grin' | 'laugh' | 'sleep' | 'shock';
const MOODS: Mood[] = ['grin', 'laugh', 'sleep', 'shock'];

/** 顔の [高さ, 手前, 大きさ] と、肩の [横, 高さ]。blender/akajin.py と同じ数字。 */
const RIG: Record<
  AkajinForm,
  { face: [number, number, number]; arm: [number, number]; top: number }
> = {
  normal: { face: [0.55, 0, 1], arm: [0.36, 0.48], top: 1.35 },
  big: { face: [0.92, 0.2, 1.42], arm: [0.7, 0.86], top: 1.95 },
  revo: { face: [1.22, -0.06, 0.88], arm: [0.42, 0.78], top: 1.9 },
  chain: { face: [0.68, 0.05, 1.08], arm: [0.46, 0.56], top: 1.4 },
  bubble: { face: [0.74, 0.16, 1.22], arm: [0.58, 0.66], top: 1.5 },
  tobashi: { face: [0.66, 0, 1], arm: [0.38, 0.54], top: 1.2 },
  black: { face: [0.6, 0.02, 1.02], arm: [0.4, 0.5], top: 1.3 },
};

type Rig = { root: THREE.Group; faces: THREE.Group[]; arms: THREE.Group[] };

/** 動かせるアカジン 1 体。姿・表情・両腕を切りかえて芝居させる。 */
export class Imp {
  readonly group = new THREE.Group();
  /** のび縮みと傾きを受けもつ、体の入れもの。 */
  readonly body = new THREE.Group();
  private readonly rigs = new Map<AkajinForm, Rig>();
  private now: AkajinForm = 'normal';
  /** 腕の上がりぐあい（ラジアン。0 = 真横）。 */
  readonly arms = { l: -0.6, r: -0.6 };
  private readonly armNow = { l: -0.6, r: -0.6 };
  /** のび縮み。0 = ふつう、+ でのび、− でつぶれる。 */
  stretch = 0;

  constructor(assets: Assets) {
    this.group.add(this.body);
    for (const form of Object.keys(RIG) as AkajinForm[]) {
      const r = RIG[form];
      const root = assets.make(`ak_${form}`);
      const faces = MOODS.map((m) => {
        const f = assets.make(`akf_${m}`);
        f.position.set(0, r.face[0], r.face[1]);
        f.scale.setScalar(r.face[2]);
        root.add(f);
        return f;
      });
      const arms = [-1, 1].map((s) => {
        const side = new THREE.Group();
        side.position.set(s * r.arm[0], r.arm[1], 0.08);
        side.scale.x = s;
        const a = assets.make(`ak_arm_${form}`);
        side.add(a);
        root.add(side);
        return a;
      });
      root.visible = false;
      this.body.add(root);
      this.rigs.set(form, { root, faces, arms });
    }
    this.setForm('normal');
    this.setMood('grin');
  }

  get form(): AkajinForm {
    return this.now;
  }
  /** 頭のてっぺんの高さ。 */
  get top(): number {
    return RIG[this.now].top;
  }

  setForm(f: AkajinForm): void {
    this.rigs.get(this.now)!.root.visible = false;
    this.now = f;
    this.rigs.get(f)!.root.visible = true;
  }

  setMood(m: Mood): void {
    for (const r of this.rigs.values())
      r.faces.forEach((f, i) => (f.visible = MOODS[i] === m));
  }

  /** ふだんの腕と体に戻す。 */
  rest(): void {
    this.arms.l = this.arms.r = -0.6;
    this.stretch = 0;
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.body.scale.setScalar(1);
  }

  update(dt: number, time: number): void {
    const k = 1 - Math.exp(-dt * 16);
    this.armNow.l += (this.arms.l - this.armNow.l) * k;
    this.armNow.r += (this.arms.r - this.armNow.r) * k;
    const { arms, root } = this.rigs.get(this.now)!;
    const sway = Math.sin(time * 4) * 0.09;
    arms[0].rotation.z = this.armNow.l + sway;
    arms[1].rotation.z = this.armNow.r - sway;
    const y = 1 + this.stretch + Math.sin(time * 5) * 0.018;
    root.scale.set(1 / Math.sqrt(y), y, 1 / Math.sqrt(y));
  }
}
