import { formatMan } from './format';

/**
 * お邪魔キャラ「アカジン」— 赤字の帳簿から生まれた精。
 *
 * 誰かが目的地に着くと、目的地から一番遠い社長にとりつく。とりつかれた
 * 社長は手番の終わりごとに悪さをされる。ほかの社長とすれ違うとなすりつけ
 * られ、長くとりつかれると「大アカジン」になって悪さが大きくなる。
 */
export type Akajin = {
  holderId: string;
  /** とりついてから悪さをした回数。 */
  months: number;
};

/** 大アカジンになるまでの悪さの回数。 */
export const BIG_AFTER = 5;

export const isBig = (a: Akajin): boolean => a.months >= BIG_AFTER;
export const akajinName = (a: Akajin): string =>
  isBig(a) ? '大アカジン' : 'アカジン';

export type Mischief = {
  playerId: string;
  big: boolean;
  /** 今回で大アカジンに化けたか。 */
  grew: boolean;
  text: string;
  /** 現金の増減（0 = なし）。 */
  cash: number;
  /** 捨てられた手札の位置（なければ null）。 */
  dropCard: number | null;
  /** 勝手に売られた拠点（なければ null）。 */
  soldCity: string | null;
};

const WASTES = [
  '「ねえねえ社長、これ買っといたよ〜」と高級な応接セットを注文した',
  '「在庫は多いほどえらいんでしょ？」と倉庫いっぱい仕入れた',
  '「経費で落ちる落ちる〜」と豪華な社員旅行を予約した',
  '「請求書？ 2回払っといたよ！」と二重払いした',
];

const MIN_LOSS = 200_000;
const UNIT = 100_000;

/**
 * 今月の悪さを決める純粋関数。現金は手持ちの範囲でしか減らさない
 * （アカジンだけで即倒産はしない。決算が苦しくなるのが怖さの中身）。
 */
export function rollMischief(
  a: Akajin,
  ctx: {
    cash: number;
    netWorth: number;
    handSize: number;
    /** 売られうる拠点（安い順）と、その叩き売り価格。 */
    cheapest: { cityId: string; name: string; price: number } | null;
  },
  rand: () => number,
): Mischief {
  const big = isBig(a);
  const base: Mischief = {
    playerId: a.holderId,
    big,
    grew: a.months + 1 === BIG_AFTER,
    text: '',
    cash: 0,
    dropCard: null,
    soldCity: null,
  };
  const r = rand();
  if (big && r < 0.3 && ctx.cheapest) {
    return {
      ...base,
      cash: ctx.cheapest.price,
      soldCity: ctx.cheapest.cityId,
      text: `「${ctx.cheapest.name}の店、${formatMan(ctx.cheapest.price)}で売っちゃった！」と拠点を叩き売りした`,
    };
  }
  if (r < 0.45 && ctx.handSize > 0) {
    return {
      ...base,
      dropCard: Math.floor(rand() * ctx.handSize),
      text: '「このカード、もう使わないよね？」と手持ちカードを1枚すてた',
    };
  }
  if (!big && r > 0.82) {
    return { ...base, text: '帳簿をまくらにして、ぐうぐう寝ている…' };
  }
  const want =
    Math.max(MIN_LOSS, ctx.netWorth * (big ? 0.12 : 0.045)) *
    (0.7 + rand() * 0.6);
  const loss = Math.min(Math.max(0, ctx.cash), Math.round(want / UNIT) * UNIT);
  if (loss <= 0) {
    return { ...base, text: '「ちぇっ、財布がからっぽだ〜」とふてくされた' };
  }
  return {
    ...base,
    cash: -loss,
    text: `${WASTES[Math.floor(rand() * WASTES.length)]}（−${formatMan(loss)}）`,
  };
}
