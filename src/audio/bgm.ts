import { useSettingsStore } from '@/store/settingsStore';
import { useGameStore, type GameStore } from '@/store/gameStore';
import type { EconomyLevel } from '@/game/finance';
import { formOf, isScary } from '@/game/akajin';
import { seasonOf, type Season } from '@/game/calendar';
import {
  SONGS,
  parseChord,
  parseMelody,
  type Lead,
  type Note,
  type Song,
  type SongId,
} from './songs';
import { loadTrack, trackAt } from './tracks';

/**
 * 音楽。録音の曲（tracks.ts）を流し、読み込めない環境ではその場で合成して演奏する。
 *
 * - 季節と場面で曲を切り替える。季節の曲は、寄り道のあと続きから鳴らす
 * - 景気が悪いとこもって遅く、良いと少し速くなる
 *
 * 合成のほう（songs.ts の 8 曲）：
 * - 少し先の音まで予約しておく方式なので、描画が重くてもリズムが乱れない
 * - 旋律・対旋律・和音・ベース・打楽器を残響とコンプレッサーでまとめる
 * - 景気が悪いと短調寄りに、良いと華やかになる（段の変わり目で切り替え）
 */

/** BGM の実効ゲイン（控えめに：BGM として主張しすぎない）。 */
export function bgmGain(masterVol: number, bgmVol: number): number {
  return (
    Math.max(0, Math.min(1, masterVol)) *
    Math.max(0, Math.min(1, bgmVol)) *
    0.16
  );
}

/** 1 小節 = 8 ステップ（8 分音符）。4 小節で 1 段、4 段で 1 周。 */
const STEPS_PER_BAR = 8;
const STEPS_PER_SECTION = 32;
const SECTIONS = 4;
const STEPS_PER_SONG = STEPS_PER_SECTION * SECTIONS;

const wrap = (s: number) =>
  ((s % STEPS_PER_SONG) + STEPS_PER_SONG) % STEPS_PER_SONG;

/** 通しのステップ番号から、いま何段目かを求める（純粋関数）。 */
export function sectionIndexAt(globalStep: number): number {
  return Math.floor(wrap(globalStep) / STEPS_PER_SECTION);
}
/** 段の中での位置（0〜31、純粋関数）。 */
export function localStepAt(globalStep: number): number {
  return wrap(globalStep) % STEPS_PER_SECTION;
}
/** 段の最後の小節（太鼓のフィルを入れるところ、純粋関数）。 */
export function isFillBar(localStep: number): boolean {
  return localStep >= STEPS_PER_SECTION - STEPS_PER_BAR;
}

export type Mood = 'gloomy' | 'normal' | 'bright';

/** 景気レベル（1〜5）からムードを決める（純粋関数）。 */
export function moodFor(economy: EconomyLevel): Mood {
  if (economy <= 2) return 'gloomy';
  if (economy >= 4) return 'bright';
  return 'normal';
}

/** 不況のときは長 3・6・7 度を半音下げて短調の響きにする（純粋関数）。 */
export function applyMoodToNote(
  note: number | null,
  mood: Mood,
): number | null {
  if (note == null) return null;
  if (mood !== 'gloomy') return note;
  const oct = Math.floor(note / 12) * 12;
  const rel = ((note % 12) + 12) % 12;
  const darker: Record<number, number> = { 4: 3, 9: 8, 11: 10 };
  return oct + (darker[rel] ?? rel);
}

/** 場面に合う曲を選ぶ（純粋関数）。 */
export function songFor(
  s: Pick<GameStore, 'started' | 'phase' | 'turn' | 'akajin'>,
): SongId {
  if (!s.started) return 'title';
  if (s.phase === 'gameover') return 'result';
  if (s.phase === 'settlement') return 'settle';
  if (s.akajin && isScary(s.akajin)) return 'akajin';
  return seasonOf(s.turn);
}

// ------------------------------------------------------------------ 楽器

/** 音の出口。dry はそのまま、wet は残響へ。 */
type Bus = {
  c: BaseAudioContext;
  dry: GainNode;
  wet: GainNode;
  noise: AudioBuffer;
};

