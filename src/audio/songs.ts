/**
 * 曲のデータ。すべてこのゲームのために書いたオリジナル。
 *
 * 旋律は 8 分音符 1 つを 1 語で書く（1 段 = 4 小節 = 32 語）。
 *   1〜7 … 長音階の音   ' … 1 オクターブ上   , … 1 オクターブ下
 *   # … 半音上げ   b … 半音下げ   - … のばす   . … 休み
 * 1 曲は A → A' → B → A の 16 小節。
 */
export type Lead = 'flute' | 'brass' | 'koto' | 'bell' | 'reed';
export type Beat = 'pop' | 'bossa' | 'march' | 'soft' | 'creep';
export type SongId =
  | 'title'
  | 'spring'
  | 'summer'
  | 'autumn'
  | 'winter'
  | 'akajin'
  | 'settle'
  | 'result';

export type Song = {
  bpm: number;
  /** 主音（C を 0 とした半音）。 */
  key: number;
  /** はね具合。0 = 均等、0.33 = 三連。 */
  swing: number;
  lead: Lead;
  second: Lead;
  beat: Beat;
  /** 各段 4 小節のコード（度数。小文字は短調）。 */
  chords: [string, string, string, string];
  melody: [string, string, string, string];
};

export const SONGS: Record<SongId, Song> = {
  // 出発前の高揚感。ブラスの主題
  title: {
    bpm: 126,
    key: 0,
    swing: 0,
    lead: 'brass',
    second: 'bell',
    beat: 'march',
    chords: ['I V vi IV', 'I V IV V', 'IV V iii vi', 'IV V I I'],
    melody: [
      "5 . 5 5 1' - - 7  6 - 5 - 2 - 5 -  6 . 6 6 1' - 7 6  5 - 4 3 4 - - .",
      "5 . 5 5 1' - - 2'  3' - 2' - 7 - 5 -  6 - 1' - 2' - 1' 6  7 - - - 5 - - .",
      "1' - - 6 4 - 6 -  2' - - 7 5 - 7 -  3' - 2' 1' 7 - 5 -  6 - 7 - 1' - - .",
      "1' - 6 - 2' - 1' 6  7 - 1' - 2' - 5' -  3' - - 1' 5 - 1' -  1' - . 5 1' - - .",
    ],
  },
  // 桜の中を走る、軽やかな笛
  spring: {
    bpm: 118,
    key: 5,
    swing: 0.12,
    lead: 'flute',
    second: 'koto',
    beat: 'pop',
    chords: ['I vi IV V', 'I vi ii V', 'IV I ii V', 'I vi IV I'],
    melody: [
      "3 5 - 6 5 - 3 -  1 3 - 5 6 - - .  6 1' - 6 5 - 3 -  2 3 5 3 2 - - .",
      "3 5 - 6 5 - 1' -  6 - 5 3 5 - - .  2 3 - 5 6 - 5 -  7 - 6 5 2' - - .",
      "1' - 6 4 6 - 1' -  5 - 3 1 3 - 5 -  4 - 6 - 1' - 6 -  5 - 2' - 7 - - .",
      "3 5 - 6 5 - 3 -  1' - 6 5 6 - - .  6 1' - 2' 1' - 6 -  5 - 3 2 1 - - .",
    ],
  },
  // 海沿いの夏。ボサノバ風
  summer: {
    bpm: 132,
    key: 7,
    swing: 0,
    lead: 'reed',
    second: 'bell',
    beat: 'bossa',
    chords: ['I I ii V', 'iii vi ii V', 'IV iv iii vi', 'ii V I I'],
    melody: [
      ". 5 . 3 5 - 6 5  - . 3 - 5 - - .  . 6 . 4 6 - 1' 7  - . 6 - 5 - - .",
      ". 7 . 5 7 - 2' 1'  - . 7 - 6 - - .  . 6 . 4 1' - 6 5  - 4 - 2 5 - - .",
      "1' - - 6 - - 4 6  1' - - 6b - - 4 -  7 - - 5 - 3 5 -  6 - - - 1' - - .",
      ". 4 . 6 1' - 2' 1'  - . 7 - 2' - 7 -  1' - - 5 - 3 - 5  1' - - - . . . .",
    ],
  },
  // 紅葉の山あい。琴のヨナ抜き
  autumn: {
    bpm: 108,
    key: 2,
    swing: 0.2,
    lead: 'koto',
    second: 'flute',
    beat: 'soft',
    chords: ['vi IV I V', 'vi IV V I', 'IV V vi vi', 'ii V I vi'],
    melody: [
      "6 - 1' 2' 3' - 2' 1'  6 - 5 - 6 - - .  5 - 6 1' 5 - 3 -  2 - 3 5 2 - - .",
      "6 - 1' 2' 3' - 5' 3'  2' - 1' 6 1' - - .  2' - 3' 2' 1' - 6 -  5 - 6 - 1' - - .",
      "1' - - 6 1' 2' - .  2' - - 5 2' 3' - .  3' 5' - 3' 2' 1' 6 -  1' - 6 5 6 - - .",
      "6 1' - 6 5 - 3 -  2 3 - 5 2 - - .  3 - 5 6 1' - 6 5  6 - - - . . . .",
    ],
  },
  // 雪の夜道。ベルとゆったりした和音
  winter: {
    bpm: 100,
    key: 3,
    swing: 0.15,
    lead: 'bell',
    second: 'flute',
    beat: 'soft',
    chords: ['I V vi iii', 'IV I ii V', 'vi iii IV I', 'IV V I I'],
    melody: [
      "5 - 1' - 3' - 2' 1'  2' - 7 - 5 - - .  1' - 6 - 3 - 6 -  7 - 5 - 3 - - .",
      "4 - 6 - 1' - 6 4  5 - 3 - 1' - - .  6 - 5 4 6 - 1' -  2' - - - 7 - - .",
      "3' - 2' 1' 6 - 1' -  7 - 5 - 3 - 5 -  6 - 1' - 4' - 3' 1'  3' - 2' - 1' - - .",
      "1' - 6 - 4 - 6 -  7 - 2' - 5' - 4' 2'  3' - - 2' 1' - - -  1' - - - . . . .",
    ],
  },
  // 大アカジンがいる間。半音でうごめく
  akajin: {
    bpm: 112,
    key: 9,
    swing: 0.28,
    lead: 'reed',
    second: 'brass',
    beat: 'creep',
    chords: ['i i bII i', 'i iv bII V', 'iv i bVI V', 'i bII V i'],
    melody: [
      '1 . 1# . 1 . 5, .  1 . 1# 3b - . . .  4 . 3b . 2b . 3b .  1 - - . 5, . . .',
      '1 . 1# . 1 . 5, .  4 . 5b 4 - . . .  6b . 5 . 4 . 2b .  2 - 7, - 5, . . .',
      "4 . 5 . 6b - 5 4  3b . 1 . 5, - - .  6b . 6b 5 6b - 1' -  7 - 5 - 2 - - .",
      '1 . 1# . 1 . 5, .  2b . 4 . 6b - - .  5 . 4# . 4 . 2 .  1 - . . 1 . . .',
    ],
  },
  // 決算発表。きりっとした行進曲
  settle: {
    bpm: 116,
    key: 10,
    swing: 0,
    lead: 'brass',
    second: 'flute',
    beat: 'march',
    chords: ['I IV V I', 'I IV ii V', 'vi iii IV V', 'I IV V I'],
    melody: [
      "1 . 1 3 5 - 3 -  6 - 5 4 6 - - .  5 . 5 7 2' - 7 -  1' - 7 6 5 - - .",
      "1 . 1 3 5 - 1' -  2' - 1' 6 4 - - .  6 . 6 4 6 - 1' -  7 - 6 - 5 - - .",
      "1' - 7 6 3 - 6 -  5 - 7 - 3' - 2' -  1' - 6 - 4 - 1' -  2' - 1' - 7 - - .",
      "1 . 1 3 5 - 1' -  1' - 6 4 6 - 1' -  7 . 7 5 2' - 7 -  1' - - - 1' . . .",
    ],
  },
  // 最終結果。祝典
  result: {
    bpm: 134,
    key: 0,
    swing: 0,
    lead: 'brass',
    second: 'bell',
    beat: 'pop',
    chords: ['I iii IV V', 'vi iii IV V', 'IV V iii vi', 'ii V I I'],
    melody: [
      "1' . 1' 1' 1' - 2' -  3' - 2' 7 5 - - .  6 . 6 6 1' - 6 -  2' - 1' - 7 - - .",
      "3' . 3' 3' 3' - 2' 1'  7 - 5 - 7 - - .  1' . 1' 6 4 - 6 -  5 - 7 - 2' - - .",
      "6 - 1' - 4' - 3' 1'  2' - 5' - 2' - 7 -  3' - 2' - 7 - 5 -  1' - 6 - 3' - - .",
      "4' - 3' - 2' - 1' -  7 - 2' - 5' - 4' 2'  3' . 3' 2' 1' - 5 -  1' - - - 1' . . .",
    ],
  },
};

