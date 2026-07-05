import { useSettingsStore } from '@/store/settingsStore';
import { useGameStore, type EconomyLevel } from '@/store/gameStore';

/**
 * 生成型ポップ BGM（音源ファイル不要）。
 *
 * 128 BPM・C メジャーの王道進行を基本に、複数セクション（A / A' / B）を
 * 16 小節周期で展開させる「曲」として構成する。
 *   - A  : 現行の明るいメロディ（C → G → Am → F）
 *   - A' : A のメロディ変形（裏拍にずらす・音を間引く）＋ハイハットを 16 分に密に
 *   - B  : サビ的な進行（Am → F → C → G）＋新メロディパターン
 * セクションの切り替え直前の小節にはドラムフィル（ノイズ連打の下降）を入れて
 * 展開を予告する。
 *
 * また gameStore の economy（景気 1〜5）を購読し、セクション境界でのみ
 * ムードを切り替える：不況（≤2）はナチュラルマイナー寄りの暗いスケールに
 * 差し替えてハットを控えめに、好況（≥4）は 16 分ハットを増やして明るく
 * 華やかにする。急変を避けるため判定はセクション境界でのみ行う。
 *
 * 各パートは
 *   - 四つ打ちキック＋オフビートのハイハット（ノイズ）
 *   - オクターブで弾むベース
 *   - 裏拍のコードスタブ（ローパスフィルタで角を丸める）
 *   - ペンタトニック～マイナー系の明るい／暗いメロディ（軽いデチューンで厚み付け）
 * を重ねる。音量は settingsStore の master × bgm を購読してリアルタイム反映。
 * AudioContext はユーザー操作後に start() すること。
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let stepTimer: ReturnType<typeof setInterval> | null = null;
let unsubVolume: (() => void) | null = null;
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
/** 8 分音符 1 個の長さ（秒）。全パートはこの刻みを基準単位にする。 */
const STEP_SEC = 60 / BPM / 2;

const C3 = 130.81;
const semi = (base: number, n: number) => base * Math.pow(2, n / 12);

/** 1 小節 = 8 ステップ（8 分音符換算）。 */
const STEPS_PER_BAR = 8;

/** コード＝ルート半音オフセット＋構成音（C3 基準）。 */
type Chord = { root: number; chord: number[] };

/** A / A' セクションのコード進行（王道：C → G → Am → F）。 */
const PROGRESSION_A: Chord[] = [
  { root: 0, chord: [0, 4, 7] }, // C
  { root: 7, chord: [7, 11, 14] }, // G
  { root: 9, chord: [9, 12, 16] }, // Am
  { root: 5, chord: [5, 9, 12] }, // F
];

/** B セクション（サビ）のコード進行：Am → F → C → G の高揚感のある展開。 */
const PROGRESSION_B: Chord[] = [
  { root: 9, chord: [9, 12, 16] }, // Am
  { root: 5, chord: [5, 9, 12] }, // F
  { root: 0, chord: [0, 4, 7] }, // C
  { root: 7, chord: [7, 11, 14] }, // G
];

/**
 * メロディ（32 ステップ = 4 小節、C メジャーペンタ中心・C5 基準の半音）。
 * null は休符。跳ねるようなポップフレーズ。
 */
const MELODY_A: Array<number | null> = [
  // C
  0,
  null,
  4,
  null,
  7,
  null,
  4,
  7,
  // G
  9,
  null,
  7,
  4,
  2,
  null,
  4,
  null,
  // Am
  0,
  null,
  4,
  7,
  9,
  null,
  12,
  null,
  // F
  9,
  7,
  null,
  4,
  2,
  null,
  0,
  null,
];

/** A' ：A のメロディを裏拍にずらし・音を間引いた変形パターン。 */
const MELODY_A_PRIME: Array<number | null> = [
  // C
  null,
  4,
  null,
  7,
  null,
  12,
  7,
  null,
  // G
  null,
  9,
  null,
  7,
  4,
  null,
  2,
  4,
  // Am
  null,
  0,
  null,
  4,
  7,
  null,
  9,
  12,
  // F
  null,
  9,
  7,
  null,
  4,
  2,
  null,
  0,
];

