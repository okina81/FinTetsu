import { useSettingsStore } from '@/store/settingsStore';
import { RECIPES, loadSamples, playLayers, type Recipe } from './samples';

/**
 * 効果音エンジン（WebAudio）。録音の重ね合わせ（samples.ts）と合成音で鳴らす。
 * 録音が読み込めない環境では、合成音だけで全部の場面をまかなう。
 *
 * AudioContext はユーザー操作後でないと音を出せないため、最初の操作で
 * unlockAudio() を呼んで resume する。音量は settingsStore の
 * master × se を都度参照する。
 */

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let hissBuf: AudioBuffer | null = null;

function audioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    // 出口：短いこだまを足して、音に広がりを出す
    out = ctx.createGain();
    out.connect(ctx.destination);
    const d = ctx.createDelay(0.5);
    d.delayTime.value = 0.13;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    out.connect(d).connect(lp).connect(fb).connect(d);
    lp.connect(wet).connect(ctx.destination);
  }
  return ctx;
}

/** 効果音の実効ゲイン（純粋関数・テスト用）。 */
export function seGain(master: number, se: number): number {
  return Math.max(0, Math.min(1, master)) * Math.max(0, Math.min(1, se));
}

function gain(): number {
  const s = useSettingsStore.getState();
  return seGain(s.masterVolume, s.seVolume);
}

/** 初回ユーザー操作で AudioContext を起動／再開する。 */
export function unlockAudio(): void {
  const c = audioCtx();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  loadSamples(c);
}

type ToneOpts = {
  freq: number;
  dur: number;
  type?: OscillatorType;
  /** 0–1 のこの音の相対音量。 */
  vol?: number;
  /** 周波数の終端（スイープ）。 */
  freqEnd?: number;
  delay?: number;
};

