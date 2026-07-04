import { useSettingsStore } from '@/store/settingsStore';

/**
 * 生成型ポップ BGM（音源ファイル不要）。
 *
 * 128 BPM・C メジャーの王道進行（C → G → Am → F）を 4 小節ループで演奏する。
 * 8 分音符のステップシーケンサ方式で、
 *   - 四つ打ちキック＋オフビートのハイハット（ノイズ）
 *   - オクターブで弾むベース
 *   - 裏拍のコードスタブ
 *   - ペンタトニックの明るいメロディ
 * を重ねる。音量は settingsStore の master × bgm を購読してリアルタイム反映。
 * AudioContext はユーザー操作後に start() すること。
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let stepTimer: ReturnType<typeof setInterval> | null = null;
let unsub: (() => void) | null = null;
let running = false;
let noiseBuf: AudioBuffer | null = null;

function audioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  return ctx;
}

/** BGM の実効ゲイン（控えめに：BGM として主張しすぎない）。 */
export function bgmGain(masterVol: number, bgmVol: number): number {
  return (
    Math.max(0, Math.min(1, masterVol)) *
    Math.max(0, Math.min(1, bgmVol)) *
    0.16
  );
}

function applyVolume() {
  const c = audioCtx();
  if (!c || !master) return;
  const s = useSettingsStore.getState();
  master.gain.setTargetAtTime(
    bgmGain(s.masterVolume, s.bgmVolume),
    c.currentTime,
    0.2,
  );
}

const BPM = 128;
/** 8 分音符 1 個の長さ（秒）。 */
const STEP_SEC = 60 / BPM / 2;

const C3 = 130.81;
const semi = (base: number, n: number) => base * Math.pow(2, n / 12);

/** 王道ポップ進行（C → G → Am → F）。ルートは C3 基準の半音オフセット。 */
const BARS: Array<{ root: number; chord: number[] }> = [
  { root: 0, chord: [0, 4, 7] }, // C
  { root: 7, chord: [7, 11, 14] }, // G
  { root: 9, chord: [9, 12, 16] }, // Am
  { root: 5, chord: [5, 9, 12] }, // F
];

/**
 * メロディ（32 ステップ = 4 小節、C メジャーペンタ中心・C5 基準の半音）。
 * null は休符。跳ねるようなポップフレーズ。
 */
const MELODY: Array<number | null> = [
  // C
  0, null, 4, null, 7, null, 4, 7,
  // G
  9, null, 7, 4, 2, null, 4, null,
  // Am
  0, null, 4, 7, 9, null, 12, null,
  // F
  9, 7, null, 4, 2, null, 0, null,
];

let step = 0;

/** 単音（エンベロープ付き）。 */
function voice(
  freq: number,
  t0: number,
  dur: number,
  type: OscillatorType,
  vol: number,
) {
  const c = ctx;
  if (!c || !master) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** キック：ピッチが急降下するサイン波。 */
function kick(t0: number) {
  const c = ctx;
  if (!c || !master) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(130, t0);
  osc.frequency.exponentialRampToValueAtTime(45, t0 + 0.11);
  g.gain.setValueAtTime(0.9, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + 0.15);
}

/** ハイハット：短いノイズバースト。 */
function hat(t0: number, vol = 0.14) {
  const c = ctx;
  if (!c || !master) return;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 0.06), c.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 6500;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
  src.connect(hp).connect(g).connect(master);
  src.start(t0);
}

/** 1 ステップ（8 分音符）分のパートをまとめて発音する。 */
function playStep() {
  const c = ctx;
  if (!c || !master) return;
  const t0 = c.currentTime + 0.02;
  const bar = BARS[Math.floor(step / 8) % BARS.length];
  const inBar = step % 8;

  // 四つ打ちキック（各拍頭）＋オフビートのハット
  if (inBar % 2 === 0) kick(t0);
  else hat(t0);

  // ベース：ルートとオクターブ上を交互に弾ませる
  const bassSemi = bar.root + (inBar % 4 === 2 ? 12 : 0);
  voice(semi(C3, bassSemi), t0, STEP_SEC * 0.9, 'triangle', 0.5);

  // コードスタブ：2・4 拍の裏で軽く
  if (inBar === 3 || inBar === 7) {
    for (const n of bar.chord) {
      voice(semi(C3, n + 12), t0, STEP_SEC * 1.2, 'square', 0.08);
    }
  }

  // メロディ（C5 帯・スクエアのチップチューン風）
  const m = MELODY[step % MELODY.length];
  if (m != null) {
    voice(semi(C3, m + 24), t0, STEP_SEC * 1.6, 'square', 0.16);
  }

  step = (step + 1) % MELODY.length;
}

export function startBgm(): void {
  const c = audioCtx();
  if (!c || running) return;
  if (c.state === 'suspended') void c.resume();
  master = c.createGain();
  master.connect(c.destination);
  applyVolume();
  running = true;
  step = 0;
  playStep();
  stepTimer = setInterval(playStep, STEP_SEC * 1000);
  // 音量設定の変更に追従
  unsub = useSettingsStore.subscribe(applyVolume);
}

export function stopBgm(): void {
  if (stepTimer) clearInterval(stepTimer);
  stepTimer = null;
  unsub?.();
  unsub = null;
  if (master && ctx) {
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
  }
  running = false;
}