/** B ：サビ用の新メロディパターン（跳躍を増やして高揚感を出す）。 */
const MELODY_B: Array<number | null> = [
  // Am
  9,
  12,
  null,
  16,
  12,
  null,
  9,
  null,
  // F
  9,
  null,
  12,
  9,
  5,
  null,
  9,
  12,
  // C
  12,
  null,
  16,
  12,
  7,
  null,
  4,
  7,
  // G
  11,
  9,
  null,
  7,
  4,
  2,
  null,
  null,
];

/** セクション定義：進行・メロディ・ハイハットの刻みをまとめて持つ。 */
type Section = {
  name: 'A' | "A'" | 'B';
  progression: Chord[];
  melody: Array<number | null>;
  /** true で 16 分刻み（密）、false で 8 分刻み（現行どおり）。 */
  denseHat: boolean;
};

const SECTION_A: Section = {
  name: 'A',
  progression: PROGRESSION_A,
  melody: MELODY_A,
  denseHat: false,
};
const SECTION_A_PRIME: Section = {
  name: "A'",
  progression: PROGRESSION_A,
  melody: MELODY_A_PRIME,
  denseHat: true,
};
const SECTION_B: Section = {
  name: 'B',
  progression: PROGRESSION_B,
  melody: MELODY_B,
  denseHat: false,
};

/**
 * 曲全体のセクション進行（各 4 小節 = 32 ステップ）：
 * A → A' → B → A の 16 小節を 1 周とし、これを繰り返す。
 */
const SONG: Section[] = [SECTION_A, SECTION_A_PRIME, SECTION_B, SECTION_A];
const BARS_PER_SECTION = 4;
const STEPS_PER_SECTION = BARS_PER_SECTION * STEPS_PER_BAR;
const STEPS_PER_SONG = STEPS_PER_SECTION * SONG.length;

/** グローバルなステップ番号（0〜STEPS_PER_SONG-1）から現在のセクションを求める（純粋関数）。 */
export function sectionIndexAt(globalStep: number): number {
  const pos = ((globalStep % STEPS_PER_SONG) + STEPS_PER_SONG) % STEPS_PER_SONG;
  return Math.floor(pos / STEPS_PER_SECTION) % SONG.length;
}

/** グローバルなステップ番号からセクション内のローカルステップ（0〜31）を求める（純粋関数）。 */
export function localStepAt(globalStep: number): number {
  const pos = ((globalStep % STEPS_PER_SONG) + STEPS_PER_SONG) % STEPS_PER_SONG;
  return pos % STEPS_PER_SECTION;
}

/**
 * セクションの最終小節（フィルを入れるタイミング）かどうか（純粋関数）。
 * 次のセクションへ移る直前の 1 小節（8 ステップ）が対象。
 */
export function isFillBar(localStep: number): boolean {
  return localStep >= STEPS_PER_SECTION - STEPS_PER_BAR;
}

/** 景気ムード。unsub なしでも呼べる純粋関数として景気レベルから判定する。 */
export type Mood = 'gloomy' | 'normal' | 'bright';

/** 景気レベル（1〜5）からムードを決める（純粋関数）。 */
export function moodFor(economy: EconomyLevel): Mood {
  if (economy <= 2) return 'gloomy';
  if (economy >= 4) return 'bright';
  return 'normal';
}

/**
 * メロディの半音オフセットをムードに応じて読み替える（純粋関数）。
 * - gloomy: ナチュラルマイナー寄りに（長3度・長6度・長7度を短くする）
 * - bright / normal: そのまま（ペンタトニック基調の明るい響き）
 * null（休符）はそのまま null を返す。
 */
