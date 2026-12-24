import { create } from 'zustand';
import type { GameStore } from './gameStore';

/**
 * ライバルの番の実況。大事なことだけを 1 行ずつ、読み終わるまで出す。
 * 出す長さと「次へ」の扱いは hooks/useCpuController.ts が決める。
 */
export type NarrationLine = {
  id: number;
  playerId: string;
  text: string;
  /** 自分に関わる出来事か。自分のお金が動いたときは、その額も。 */
  mine: boolean;
  cash: number;
};

/** ライバルの番を一気に飛ばしている最中か。その間の演出は、重なるだけなので出さない。 */
export const skipping = { on: false };

type Narrator = {
  line: NarrationLine | null;
  queue: NarrationLine[];
  /** 「自分の番へ」で飛ばした間の、自分に関わる出来事。 */
  digest: { lines: NarrationLine[]; cash: number } | null;
  say: (lines: NarrationLine[]) => void;
  next: () => void;
  clear: () => void;
  setDigest: (d: Narrator['digest']) => void;
};

export const useNarrator = create<Narrator>((set, get) => ({
  line: null,
  queue: [],
  digest: null,
  say: (lines) => {
    if (lines.length === 0) return;
    const [first, ...rest] = [...get().queue, ...lines];
    if (get().line) set({ queue: [first, ...rest] });
    else set({ line: first, queue: rest });
  },
  next: () => {
    const [first = null, ...rest] = get().queue;
    set({ line: first, queue: rest });
  },
  clear: () => {
    if (get().line || get().queue.length > 0) set({ line: null, queue: [] });
  },
  setDigest: (digest) => set({ digest }),
}));

/** 絵文字と、ライバルどうしの細かい数字（かっこ書き）を省く（純粋関数）。 */
export function shorten(text: string, keepDetail = false): string {
  const t = text.replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '');
  return keepDetail ? t : t.replace(/（[^（）]*）/g, '');
}

/** 自分に関わらないなら、知らせない出来事。会社情報を見れば分かるもの。 */
const MINOR =
  /全店パワーアップ|商売クラブ|借金|あとで払うお金|街を育てた|線を切った|カード売り場|見送った|で売った|で買った/;

/** 状態の変化から、実況する行を選ぶ。self = おまかせ中の自分のことも話す（純粋関数）。 */
export function linesFrom(
  s: GameStore,
  p: GameStore,
  self = false,
): NarrationLine[] {
  if (s.log === p.log || !s.started) return [];
  const last = p.log[p.log.length - 1]?.id ?? 0;
  const human = s.players.find((q) => !q.isCpu);
  const was = p.players.find((q) => q.id === human?.id);
  const cash = human && was ? human.cash - was.cash : 0;
  return s.log
    .filter((e) => e.id > last)
    .flatMap((e) => {
      const who = s.players.find((q) => q.id === e.playerId);
      if (
        !who ||
        (!who.isCpu && !self) ||
        e.category === 'economy' ||
        e.category === 'move'
      )
        return [];
      // 攻防は、カットインが同じことを伝える
      if (s.duel !== p.duel) return [];
      const mine = cash !== 0 || (!!human && e.text.includes(human.name));
      if (!mine && MINOR.test(e.text)) return [];
      return [
        {
          id: e.id,
          playerId: who.id,
          text: shorten(e.text, mine),
          mine,
          cash,
        },
      ];
    });
}

/** 続けて打った手から、伝える 2 行を選ぶ。自分に関わるものを先に残す（純粋関数）。 */
export function digestOf(lines: NarrationLine[]): NarrationLine[] {
  // 同じ店の出店・拡大は、最後の 1 つで分かる
  const place = (l: NarrationLine) =>
    /は(.+?)(?:に「|を「).*(?:出した|拡大)/.exec(l.text)?.[1];
  const last = lines.filter(
    (l, i) =>
      l.mine ||
      !place(l) ||
      !lines.slice(i + 1).some((m) => place(m) === place(l)),
  );
  const keep = new Set([...last].sort((a, b) => +b.mine - +a.mine).slice(0, 2));
  return last.filter((l) => keep.has(l));
}

/** 1 行を読む時間（ミリ秒・等速）。長い文ほど長く、上限あり（純粋関数）。 */
export function readTime(text: string): number {
  return Math.min(4800, Math.max(1800, 900 + [...text].length * 95));
}