/** 1 音をエンベロープ付きで鳴らす。 */
function tone({
  freq,
  dur,
  type = 'sine',
  vol = 1,
  freqEnd,
  delay = 0,
}: ToneOpts) {
  const c = audioCtx();
  if (!c || !out) return;
  const g = gain() * vol;
  if (g <= 0) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const env = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (freqEnd)
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
  // 軽いアタック → 指数減衰
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(g * 0.6, t0 + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(env).connect(out);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** ざらっとした音（蒸気・打撃・歓声）。 */
function hiss(o: {
  dur: number;
  freq: number;
  freqEnd?: number;
  q?: number;
  vol: number;
  delay?: number;
  type?: BiquadFilterType;
}): void {
  const c = audioCtx();
  if (!c || !out) return;
  const g = gain() * o.vol;
  if (g <= 0) return;
  if (!hissBuf) {
    hissBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = hissBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = c.currentTime + (o.delay ?? 0);
  const src = c.createBufferSource();
  src.buffer = hissBuf;
  const f = c.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq, t0);
  if (o.freqEnd)
    f.frequency.exponentialRampToValueAtTime(o.freqEnd, t0 + o.dur);
  f.Q.value = o.q ?? 0.8;
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(g, t0 + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  src.connect(f).connect(env).connect(out);
  src.start(t0, Math.random(), o.dur + 0.05);
}

/** ちりん、とコインの音。 */
function coin(delay: number, vol = 0.3): void {
  const f = 1900 + Math.random() * 700;
  tone({ freq: f, dur: 0.22, type: 'sine', vol, delay });
  tone({ freq: f * 1.51, dur: 0.16, type: 'sine', vol: vol * 0.5, delay });
}

const A4 = 440;
/** 半音オフセットから周波数。 */
const note = (semi: number) => A4 * Math.pow(2, semi / 12);

const synth = {
  /** サイコロ：短い上昇ブリップ。 */
  dice() {
    tone({ freq: 320, freqEnd: 720, dur: 0.18, type: 'square', vol: 0.5 });
  },
  /** 1 マス移動：軽いチック。 */
  step() {
    // シュッ、ガタンと線路を進む音
    hiss({ dur: 0.13, freq: 900, freqEnd: 420, vol: 0.4 });
    tone({ freq: 210, freqEnd: 120, dur: 0.07, type: 'triangle', vol: 0.4 });
    tone({
      freq: 190,
      freqEnd: 110,
      dur: 0.07,
      type: 'triangle',
      vol: 0.3,
      delay: 0.07,
    });
  },
  /** 到着：明るい二音チャイム。 */
  arrive() {
    tone({ freq: note(4), dur: 0.16, type: 'sine', vol: 0.6 });
    tone({ freq: note(11), dur: 0.22, type: 'sine', vol: 0.6, delay: 0.09 });
  },
  /** 支店設立／強化：きらめくアルペジオ。 */
  build() {
    // トンカン、できあがり
    for (const d of [0, 0.11, 0.22])
      hiss({ dur: 0.05, freq: 1900, q: 3, vol: 0.7, delay: d });
    hiss({ dur: 0.35, freq: 500, vol: 0.25, delay: 0.3, type: 'lowpass' });
    [0, 4, 7].forEach((s, i) =>
      tone({
        freq: note(s + 7),
        dur: 0.3,
        type: 'triangle',
        vol: 0.5,
        delay: 0.32 + i * 0.06,
      }),
    );
  },
  /** 手数料支払い：低い下降音。 */
  fee() {
    for (let i = 0; i < 5; i++) coin(i * 0.07, 0.18);
    tone({ freq: 300, freqEnd: 150, dur: 0.28, type: 'sawtooth', vol: 0.45 });
  },
  /** イベント：カテゴリで明暗を変える。 */
  event(category: 'chance' | 'happening' | 'regional') {
    if (category === 'happening') {
      tone({ freq: 260, freqEnd: 120, dur: 0.4, type: 'sawtooth', vol: 0.5 });
    } else {
      tone({ freq: note(7), dur: 0.16, type: 'sine', vol: 0.55 });
      tone({ freq: note(12), dur: 0.24, type: 'sine', vol: 0.55, delay: 0.1 });
    }
  },
  /** 勝利ファンファーレ。 */
  win() {
    [0, 4, 7, 12].forEach((s, i) =>
      tone({
        freq: note(s),
        dur: 0.3,
        type: 'triangle',
        vol: 0.6,
        delay: i * 0.12,
      }),
    );
  },
  /** サイコロが転がる音。 */
  tick() {
    tone({ freq: 900, dur: 0.03, type: 'square', vol: 0.12 });
  },
  /** カーソル移動。 */
  cursor() {
    tone({ freq: 880, dur: 0.035, type: 'triangle', vol: 0.22 });
  },
  /** 青マス。 */
  plus() {
    for (let i = 0; i < 9; i++) coin(0.1 + i * 0.075);
    [0, 4, 7, 12, 16].forEach((s, i) =>
      tone({
        freq: note(s + 3),
        dur: 0.14,
        type: 'triangle',
        vol: 0.5,
        delay: i * 0.07,
      }),
    );
  },
  /** 赤マス。 */
  minus() {
    [7, 3, 0, -5].forEach((s, i) =>
      tone({
        freq: note(s - 12),
        dur: 0.2,
        type: 'sawtooth',
        vol: 0.35,
        delay: i * 0.13,
      }),
    );
  },
  /** カードを手に入れた・使った。 */
  card() {
    [12, 19, 24].forEach((s, i) =>
      tone({
        freq: note(s),
        dur: 0.12,
        type: 'sine',
        vol: 0.5,
        delay: i * 0.05,
      }),
    );
  },
  /** カードの攻防：ヒュッと飛んで、当たる・防ぐ・はね返す。 */
  duel(outcome: 'hit' | 'guard' | 'mirror') {
    tone({ freq: 300, freqEnd: 1500, dur: 0.4, type: 'sawtooth', vol: 0.18 });
    hiss({ dur: 0.45, freq: 3000, vol: 0.2 });
    if (outcome === 'hit') {
      hiss({ dur: 0.4, freq: 700, vol: 0.55, delay: 0.55 });
      tone({
        freq: 160,
        freqEnd: 45,
        dur: 0.4,
        type: 'square',
        vol: 0.4,
        delay: 0.55,
      });
    } else {
      for (const [i, f] of [1568, 2093].entries())
        tone({
          freq: f,
          dur: 0.35,
          type: 'triangle',
          vol: 0.45,
          delay: 0.55 + i * 0.06,
        });
      if (outcome === 'mirror')
        tone({
          freq: 1500,
          freqEnd: 250,
          dur: 0.4,
          type: 'sawtooth',
          vol: 0.2,
          delay: 0.75,
        });
    }
  },
  /** 汽笛（自分の番）。 */
  whistle() {
    // ポッポー
    for (const [d, len] of [
      [0, 0.14],
      [0.2, 0.55],
    ] as const) {
      for (const f of [587, 740, 880])
        tone({
          freq: f,
          freqEnd: f * 0.97,
          dur: len,
          type: 'triangle',
          vol: 0.24,
          delay: d,
        });
      hiss({ dur: len, freq: 2400, vol: 0.12, delay: d });
    }
  },
  /** 目的地に一番乗り。 */
  goal() {
    // 花火と歓声
    for (const d of [0.7, 1.25, 1.7, 2.3, 2.7]) {
      tone({
        freq: 95,
        freqEnd: 38,
        dur: 0.5,
        type: 'sine',
        vol: 0.8,
        delay: d,
      });
      hiss({ dur: 0.7, freq: 2200, freqEnd: 500, vol: 0.3, delay: d });
    }
    hiss({ dur: 2.6, freq: 1300, q: 0.6, vol: 0.16, delay: 0.4 });
    [0, 0, 0, 5, 9, 12, 9, 12].forEach((s, i) =>
      tone({
        freq: note(s),
        dur: i === 7 ? 0.6 : 0.16,
        type: 'square',
        vol: 0.3,
        delay: i * 0.12,
      }),
    );
  },
  /** アカジンの高笑い。k = 声の高さ。 */
  cackle(k = 1) {
    [0, 0.13, 0.25, 0.36, 0.46].forEach((delay, i) => {
      const f = 420 * k * (1 + (i % 2) * 0.18) * 0.95 ** i;
      tone({
        freq: f * 1.35,
        freqEnd: f,
        dur: 0.1,
        type: 'square',
        vol: 0.22,
        delay,
      });
      tone({
        freq: f * 2.7,
        freqEnd: f * 2,
        dur: 0.07,
        type: 'triangle',
        vol: 0.16,
        delay,
      });
    });
  },
  /** 変身の前ぶれ：低いうなりが、だんだんせり上がる。 */
  brew() {
    tone({ freq: 48, freqEnd: 190, dur: 1.7, type: 'sawtooth', vol: 0.34 });
    tone({ freq: 51, freqEnd: 203, dur: 1.7, type: 'sawtooth', vol: 0.26 });
    hiss({ dur: 1.7, freq: 200, freqEnd: 2400, vol: 0.35, type: 'bandpass' });
    for (let i = 0; i < 9; i++)
      tone({
        freq: 70,
        freqEnd: 42,
        dur: 0.12,
        vol: 0.5,
        delay: 1.7 * (1 - 0.72 ** i),
      });
  },
  /** 変身した瞬間。福の姿なら明るい和音。 */
  morph(lucky: boolean) {
    hiss({ dur: 0.9, freq: 5200, freqEnd: 160, vol: 0.7, type: 'lowpass' });
    tone({ freq: 95, freqEnd: 30, dur: 1, vol: 0.8 });
    (lucky ? [0, 4, 7, 12, 16] : [-12, -6, 0, 1, 6]).forEach((s) =>
      tone({
        freq: note(s),
        dur: 1.3,
        type: lucky ? 'triangle' : 'sawtooth',
        vol: lucky ? 0.3 : 0.2,
        delay: 0.05,
      }),
    );
  },
  /** ずしん。 */
  slam() {
    tone({ freq: 120, freqEnd: 34, dur: 0.45, vol: 0.85 });
    hiss({ dur: 0.3, freq: 900, freqEnd: 120, vol: 0.55, type: 'lowpass' });
  },
  boing() {
    tone({ freq: 170, freqEnd: 520, dur: 0.2, type: 'triangle', vol: 0.45 });
  },
  /** 泡がはじける。 */
  pop() {
    hiss({ dur: 0.16, freq: 7000, freqEnd: 900, vol: 0.95, type: 'highpass' });
    tone({ freq: 900, freqEnd: 60, dur: 0.22, type: 'square', vol: 0.4 });
    tone({
      freq: 700,
      freqEnd: 90,
      dur: 1.5,
      type: 'triangle',
      vol: 0.3,
      delay: 0.2,
    });
  },
  /** 鎖のじゃらじゃら。 */
  rattle() {
    for (let i = 0; i < 9; i++)
      tone({
        freq: 1500 + ((i * 677) % 1300),
        dur: 0.05,
        type: 'square',
        vol: 0.13,
        delay: i * 0.055,
      });
    hiss({ dur: 0.5, freq: 4200, vol: 0.2, type: 'bandpass' });
  },
  /** ビリッ。 */
  rip() {
    hiss({ dur: 0.26, freq: 1500, freqEnd: 5200, vol: 0.6, type: 'bandpass' });
  },
  /** ロケットの発射。 */
  rocket() {
    hiss({ dur: 1.7, freq: 300, freqEnd: 2600, vol: 0.65, type: 'bandpass' });
    tone({ freq: 60, freqEnd: 320, dur: 1.4, type: 'sawtooth', vol: 0.3 });
  },
  snore() {
    hiss({ dur: 0.7, freq: 260, freqEnd: 420, vol: 0.4, type: 'bandpass' });
    tone({ freq: 620, freqEnd: 900, dur: 0.5, vol: 0.14, delay: 0.8 });
  },
  /** 目的地の発表：ジャン！ */
  reveal() {
    for (const s of [-5, 0, 4, 7, 12])
      tone({ freq: note(s - 2), dur: 0.9, type: 'sawtooth', vol: 0.14 });
    hiss({ dur: 1.1, freq: 6000, vol: 0.28, type: 'highpass' });
    tone({ freq: 110, freqEnd: 45, dur: 0.4, type: 'sine', vol: 0.8 });
  },
  /** 取引線がつながる：ぴん、と張る音。 */
  link() {
    tone({ freq: note(-5), freqEnd: note(7), dur: 0.18, vol: 0.45 });
    tone({ freq: note(12), dur: 0.3, type: 'triangle', vol: 0.5, delay: 0.14 });
    coin(0.2);
  },
  /** 決済ドミノの k 本目。つながるほど音が上がっていく。 */
  domino(k: number) {
    // 明るい五音音階を上り、2 オクターブで頭打ち
    const n = Math.min(k, 14);
    const semi = [0, 2, 4, 7, 9][n % 5] + 12 * Math.floor(n / 5) - 9;
    tone({ freq: note(semi), dur: 0.22, type: 'triangle', vol: 0.6 });
    tone({ freq: note(semi + 12), dur: 0.14, vol: 0.3, delay: 0.02 });
    coin(0.05, 0.16);
  },
  /** 締め日の鐘。 */
  closing() {
    for (const [f, vol] of [
      [294, 0.6],
      [441, 0.35],
      [810, 0.2],
    ] as const)
      tone({ freq: f, dur: 1.6, vol });
    hiss({ dur: 0.5, freq: 3000, vol: 0.12, delay: 0.02 });
  },
  /** 取引先の SOS。 */
  alarm() {
    for (let i = 0; i < 3; i++) {
      tone({ freq: 740, dur: 0.12, type: 'square', vol: 0.3, delay: i * 0.3 });
      tone({
        freq: 554,
        dur: 0.12,
        type: 'square',
        vol: 0.3,
        delay: 0.14 + i * 0.3,
      });
    }
  },
  /** 倒産：ガラガラと崩れる。 */
  crash() {
    for (let i = 0; i < 7; i++)
      hiss({
        dur: 0.3,
        freq: 700 - i * 70,
        vol: 0.6,
        delay: i * 0.09 + Math.random() * 0.04,
      });
    tone({ freq: 120, freqEnd: 30, dur: 1.1, type: 'sawtooth', vol: 0.45 });
  },
  /** 新聞が回りながら届く。 */
  paper() {
    for (let i = 0; i < 5; i++)
      hiss({ dur: 0.1, freq: 1800, vol: 0.3, delay: i * 0.13 });
    hiss({ dur: 0.2, freq: 500, vol: 0.7, delay: 0.7, type: 'lowpass' });
  },
  /** 社長のおしゃべり。席ごとに声の高さがちがう。 */
  voice(seat: number, len = 6) {
    const base = [330, 215, 165, 420][seat % 4];
    const n = Math.min(9, Math.max(3, Math.round(len / 2)));
    for (let i = 0; i < n; i++) {
      const f = base * (1 + ((i * 7 + len) % 5) * 0.07 - (i / n) * 0.12);
      const up = i === n - 1 ? 1.22 : 0.92;
      const delay = i * 0.085;
      tone({
        freq: f,
        freqEnd: f * up,
        dur: 0.075,
        type: seat % 4 === 1 ? 'sawtooth' : 'triangle',
        vol: seat % 4 === 1 ? 0.16 : 0.34,
        delay,
      });
      tone({ freq: f * 3, freqEnd: f * 2.4, dur: 0.05, vol: 0.09, delay });
    }
  },
  /** UI クリック。 */
  click() {
    tone({ freq: 660, dur: 0.04, type: 'square', vol: 0.2 });
  },
};

/** 録音があれば録音で、なければ合成音で鳴らす。 */
export const sfx = Object.fromEntries(
  Object.entries(synth).map(([name, play]) => {
    const recipe = (
      RECIPES as Record<string, ((...a: unknown[]) => Recipe) | undefined>
    )[name];
    const raw = play as (...a: unknown[]) => void;
    if (!recipe) return [name, raw];
    return [
      name,
      (...a: unknown[]) => {
        const c = audioCtx();
        const { layers, synth: both } = recipe(...a);
        if (!c || !out || !playLayers(c, out, layers, gain()) || both)
          raw(...a);
      },
    ];
  }),
) as typeof synth;