export function applyMoodToNote(
  note: number | null,
  mood: Mood,
): number | null {
  if (note == null) return null;
  if (mood !== 'gloomy') return note;
  // オクターブ内の相対位置で判定し、長3度(4)→短3度(3)、長6度(9)→短6度(8)、
  // 長7度(11)→短7度(10) をフラットにしてマイナー調の響きに寄せる。
  const oct = Math.floor(note / 12) * 12;
  const rel = ((note % 12) + 12) % 12;
  const darker: Record<number, number> = { 4: 3, 9: 8, 11: 10 };
  return oct + (darker[rel] ?? rel);
}

/** ムードごとのハイハット音量係数（純粋関数）。不況は控えめ、好況はやや強め。 */
export function hatVolumeForMood(mood: Mood): number {
  if (mood === 'gloomy') return 0.7;
  if (mood === 'bright') return 1.15;
  return 1;
}

/** 好況時は 16 分ハイハットを常時追加して華やかにする（純粋関数）。 */
export function denseHatForMood(sectionDense: boolean, mood: Mood): boolean {
  return sectionDense || mood === 'bright';
}

let globalStep = 0;
/** セクション境界でのみ更新するムード（急変防止）。 */
let currentMood: Mood = 'normal';

/** 単音（エンベロープ付き）。デチューンした 2 オシレータ版はメロディで使用。 */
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

/**
 * メロディ専用ボイス：2 オシレータを軽くデチューン＋ビブラートで重ねて
 * チップチューンの安っぽさを和らげる（うるさくならない程度に）。
 */
function melodyVoice(freq: number, t0: number, dur: number, vol: number) {
  const c = ctx;
  if (!c || !master) return;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  // ビブラート（LFO）：わずかな揺れで単調な矩形波に表情を付ける
  const lfo = c.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 5.5;
  const lfoGain = c.createGain();
  lfoGain.gain.value = freq * 0.006;

  [0, 6].forEach((detune) => {
    const osc = c.createOscillator();
    osc.type = 'square';
    osc.frequency.value = freq;
    osc.detune.value = detune;
    lfo.connect(lfoGain).connect(osc.frequency);
    osc.connect(g);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  });
  lfo.start(t0);
  lfo.stop(t0 + dur + 0.02);
  g.connect(master);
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

function getNoiseBuf(c: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 0.06), c.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** ハイハット：短いノイズバースト。 */
function hat(t0: number, vol = 0.14) {
  const c = ctx;
  if (!c || !master) return;
  const src = c.createBufferSource();
  src.buffer = getNoiseBuf(c);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 6500;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
  src.connect(hp).connect(g).connect(master);
  src.start(t0);
}

/** フィル用のスネア風ノイズ（ハットより広帯域・少し長め）。 */
function snareHit(t0: number, vol: number) {
  const c = ctx;
  if (!c || !master) return;
  const src = c.createBufferSource();
  src.buffer = getNoiseBuf(c);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2200;
  bp.Q.value = 0.7;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
  src.connect(bp).connect(g).connect(master);
  src.start(t0);
}

/** フィル用のタム風下降トーン。 */
function tomHit(t0: number, freqStart: number, vol: number) {
  const c = ctx;
  if (!c || !master) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freqStart, t0);
  osc.frequency.exponentialRampToValueAtTime(freqStart * 0.55, t0 + 0.14);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + 0.18);
}

/**
 * セクション終わりの 1 小節に鳴らすドラムフィル。
 * 小節内ステップ（0〜7）に応じてスネア連打→タムの下降で展開を予告する。
 */
function playFill(t0: number, inBar: number) {
  if (inBar < 4) {
    // 前半：スネア風ノイズを 8 分刻みで連打し、後半ほど音量を上げる
    snareHit(t0, 0.12 + inBar * 0.02);
  } else {
    // 後半：タムのように下降するトーンで締めくくる
    tomHit(t0, 260 - (inBar - 4) * 30, 0.35);
  }
}

