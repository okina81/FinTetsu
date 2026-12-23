/**
 * 録音の効果音（public/audio/se）。出どころは public/audio/CREDITS.md。
 *
 * 1 つの場面の音は、いくつかの録音を時間差で重ねて作る（sfx.ts の合成音と
 * 組み合わせるものもある）。まだ読み込めていない・再生できない環境では、
 * 呼び出し側が合成音だけで鳴らす。
 */
export const SAMPLES = [
  'diceThrow',
  'cardSlide',
  'cardFan',
  'packOpen',
  'chipLay',
  'chips',
  'coins',
  'flip1',
  'flip2',
  'bookPlace',
  'latch',
  'pot',
  'coinDrop',
  'chain1',
  'chain3',
  'roar',
  'spell',
  'jUp',
  'jUpS',
  'jDown',
  'jDownS',
  'jWin',
  'jHit',
  'jHitS',
  'jStation',
  'jLink',
  'cursor',
  'click',
  'confirm',
  'question',
  'error',
  'fw1',
  'fw2',
  'fw3',
  'boom',
  'cannon',
  'shot',
  'fuse',
  'rock',
  'wood',
  'glass',
  'hammer',
  'thud',
  'metal',
  'whistle',
  'applause',
  'laugh',
  'cackle',
] as const;
export type SampleId = (typeof SAMPLES)[number];

/** 重ねる音 1 つ。vol = 音量、at = 遅れ（秒）、rate = 速さ（高さも変わる）。 */
export type Layer = [id: SampleId, vol?: number, at?: number, rate?: number];

/** 録音で鳴らす場面。synth: true のものは、合成音にも重ねる。 */
export type Recipe = { layers: Layer[]; synth?: boolean };

const r = (synth: boolean, ...layers: Layer[]): Recipe => ({ layers, synth });

