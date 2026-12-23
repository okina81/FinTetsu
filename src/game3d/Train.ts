import * as THREE from 'three';
import type { Assets } from './assets';
import { BossRig, type Act } from './boss';

/** 機関車と客車（社長）の間隔。 */
const GAP = 1.0;
const LIFT = 0.17;

const turnTo = (from: number, to: number, k: number): number => {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + d * k;
};

/**
 * プレイヤーの列車。機関車の通った点を軌跡として覚え、客車は軌跡の上を
 * GAP だけ遅れて走る（直角カーブでも線路から外れない）。
 */
export class Train {
  readonly group = new THREE.Group();
  readonly loco: THREE.Group;
  readonly car: THREE.Group;
  /** 新しい点が先頭。 */
  private trail: THREE.Vector2[] = [];
  private readonly offset = new THREE.Vector2();
  private readonly offsetTo = new THREE.Vector2();
  private scaleTo = 1;
  private hop = 0;
  /** ぶつけられて、はね上がっている残り 0〜1 と、その強さ。 */
  private jolt = 0;
  private power = 0;
  /** 光になって飛ぶとき 0 に近づく大きさ。 */
  warp = 1;
  /** 引いた画面の攻防で、見えるように大きくする倍率。 */
  zoom = 1;
  /** 空へ飛ばされているときの高さと、回った角度。 */
  lift = 0;
  spin = 0;
  private size = 1;

  readonly boss: BossRig;

  constructor(assets: Assets, color: string, seat: number) {
    this.loco = assets.make('train_loco', color);
    this.car = assets.make('train_car', color);
    this.boss = new BossRig(assets, color, seat);
    this.boss.group.position.y = 0.06;
    this.car.add(this.boss.group);
    this.group.add(this.loco, this.car);
  }

  /** 瞬間移動（開始・ロード・チャーター便）。 */
  teleport(x: number, z: number): void {
    this.trail = [new THREE.Vector2(x, z), new THREE.Vector2(x - GAP, z)];
  }

  get head(): THREE.Vector2 {
    return this.trail[0];
  }

  /** 機関車を動かす。corner はマスの中心を通過した瞬間に渡す。 */
  moveTo(x: number, z: number): void {
    this.trail[0].set(x, z);
  }
  /** 今の位置を曲がり角として軌跡に刻む。 */
  mark(): void {
    this.trail.unshift(this.trail[0].clone());
    this.trail.length = Math.min(this.trail.length, 8);
  }

  /** 同じマスにいる列車どうしが重ならないように寄せる。 */
  setSlot(slot: number, active: boolean): void {
    const around = [
      [0, 0],
      [0.95, -0.8],
      [1.05, 0.72],
      [-0.75, 0.82],
    ][slot] ?? [0, 0];
    this.offsetTo.set(around[0], around[1]);
    this.scaleTo = active ? 1.12 : 0.62;
  }

  bounce(): void {
    this.hop = 1;
  }
  /** 攻撃を受けて、ぐらりとはね上がる。 */
  knock(power = 1): void {
    this.jolt = 1;
    this.power = power;
    this.boss.play('shock', 1.3, 'cry');
  }
  /** 社長の芝居。 */
  act(act: Act, secs?: number): void {
    this.boss.play(act, secs);
  }
  /** 社長がぴょんぴょん喜ぶ。 */
  joy(): void {
    this.act('cheer');
  }

  private behind(dist: number, out: THREE.Vector2): THREE.Vector2 {
    let left = dist;
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1];
      const b = this.trail[i];
      const len = a.distanceTo(b);
      if (len >= left) return out.lerpVectors(a, b, len ? left / len : 0);
      left -= len;
    }
    return out.copy(this.trail[this.trail.length - 1]);
  }

  private readonly tmp = new THREE.Vector2();
  private readonly tmp2 = new THREE.Vector2();

  /** look = 社長が見つめる場所。front = 手前を向く割合。 */
  update(
    dt: number,
    time: number,
    moving: boolean,
    look: THREE.Vector2 | null = null,
    front = 0,
  ): void {
    const k = 1 - Math.exp(-dt * 10);
    this.offset.lerp(this.offsetTo, k);
    this.size = THREE.MathUtils.lerp(this.size, this.scaleTo, k);
    const s = this.size * this.warp * this.zoom;
    this.group.scale.setScalar(s);
    this.hop = Math.max(0, this.hop - dt * 2.4);

    const head = this.trail[0];
    this.boss.update(dt, time, {
      moving,
      yaw: this.car.rotation.y,
      look:
        look && look.distanceTo(head) > 0.5
          ? Math.atan2(-(look.y - head.y), look.x - head.x)
          : null,
      front,
    });
    // 向きは「少し後ろの軌跡 → 先頭」。止まっているときは最後の向きを保つ
    const aim = this.behind(0.35, this.tmp2);
    if (head.distanceTo(aim) > 0.02) {
      const yaw = Math.atan2(-(head.y - aim.y), head.x - aim.x);
      this.loco.rotation.y = turnTo(this.loco.rotation.y, yaw, k * 1.4);
    }
    const jig = moving
      ? Math.abs(Math.sin(time * 16)) * 0.05
      : Math.sin(time * 3) * 0.008;
    const y = LIFT + jig + Math.sin(this.hop * Math.PI) * 0.35;
    this.loco.position.set(0, y / s, 0);
    this.jolt = Math.max(0, this.jolt - dt * 1.7);
    const shock = this.jolt * this.power;
    this.group.position.set(
      head.x + this.offset.x,
      Math.abs(Math.sin(this.jolt * Math.PI * 2)) * shock * 1.1 + this.lift,
      head.y + this.offset.y,
    );
    this.group.rotation.set(
      Math.sin(this.jolt * 13) * shock * 0.32,
      0,
      Math.sin(this.jolt * 11) * shock * 0.26 + this.spin,
    );

    // 倍率をかけても連結がずれないよう、ローカル座標に割り戻す
    const p = this.behind(GAP * s, this.tmp);
    const cx = (p.x - head.x) / s;
    const cz = (p.y - head.y) / s;
    this.car.position.set(cx, (LIFT + jig * 0.7) / s, cz);
    if (Math.hypot(cx, cz) > 0.05) {
      this.car.rotation.y = turnTo(
        this.car.rotation.y,
        Math.atan2(cz, -cx),
        k * 1.4,
      );
    }
  }
}