/** コードスタブ用のローパスフィルタ付きボイス（角を丸めてやわらかく）。 */
function chordStab(freq: number, t0: number, dur: number, vol: number) {
  const c = ctx;
  if (!c || !master) return;
  const osc = c.createOscillator();
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2200;
  lp.Q.value = 0.3;
  const g = c.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(lp).connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** 1 ステップ（8 分音符）分のパートをまとめて発音する。 */
function playStep() {
  const c = ctx;
  if (!c || !master) return;
  const t0 = c.currentTime + 0.02;

  const sectionIdx = sectionIndexAt(globalStep);
  const section = SONG[sectionIdx];
  const localStep = localStepAt(globalStep);
  const barInSection = Math.floor(localStep / STEPS_PER_BAR);
  const bar = section.progression[barInSection % section.progression.length];
  const inBar = localStep % STEPS_PER_BAR;
  const fillBar = isFillBar(localStep);
  const dense = denseHatForMood(section.denseHat, currentMood);
  const hatVol = 0.14 * hatVolumeForMood(currentMood);

  // 四つ打ちキック（各拍頭）＋ハイハット（セクション／景気に応じて 8 分 or 16 分）
  if (inBar % 2 === 0) kick(t0);
  else hat(t0, hatVol);
  if (dense) {
    // 各ステップの中間（16 分裏）にもハットを差し込んで密度を上げる
    hat(t0 + STEP_SEC / 2, hatVol * 0.7);
  }

  // フィル：セクション最終小節はドラムフィルを重ね、展開を予告する
  if (fillBar) playFill(t0, inBar);

  // ベース：ルートとオクターブ上を交互に弾ませる
  const bassSemi = bar.root + (inBar % 4 === 2 ? 12 : 0);
  voice(semi(C3, bassSemi), t0, STEP_SEC * 0.9, 'triangle', 0.5);

  // コードスタブ：2・4 拍の裏で軽く（ローパスでやわらかく）
  if (inBar === 3 || inBar === 7) {
    for (const n of bar.chord) {
      chordStab(semi(C3, n + 12), t0, STEP_SEC * 1.2, 0.08);
    }
  }

  // メロディ（C5 帯・軽くデチューンしたチップチューン風。ムードでスケールを読替）
  const rawNote = section.melody[localStep % section.melody.length];
  const m = applyMoodToNote(rawNote, currentMood);
  if (m != null) {
    let vol = 0.16;
    melodyVoice(semi(C3, m + 24), t0, STEP_SEC * 1.6, vol);
    // 好況時は 1 オクターブ上に薄いディレイ的エコーを重ねて華やかにする
    if (currentMood === 'bright') {
      vol *= 0.35;
      melodyVoice(semi(C3, m + 36), t0 + STEP_SEC * 0.5, STEP_SEC * 1.2, vol);
    }
  }

  globalStep = (globalStep + 1) % STEPS_PER_SONG;

  // ムードの更新はセクション境界（各セクションの先頭ステップ）でのみ行い、
  // 演奏中に急に響きが変わらないようにする。
  if (localStepAt(globalStep) === 0) {
    currentMood = moodFor(useGameStore.getState().economy);
  }
}

export function startBgm(): void {
  const c = audioCtx();
  if (!c || running) return;
  if (c.state === 'suspended') void c.resume();
  master = c.createGain();
  master.connect(c.destination);
  applyVolume();
  running = true;
  globalStep = 0;
  currentMood = moodFor(useGameStore.getState().economy);
  playStep();
  stepTimer = setInterval(playStep, STEP_SEC * 1000);
  // 音量設定の変更に追従
  unsubVolume = useSettingsStore.subscribe(applyVolume);
  // economy の変化は毎ステップ playStep 内でセクション境界にのみ反映するため、
  // gameStore の subscribe は不要（getState() を都度参照するだけで足りる）。
}

export function stopBgm(): void {
  if (stepTimer) clearInterval(stepTimer);
  stepTimer = null;
  unsubVolume?.();
  unsubVolume = null;
  if (master && ctx) {
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
  }
  running = false;
}
