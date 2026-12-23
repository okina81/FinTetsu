import * as THREE from 'three';
import { env } from './shading';

/** 1 日の長さ（秒）。昼が 6 割で、夕方と夜はアクセント。 */
export const DAY_SEC = 210;

type Key = {
  t: number;
  sun: string;
  sunI: number;
  sky: string;
  ground: string;
  hemiI: number;
  bg: string;
  night: number;
  /** 太陽の向き（ラジアン）と高さ。 */
  az: number;
  alt: number;
};
const KEYS: Key[] = [
  {
    t: 0,
    sun: '#ffe3b8',
    sunI: 1.9,
    sky: '#e4f2ff',
    ground: '#b4b48a',
    hemiI: 0.9,
    bg: '#5fb4ee',
    night: 0,
    az: -1.25,
    alt: 0.72,
  },
  {
    t: 0.12,
    sun: '#fff4dc',
    sunI: 2.28,
    sky: '#e8f6ff',
    ground: '#a9b97c',
    hemiI: 0.98,
    bg: '#4aa8ec',
    night: 0,
    az: -0.85,
    alt: 1.0,
  },
  {
    t: 0.5,
    sun: '#fff0cf',
    sunI: 2.28,
    sky: '#e8f6ff',
    ground: '#a9b97c',
    hemiI: 0.94,
    bg: '#4aa8ec',
    night: 0,
    az: 0.35,
    alt: 0.95,
  },
  {
    t: 0.64,
    sun: '#ffa75c',
    sunI: 2.36,
    sky: '#ffd9c4',
    ground: '#a98a78',
    hemiI: 0.74,
    bg: '#e79a78',
    night: 0.25,
    az: 0.95,
    alt: 0.55,
  },
  {
    t: 0.72,
    sun: '#ff7f66',
    sunI: 1.29,
    sky: '#b7a3e0',
    ground: '#6d5f86',
    hemiI: 0.74,
    bg: '#7a6bb4',
    night: 0.7,
    az: 1.1,
    alt: 0.45,
  },
  {
    t: 0.78,
    sun: '#9fb8ff',
    sunI: 1.25,
    sky: '#7f98e6',
    ground: '#46507f',
    hemiI: 0.78,
    bg: '#22386f',
    night: 1,
    az: -0.7,
    alt: 0.95,
  },
  {
    t: 0.93,
    sun: '#9fb8ff',
    sunI: 1.25,
    sky: '#7f98e6',
    ground: '#46507f',
    hemiI: 0.78,
    bg: '#22386f',
    night: 1,
    az: -0.7,
    alt: 0.95,
  },
  {
    t: 1,
    sun: '#ffe3b8',
    sunI: 1.9,
    sky: '#e4f2ff',
    ground: '#b4b48a',
    hemiI: 0.9,
    bg: '#5fb4ee',
    night: 0,
    az: -1.25,
    alt: 0.72,
  },
];

/** 時刻に合わせて光と空の色を変える。 */
export class Daylight {
  readonly sun = new THREE.DirectionalLight('#fff', 3);
  readonly hemi = new THREE.HemisphereLight('#fff', '#888', 1.2);
  readonly bg = new THREE.Color();
  readonly dir = new THREE.Vector3(0, 1, 0);
  night = 0;
  /** 0〜1。ゲーム開始は朝。 */
  private t = 0.1;
  /** 演出で時刻を固定する（花火のときは夜）。 */
  private hold: number | null = null;
  private readonly a = new THREE.Color();

  setHold(t: number | null): void {
    this.hold = t;
  }
  /** 動作確認・撮影用。 */
  jump(t: number): void {
    this.t = t;
  }

  update(dt: number, cycle: boolean): void {
    const goal = this.hold ?? (cycle ? null : 0.3);
    if (goal == null) this.t = (this.t + dt / DAY_SEC) % 1;
    else {
      // 近い回り方で、すばやく目標の時刻へ
      let d = goal - this.t;
      if (d < 0) d += 1;
      this.t = (this.t + Math.min(d, dt * Math.max(0.12, d * 1.4))) % 1;
      if (d > 0.985) this.t = goal;
    }
    const i = Math.max(
      1,
      KEYS.findIndex((k) => k.t >= this.t),
    );
    const p = KEYS[i - 1];
    const q = KEYS[i];
    let f = (this.t - p.t) / (q.t - p.t);
    f = f * f * (3 - 2 * f);
    const mix = (c: THREE.Color, x: string, y: string) =>
      c.set(x).lerp(this.a.set(y), f);
    const num = (x: number, y: number) => x + (y - x) * f;
    mix(this.sun.color, p.sun, q.sun);
    mix(this.hemi.color, p.sky, q.sky);
    mix(this.hemi.groundColor, p.ground, q.ground);
    mix(this.bg, p.bg, q.bg);
    this.sun.intensity = num(p.sunI, q.sunI);
    this.hemi.intensity = num(p.hemiI, q.hemiI);
    this.night = num(p.night, q.night);
    env.uNight.value = this.night;
    const az = num(p.az, q.az);
    const alt = num(p.alt, q.alt);
    this.dir.set(
      Math.sin(az) * Math.cos(alt),
      Math.sin(alt),
      Math.cos(az) * Math.cos(alt),
    );
  }
}