/** 効果音の名前 → 重ね方。ここにない効果音は合成音のまま。 */
export const RECIPES = {
  dice: () => r(false, ['diceThrow', 1.5], ['chipLay', 0.7, 0.34, 0.8]),
  tick: () => r(false, ['chipLay', 0.5, 0, 1.1 + Math.random() * 0.5]),
  arrive: () => r(false, ['jStation', 0.7], ['metal', 0.25, 0, 0.7]),
  build: () =>
    r(
      false,
      ['hammer', 0.9],
      ['hammer', 0.9, 0.13, 1.12],
      ['hammer', 1, 0.26, 0.94],
      ['jUpS', 0.85, 0.42],
    ),
  fee: () => r(false, ['coins', 1], ['chips', 0.7, 0.1], ['jDownS', 0.6, 0.18]),
  event: (kind: 'chance' | 'happening' | 'regional') =>
    kind === 'happening'
      ? r(false, ['jHit', 0.85], ['thud', 0.6])
      : r(false, ['flip1', 0.8], ['jUpS', 0.75, 0.12]),
  win: () => r(false, ['jUp', 0.9], ['applause', 1.5, 0.3], ['fw1', 1.1, 0.9]),
  cursor: () => r(false, ['cursor', 0.45]),
  click: () => r(false, ['click', 0.6]),
  plus: () =>
    r(false, ['coinDrop', 1.5], ['coins', 0.9, 0.12], ['jWin', 0.7, 0.05]),
  minus: () => r(false, ['jDown', 0.62], ['bookPlace', 0.5]),
  card: () => r(false, ['cardSlide', 0.9], ['question', 0.5, 0.12]),
  duel: (o: 'hit' | 'guard' | 'mirror') =>
    r(
      false,
      ['cardFan', 0.9],
      ['shot', 1, 0.36, 0.7],
      ...(o === 'hit'
        ? ([
            ['cannon', 0.95, 0.55],
            ['wood', 0.8, 0.6],
          ] as Layer[])
        : ([
            ['pot', 0.75, 0.55, 1.15],
            ['confirm', 0.6, 0.62],
          ] as Layer[])),
      ...(o === 'mirror'
        ? ([
            ['glass', 0.9, 0.72],
            ['cannon', 0.7, 0.95, 1.2],
          ] as Layer[])
        : []),
    ),
  whistle: () => r(false, ['whistle', 0.62]),
  goal: () =>
    r(
      false,
      ['jUp', 0.95],
      ['jWin', 0.7, 1.15],
      ['applause', 1.7, 0.45],
      ['fw2', 1.3, 0.7],
      ['fw1', 1.2, 1.25],
      ['fw3', 0.9, 1.75, 0.9],
      ['fw2', 1.1, 2.3, 1.12],
      ['fw1', 1.1, 2.75, 0.88],
    ),
  cackle: (k = 1) =>
    k < 1.1
      ? r(false, ['laugh', 0.85, 0, 0.78 + (k - 0.62) * 0.8])
      : r(false, ['cackle', 0.85, 0, 1 + (k - 1.1) * 0.8]),
  brew: () =>
    r(true, ['roar', 0.7, 0.1, 0.6], ['roar', 0.6, 0.95, 0.8], ['fuse', 0.5]),
  morph: (lucky: boolean) =>
    lucky
      ? r(true, ['spell', 0.8], ['jUp', 0.8, 0.1])
      : r(true, ['boom', 0.9], ['spell', 0.7, 0.04, 0.8], ['jHit', 0.8, 0.1]),
  slam: () => r(true, ['boom', 0.8, 0, 0.85], ['thud', 0.8], ['rock', 1, 0.12]),
  pop: () => r(true, ['shot', 1.3], ['fw3', 0.7, 0.04, 1.3]),
  rattle: () => r(false, ['chain1', 0.7], ['chain3', 0.8, 0.16]),
  rip: () => r(true, ['packOpen', 1, 0, 1.25]),
  rocket: () => r(true, ['fuse', 1.2, 0, 0.8], ['fw2', 0.8, 0, 0.8]),
  reveal: () => r(true, ['jHitS', 0.8], ['metal', 0.5, 0, 0.6]),
  link: () => r(false, ['latch', 1], ['jLink', 0.65, 0.1]),
  domino: (k: number) =>
    r(true, ['chipLay', 1, 0, 0.9 + Math.min(k, 14) * 0.05]),
  crash: () =>
    r(
      true,
      ['rock', 1.3],
      ['wood', 1, 0.15],
      ['glass', 0.9, 0.4],
      ['rock', 1, 0.55, 0.8],
      ['jDown', 0.45, 0.9],
    ),
  paper: () =>
    r(
      false,
      ['flip2', 1.3],
      ['flip1', 1, 0.2],
      ['flip2', 1.3, 0.45, 1.15],
      ['bookPlace', 1.1, 0.72],
    ),
  alarm: () => r(true, ['error', 0.6], ['error', 0.6, 0.3]),
} satisfies Record<string, (...a: never[]) => Recipe>;

const buffers = new Map<SampleId, AudioBuffer>();
let asked = false;

/** 録音をまとめて読み込む（全部で約 0.4MB）。最初の操作のあとに 1 度だけ。 */
export function loadSamples(c: BaseAudioContext): void {
  if (asked || typeof fetch !== 'function') return;
  asked = true;
  for (const id of SAMPLES)
    void fetch(`/audio/se/${id}.ogg`)
      .then((x) => (x.ok ? x.arrayBuffer() : Promise.reject(x.status)))
      .then((x) => c.decodeAudioData(x))
      .then((b) => buffers.set(id, b))
      .catch(() => {
        // 読み込めないときは、合成音で鳴らす
      });
}

/** 重ねて鳴らす。1 つでも足りない録音があれば、鳴らさずに false。 */
export function playLayers(
  c: BaseAudioContext,
  to: AudioNode,
  layers: Layer[],
  gain: number,
): boolean {
  if (!layers.every(([id]) => buffers.has(id))) return false;
  if (gain <= 0) return true;
  for (const [id, vol = 1, at = 0, rate = 1] of layers) {
    const s = c.createBufferSource();
    s.buffer = buffers.get(id)!;
    s.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = vol * gain * 0.62;
    s.connect(g).connect(to);
    s.start(c.currentTime + at);
  }
  return true;
}