const DEG = [0, 2, 4, 5, 7, 9, 11];

export type Note = { step: number; len: number; semi: number };

/** 1 段ぶんの旋律を、開始位置・長さ・半音に直す（純粋関数）。 */
export function parseMelody(text: string): Note[] {
  const out: Note[] = [];
  text
    .trim()
    .split(/\s+/)
    .forEach((w, step) => {
      if (w === '-') {
        const last = out[out.length - 1];
        if (last) last.len++;
        return;
      }
      if (w === '.') return;
      let semi = DEG[Number(w[0]) - 1];
      for (const c of w.slice(1))
        semi += { "'": 12, ',': -12, '#': 1, b: -1 }[c] ?? 0;
      out.push({ step, len: 1, semi });
    });
  return out;
}

const ROMAN: Record<string, number> = {
  I: 0,
  II: 2,
  III: 4,
  IV: 5,
  V: 7,
  VI: 9,
  VII: 11,
};

/** コード名（I, vi, bII …）を根音と構成音に直す（純粋関数）。 */
export function parseChord(name: string): { root: number; notes: number[] } {
  const flat = name.startsWith('b');
  const n = flat ? name.slice(1) : name;
  const minor = n === n.toLowerCase();
  const root = ROMAN[n.toUpperCase()] - (flat ? 1 : 0);
  return { root, notes: [root, root + (minor ? 3 : 4), root + 7] };
}