const hz = (semi: number) => 130.81 * 2 ** (semi / 12);

/** 残響の響き（減衰するノイズ）を作る。 */
function impulse(c: BaseAudioContext): AudioBuffer {
  const n = Math.floor(c.sampleRate * 1.7);
  const b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++)
      d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2;
  }
  return b;
}
function noise(c: BaseAudioContext): AudioBuffer {
  const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** 曲ひとつぶんの出口を作る。曲の切り替えは、この出口ごと消して行う。 */
export function makeBus(c: BaseAudioContext, out: AudioNode): Bus {
  const dry = c.createGain();
  const wet = c.createGain();
  const rev = c.createConvolver();
  rev.buffer = impulse(c);
  const back = c.createGain();
  back.gain.value = 0.32;
  dry.connect(out);
  wet.connect(rev).connect(back).connect(out);
  return { c, dry, wet, noise: noise(c) };
}

function envelope(
  b: Bus,
  t: number,
  a: number,
  d: number,
  vol: number,
  send: number,
  pan = 0,
): GainNode {
  const g = b.c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  const p = b.c.createStereoPanner();
  p.pan.value = pan;
  g.connect(p);
  p.connect(b.dry);
  if (send > 0) {
    const s = b.c.createGain();
    s.gain.value = send;
    p.connect(s).connect(b.wet);
  }
  return g;
}

function osc(
  b: Bus,
  type: OscillatorType,
  f: number,
  t: number,
  dur: number,
  to: AudioNode,
  level = 1,
  detune = 0,
): OscillatorNode {
  const o = b.c.createOscillator();
  o.type = type;
  o.frequency.value = f;
  o.detune.value = detune;
  if (level === 1) o.connect(to);
  else {
    const g = b.c.createGain();
    g.gain.value = level;
    o.connect(g).connect(to);
  }
  o.start(t);
  o.stop(t + dur);
  return o;
}

function filter(
  b: Bus,
  type: BiquadFilterType,
  f: number,
  q: number,
  to: AudioNode,
): BiquadFilterNode {
  const n = b.c.createBiquadFilter();
  n.type = type;
  n.frequency.value = f;
  n.Q.value = q;
  n.connect(to);
  return n;
}

function hiss(b: Bus, t: number, dur: number, to: AudioNode): void {
  const s = b.c.createBufferSource();
  s.buffer = b.noise;
  s.start(t, Math.random(), dur);
  s.connect(to);
}

/** 旋律の楽器。 */
function lead(
  b: Bus,
  kind: Lead,
  f: number,
  t: number,
  dur: number,
  vol: number,
  pan: number,
): void {
  const vibrato = (o: OscillatorNode, depth: number) => {
    const g = b.c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(f * depth, t + Math.min(0.35, dur));
    osc(b, 'sine', 5.4, t, dur + 0.3, g);
    g.connect(o.frequency);
  };
  if (kind === 'flute') {
    const g = envelope(b, t, 0.04, dur + 0.12, vol, 0.5, pan);
    vibrato(osc(b, 'sine', f, t, dur + 0.25, g), 0.006);
    osc(b, 'triangle', f, t, dur + 0.25, g, 0.35, 4);
    osc(b, 'sine', f * 2, t, dur + 0.25, g, 0.14);
    hiss(
      b,
      t,
      0.07,
      filter(
        b,
        'bandpass',
        f * 2,
        1.5,
        envelope(b, t, 0.01, 0.07, vol * 0.35, 0.3, pan),
      ),
    );
  } else if (kind === 'brass') {
    const g = envelope(b, t, 0.03, dur + 0.1, vol * 0.62, 0.35, pan);
    const lp = filter(b, 'lowpass', 900, 0.8, g);
    lp.frequency.setValueAtTime(Math.min(9000, f * 1.4), t);
    lp.frequency.linearRampToValueAtTime(Math.min(9000, f * 5.5), t + 0.06);
    lp.frequency.exponentialRampToValueAtTime(
      Math.min(9000, f * 2.6),
      t + dur + 0.1,
    );
    vibrato(osc(b, 'sawtooth', f, t, dur + 0.2, lp, 1, -5), 0.004);
    osc(b, 'sawtooth', f, t, dur + 0.2, lp, 0.8, 6);
    osc(b, 'square', f / 2, t, dur + 0.2, lp, 0.22);
  } else if (kind === 'reed') {
    const g = envelope(b, t, 0.025, dur + 0.08, vol * 0.6, 0.35, pan);
    const lp = filter(b, 'lowpass', Math.min(8000, f * 4), 1, g);
    vibrato(osc(b, 'square', f, t, dur + 0.2, lp, 0.7), 0.005);
    osc(b, 'sawtooth', f, t, dur + 0.2, lp, 0.35, 8);
  } else if (kind === 'koto') {
    const long = Math.max(0.7, dur + 0.5);
    const g = envelope(b, t, 0.004, long, vol * 1.1, 0.45, pan);
    const lp = filter(b, 'lowpass', 6000, 0.7, g);
    lp.frequency.setValueAtTime(Math.min(11000, f * 9), t);
    lp.frequency.exponentialRampToValueAtTime(f * 1.6, t + long * 0.6);
    const o = osc(b, 'sawtooth', f, t, long, lp, 0.55);
    o.frequency.setValueAtTime(f * 1.018, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    osc(b, 'triangle', f, t, long, lp, 0.8);
  } else {
    // ベル：周波数変調
    const long = Math.max(1.1, dur + 0.8);
    const g = envelope(b, t, 0.003, long, vol * 0.95, 0.7, pan);
    const car = osc(b, 'sine', f, t, long, g);
    const m = b.c.createGain();
    m.gain.setValueAtTime(f * 2.2, t);
    m.gain.exponentialRampToValueAtTime(f * 0.05, t + 0.5);
    osc(b, 'sine', f * 3.5, t, long, m);
    m.connect(car.frequency);
    osc(b, 'sine', f * 2, t, long, g, 0.2);
  }
}

function kick(b: Bus, t: number, vol: number): void {
  const g = envelope(b, t, 0.002, 0.16, vol, 0);
  const o = osc(b, 'sine', 150, t, 0.2, g);
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(46, t + 0.1);
}
function snare(b: Bus, t: number, vol: number): void {
  hiss(
    b,
    t,
    0.16,
    filter(
      b,
      'highpass',
      1500,
      0.6,
      envelope(b, t, 0.001, 0.14, vol, 0.25, 0.08),
    ),
  );
  osc(b, 'triangle', 190, t, 0.1, envelope(b, t, 0.001, 0.08, vol * 0.7, 0));
}
function hat(b: Bus, t: number, vol: number, open = false): void {
  hiss(
    b,
    t,
    open ? 0.2 : 0.05,
    filter(
      b,
      'highpass',
      7500,
      0.7,
      envelope(b, t, 0.001, open ? 0.18 : 0.04, vol, 0.05, 0.3),
    ),
  );
}
function tom(b: Bus, t: number, f: number, vol: number, pan: number): void {
  const o = osc(
    b,
    'sine',
    f,
    t,
    0.3,
    envelope(b, t, 0.002, 0.24, vol, 0.25, pan),
  );
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.2);
}
function wood(b: Bus, t: number, f: number, vol: number): void {
  osc(b, 'sine', f, t, 0.07, envelope(b, t, 0.001, 0.05, vol, 0.3, -0.35));
}

// ------------------------------------------------------------------ 演奏

type Score = { notes: Note[][]; chords: ReturnType<typeof parseChord>[][] };
const scores = new Map<SongId, Score>();
function scoreOf(id: SongId): Score {
  let s = scores.get(id);
  if (!s) {
    s = {
      notes: SONGS[id].melody.map(parseMelody),
      chords: SONGS[id].chords.map((c) => c.split(' ').map(parseChord)),
    };
    scores.set(id, s);
  }
  return s;
}

function drums(
  b: Bus,
  song: Song,
  t: number,
  i: number,
  mood: Mood,
  fill: boolean,
): void {
  const soft = mood === 'gloomy' ? 0.7 : 1;
  const half = 60 / song.bpm / 4;
  if (fill && i >= 4) {
    snare(b, t, 0.16 + (i - 4) * 0.05);
    tom(b, t, 250 - (i - 4) * 34, 0.4, (i - 5.5) * 0.25);
    if (i === 4) kick(b, t, 0.7);
    return;
  }
  if (song.beat === 'pop') {
    if (i === 0 || i === 4 || i === 5) kick(b, t, 0.8);
    if (i === 2 || i === 6) snare(b, t, 0.34 * soft);
    hat(b, t, (i % 2 ? 0.13 : 0.08) * soft, i === 7);
    if (mood === 'bright') hat(b, t + half, 0.06);
  } else if (song.beat === 'bossa') {
    if (i === 0 || i === 3 || i === 4 || i === 7)
      kick(b, t, i % 4 ? 0.42 : 0.66);
    if ([0, 3, 6].includes(i)) wood(b, t, 1250, 0.2);
    if (i === 2 || i === 5) wood(b, t, 940, 0.16);
    hat(b, t, 0.07 * soft);
    hat(b, t + half, 0.04 * soft);
  } else if (song.beat === 'march') {
    if (i % 4 === 0) kick(b, t, 0.8);
    if (i % 2 === 1 || i === 6) snare(b, t, (i === 6 ? 0.3 : 0.15) * soft);
    if (i === 7) snare(b, t + half, 0.14);
    if (i % 2 === 0) hat(b, t, 0.08);
  } else if (song.beat === 'soft') {
    if (i === 0 || i === 5) kick(b, t, 0.5);
    if (i === 4) wood(b, t, 720, 0.18);
    if (i % 2 === 1) hat(b, t, 0.05 * soft);
  } else {
    if (i === 0 || i === 3) tom(b, t, 92, 0.5, 0);
    if (i === 6) tom(b, t, 128, 0.32, 0.3);
    if (i % 2 === 1) wood(b, t, i % 4 === 1 ? 560 : 480, 0.18);
  }
}

/** 8 分音符 1 つぶんの、全パートの音を予約する。 */
function playStep(
  b: Bus,
  id: SongId,
  step: number,
  t: number,
  mood: Mood,
): void {
  const song = SONGS[id];
  const sc = scoreOf(id);
  const sec = sectionIndexAt(step);
  const local = localStepAt(step);
  const i = local % STEPS_PER_BAR;
  const chord = sc.chords[sec][Math.floor(local / STEPS_PER_BAR)];
  const len = 60 / song.bpm / 2;
  const at = i % 2 ? t + len * song.swing : t;
  // 決まった曲調のものは景気で変えない
  const m: Mood =
    id === 'title' || id === 'result' || id === 'akajin' ? 'normal' : mood;
  const tune = (n: number) => song.key + (applyMoodToNote(n, m) ?? n);

  drums(b, song, at, i, m, isFillBar(local));

  // ベース
  const bossa = song.beat === 'bossa';
  const hit = bossa
    ? [0, 3, 4, 7]
    : song.beat === 'soft'
      ? [0, 4, 6]
      : song.beat === 'creep'
        ? [0, 3, 6]
        : [0, 2, 3, 4, 6, 7];
  if (hit.includes(i)) {
    const up = i === 3 || i === 7 ? (bossa ? 7 : 12) : i === 4 && bossa ? 7 : 0;
    const f = hz(tune(chord.root + up) - (chord.root + song.key > 9 ? 24 : 12));
    const g = envelope(b, at, 0.008, len * 1.25, 0.42, 0);
    const lp = filter(b, 'lowpass', 720, 1.2, g);
    osc(b, 'triangle', f, at, len * 1.5, lp);
    osc(b, 'sawtooth', f, at, len * 1.5, lp, 0.22);
  }

  // やわらかい弦の和音（小節の頭でのばす）
  if (i === 0)
    chord.notes.forEach((n, k) => {
      const long = len * 7.4;
      const g = b.c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(0.045, at + 0.22);
      g.gain.setValueAtTime(0.045, at + long * 0.75);
      g.gain.linearRampToValueAtTime(0.0001, at + long + 0.25);
      g.connect(b.dry);
      const s = b.c.createGain();
      s.gain.value = 0.7;
      g.connect(s).connect(b.wet);
      const lp = filter(b, 'lowpass', 1500, 0.4, g);
      osc(b, 'sawtooth', hz(tune(n) + 12), at, long + 0.3, lp, 1, -7 + k * 7);
      osc(b, 'sawtooth', hz(tune(n) + 12), at, long + 0.3, lp, 0.8, 8 - k * 5);
    });

  // 刻みの和音
  const stab = bossa
    ? [1, 3, 6]
    : song.beat === 'soft'
      ? [2, 6]
      : song.beat === 'creep'
        ? [2, 5]
        : [1, 3, 5, 7];
  if (stab.includes(i))
    for (const n of chord.notes) {
      const g = envelope(b, at, 0.004, len * 0.7, 0.05, 0.2, -0.3);
      osc(b, 'triangle', hz(tune(n) + 12), at, len, g);
      osc(b, 'square', hz(tune(n) + 12), at, len, g, 0.18);
    }

  // 旋律。B の段は楽器を替え、最後の段は重ねる
  for (const n of sc.notes[sec])
    if (n.step === local) {
      const f = hz(tune(n.semi) + 24);
      const dur = n.len * len * 0.92;
      lead(b, sec === 2 ? song.second : song.lead, f, at, dur, 0.24, 0.08);
      if (sec === 3 || (sec === 1 && m === 'bright'))
        lead(b, song.second, f, at, dur, 0.08, -0.4);
    }

  // 対旋律：分散和音をベルで。前半はお休みしてメリハリを
  if (sec > 0 && i % 2 === 0 && song.beat !== 'creep') {
    const n = chord.notes[(i / 2) % 3] + (i === 6 ? 12 : 0);
    lead(
      b,
      song.second === 'brass' ? 'bell' : song.second,
      hz(tune(n) + 24),
      at,
      len * 0.8,
      0.045,
      0.5,
    );
  }
}

/** まとめて予約する（試し書き出しと音量の確認用）。戻り値は秒数。 */
export function renderSong(b: Bus, id: SongId, steps = STEPS_PER_SONG): number {
  const len = 60 / SONGS[id].bpm / 2;
  for (let i = 0; i < steps; i++) playStep(b, id, i, i * len + 0.05, 'normal');
  return steps * len;
}

// ------------------------------------------------------------------ 進行

/** 予約しておく長さと、見に来る間隔（秒）。 */
const AHEAD = 0.35;
const TICK = 90;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let duck: GainNode | null = null;
/** 合成の曲だけを通す、まとめのコンプレッサー。 */
let glue: DynamicsCompressorNode | null = null;
let ambience: GainNode | null = null;
let hush: AudioBuffer | null = null;
let bus: Bus | null = null;
let fade: GainNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let off: (() => void)[] = [];
let song: SongId = 'title';
let big = false;
let step = 0;
let nextAt = 0;
let mood: Mood = 'normal';
let birdAt = 0;

/** 録音の曲の、いま鳴っているもの。 */
type Playing = {
  src: AudioBufferSourceNode;
  tone: BiquadFilterNode;
  index: number;
  /** 曲の頭が鳴った（はずの）時刻。 */
  from: number;
};
let playing: Playing | null = null;
/** 季節の曲は、寄り道から戻ったときに続きから鳴らす。 */
const resume = new Map<SongId, { index: number; at: number }>();
const SEASONS: readonly SongId[] = ['spring', 'summer', 'autumn', 'winter'];
/** 録音は -18 LUFS にそろえてある。合成の曲より少しだけ前に出す。 */
const TRACK_GAIN = 1.45;
/** 曲の切り替えごとに増える番号。遅れて届いた読み込みを捨てるため。 */
let ticket = 0;

/** 景気による曲の表情：不況はこもって少し遅く、好況は明るく少し速い。 */
export function toneFor(m: Mood): { rate: number; cutoff: number } {
  if (m === 'gloomy') return { rate: 0.965, cutoff: 2600 };
  if (m === 'bright') return { rate: 1.03, cutoff: 20000 };
  return { rate: 1, cutoff: 20000 };
}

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

function applyVolume(): void {
  if (!ctx || !master) return;
  const s = useSettingsStore.getState();
  master.gain.setTargetAtTime(
    bgmGain(s.masterVolume, s.bgmVolume) * 3.4,
    ctx.currentTime,
    0.2,
  );
}

/** 曲を替える。前の曲はすっと消す。 */
function change(to: SongId, isBig: boolean): void {
  if (!ctx || !duck) return;
  const t = ctx.currentTime;
  if (playing && SEASONS.includes(song) && playing.src.buffer)
    resume.set(song, {
      index: playing.index,
      at: (t - playing.from) % playing.src.buffer.duration,
    });
  if (fade) {
    const old = fade;
    const src = playing?.src;
    old.gain.cancelScheduledValues(t);
    old.gain.setTargetAtTime(0, t, 0.16);
    if (src) src.onended = null;
    setTimeout(() => {
      src?.stop();
      old.disconnect();
    }, 2500);
  }
  fade = ctx.createGain();
  fade.connect(duck);
  bus = null;
  playing = null;
  song = to;
  big = isBig;
  mood = moodFor(useGameStore.getState().economy);
  const kept = resume.get(to);
  void playTrack(++ticket, kept?.index ?? 0, kept?.at ?? 0);
}

/** 録音の曲を鳴らす。だめなら合成の曲にする。 */
async function playTrack(my: number, index: number, at: number) {
  const c = ctx;
  if (!c) return;
  const id = trackAt(song, index, big);
  let buffer: AudioBuffer;
  try {
    buffer = await loadTrack(c, id);
  } catch {
    if (my === ticket) playSynth();
    return;
  }
  if (my !== ticket || !fade) return;
  const src = c.createBufferSource();
  src.buffer = buffer;
  const tone = c.createBiquadFilter();
  tone.type = 'lowpass';
  tone.Q.value = 0.3;
  const level = c.createGain();
  level.gain.value = TRACK_GAIN;
  src.connect(tone).connect(level).connect(fade);
  // 次も同じ曲なら、継ぎ目なくくり返す
  src.loop = trackAt(song, index + 1, big) === id;
  src.onended = () => {
    if (my === ticket) void playTrack(my, index + 1, 0);
  };
  const start = c.currentTime + 0.05;
  // 途中から始めるときは、ふわっと入る
  if (at > 0) {
    fade.gain.setValueAtTime(0, start);
    fade.gain.linearRampToValueAtTime(1, start + 0.8);
  }
  src.start(start, at);
  playing = { src, tone, index, from: start - at };
  color(true);
}

/** 景気に合わせて、録音の曲の表情を変える。 */
function color(now = false): void {
  if (!ctx || !playing) return;
  const { rate, cutoff } = toneFor(SEASONS.includes(song) ? mood : 'normal');
  const lag = now ? 0.01 : 0.8;
  playing.src.playbackRate.setTargetAtTime(rate, ctx.currentTime, lag);
  playing.tone.frequency.setTargetAtTime(cutoff, ctx.currentTime, lag);
}

/** 合成の曲（録音が使えないとき）。 */
function playSynth(): void {
  if (!ctx || !fade || !glue) return;
  fade.disconnect();
  fade.connect(glue);
  bus = makeBus(ctx, fade);
  step = 0;
  nextAt = ctx.currentTime + 0.3;
}

function tick(): void {
  if (!ctx) return;
  if (bus) {
    // タブが裏にいた間に遅れた分は、鳴らさずに今へ追いつく
    if (nextAt < ctx.currentTime - 0.1) nextAt = ctx.currentTime + 0.05;
    while (nextAt < ctx.currentTime + AHEAD) {
      if (localStepAt(step) === 0)
        mood = moodFor(useGameStore.getState().economy);
      playStep(bus, song, step, nextAt, mood);
      nextAt += 60 / SONGS[song].bpm / 2;
      step = wrap(step + 1);
    }
  } else {
    const m = moodFor(useGameStore.getState().economy);
    if (m !== mood) {
      mood = m;
      color();
    }
  }
  critters();
}

/** 季節の鳥や虫の声を、ときどき小さく鳴らす。 */
function critters(): void {
  if (!ctx || !ambience || !hush || ctx.currentTime < birdAt) return;
  const s = useGameStore.getState();
  const season: Season = s.started ? seasonOf(s.turn) : 'spring';
  birdAt = ctx.currentTime + 4 + Math.random() * 7;
  if (season === 'winter') return;
  const b: Bus = { c: ctx, dry: ambience, wet: ambience, noise: hush };
  const t = ctx.currentTime + 0.1;
  const pan = Math.random() * 1.6 - 0.8;
  if (season === 'spring') {
    const f = 2500 + Math.random() * 900;
    for (let i = 0; i < 3; i++) {
      const at = t + i * 0.16;
      const o = osc(
        b,
        'sine',
        f,
        at,
        0.12,
        envelope(b, at, 0.02, 0.08, 0.05, 0, pan),
      );
      o.frequency.setValueAtTime(f * (i === 2 ? 1.35 : 1), at);
      o.frequency.exponentialRampToValueAtTime(
        f * (i === 2 ? 0.9 : 1.2),
        at + 0.1,
      );
    }
  } else {
    // 夏はセミ、秋はスズムシ
    const f = season === 'summer' ? 4300 : 3900;
    const n = season === 'summer' ? 26 : 12;
    for (let i = 0; i < n; i++)
      osc(
        b,
        season === 'summer' ? 'sawtooth' : 'sine',
        f,
        t + i * 0.06,
        0.05,
        envelope(
          b,
          t + i * 0.06,
          0.01,
          0.035,
          (season === 'summer' ? 0.008 : 0.02) *
            Math.sin(((i + 1) / (n + 1)) * Math.PI),
          0,
          pan,
        ),
      );
  }
}

/** 波の音をごく小さく流し続ける。 */
function waves(c: AudioContext, to: AudioNode, sea: AudioBuffer): void {
  const s = c.createBufferSource();
  s.buffer = sea;
  s.loop = true;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 520;
  const g = c.createGain();
  g.gain.value = 0.045;
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.11;
  const depth = c.createGain();
  depth.gain.value = 0.035;
  lfo.connect(depth).connect(g.gain);
  s.connect(lp).connect(g).connect(to);
  s.start();
  lfo.start();
}

export function startBgm(): void {
  const c = audioCtx();
  if (!c || timer) return;
  if (c.state === 'suspended') void c.resume();
  glue = c.createDynamicsCompressor();
  glue.threshold.value = -16;
  glue.ratio.value = 3;
  glue.attack.value = 0.006;
  glue.release.value = 0.2;
  master = c.createGain();
  master.gain.value = 0;
  duck = c.createGain();
  glue.connect(duck).connect(master).connect(c.destination);
  ambience = c.createGain();
  ambience.connect(master);
  hush = noise(c);
  waves(c, ambience, hush);
  applyVolume();
  const isBig = (s: GameStore) => !!s.akajin && formOf(s.akajin) === 'big';
  const first = useGameStore.getState();
  change(songFor(first), isBig(first));
  timer = setInterval(tick, TICK);
  off = [
    useSettingsStore.subscribe(applyVolume),
    useGameStore.subscribe((s, p) => {
      const to = songFor(s);
      if (!s.started) resume.clear();
      if (to !== song || (to === 'akajin' && isBig(s) !== big))
        change(to, isBig(s));
      // ファンファーレや悪さの間は音楽を下げて、効果音を聞かせる
      const loud = (x: GameStore) =>
        x.phase === 'arrival' || x.phase === 'mischief';
      if (loud(s) !== loud(p) && duck && ctx)
        duck.gain.setTargetAtTime(loud(s) ? 0.38 : 1, ctx.currentTime, 0.12);
    }),
  ];
}

export function stopBgm(): void {
  if (timer) clearInterval(timer);
  timer = null;
  off.forEach((f) => f());
  off = [];
  if (master && ctx) master.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
  const m = master;
  const src = playing?.src;
  if (src) src.onended = null;
  setTimeout(() => {
    src?.stop();
    m?.disconnect();
  }, 1500);
  ticket++;
  playing = null;
  fade = bus = master = duck = glue = null;
}
