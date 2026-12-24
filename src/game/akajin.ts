import { formatMan } from './format';

/**
 * お邪魔キャラ「アカジン」— 赤字の帳簿から生まれた精。
 *
 * 誰かが目的地に着くと、目的地から一番遠い社長にとりつく。とりつかれた
 * 社長は手番の終わりごとに悪さをされ、ほかの社長とすれ違うとなすりつけられる。
 *
 * とりついている月が長いほど変身しやすく、いつ・何に化けるかは分からない。
 * 化けた姿ごとに悪さがちがい、しばらくすると元のアカジンに戻る。
 */
export type AkajinForm =
  | 'normal'
  | 'big'
  | 'revo'
  | 'chain'
  | 'bubble'
  | 'tobashi'
  | 'black';
/** 変身した姿。 */
export type Morph = Exclude<AkajinForm, 'normal'>;

export type Akajin = {
  holderId: string;
  /** この姿になってから悪さをした回数。 */
  months: number;
  /** 変身した姿。なければふつうのアカジン。 */
  form?: Morph;
};

export const FORMS: Record<
  AkajinForm,
  {
    name: string;
    /** 名乗りの肩書き。 */
    title: string;
    /** 何をされるか（1 行）。 */
    hint: string;
    color: string;
    /** 化けやすさ。 */
    weight: number;
    /** 元に戻るまでに悪さをする回数。 */
    stay: number;
  }
> = {
  normal: {
    name: 'アカジン',
    title: '赤字の精',
    hint: 'ムダづかいをしたり、カードをすてたりする',
    color: '#e8402f',
    weight: 0,
    stay: Infinity,
  },
  big: {
    name: '大アカジン',
    title: '赤字の王',
    hint: '大きなムダづかいをして、店まで叩き売る',
    color: '#a3122f',
    weight: 22,
    stay: 3,
  },
  revo: {
    name: 'リボジン',
    title: '雪だるま式の悪魔',
    hint: '借金を、月ごとに大きくころがしていく',
    color: '#7a3fc4',
    weight: 20,
    stay: 4,
  },
  chain: {
    name: 'レンサジン',
    title: '道づれの鎖',
    hint: '線を伝って、相手の会社からもお金をうばう',
    color: '#2b8f9c',
    weight: 18,
    stay: 3,
  },
  bubble: {
    name: 'バブルジン',
    title: '夢みる泡',
    hint: '大もうけさせてくれる。ただし、いつかはじける',
    color: '#ff6fae',
    weight: 16,
    stay: 4,
  },
  tobashi: {
    name: 'トバシジン',
    title: '夜逃げの達人',
    hint: '列車ごと、遠くの駅へ飛ばしてしまう',
    color: '#ff8a1e',
    weight: 14,
    stay: 2,
  },
  black: {
    name: 'クロジン',
    title: '黒字の福の神',
    hint: '毎月お金をくれる。すれちがった社長にうばわれる',
    color: '#e0a100',
    weight: 10,
    stay: 3,
  },
};

const MORPHS = (Object.keys(FORMS) as AkajinForm[]).filter(
  (f): f is Morph => f !== 'normal',
);

export const formOf = (a: Akajin): AkajinForm => a.form ?? 'normal';
export const akajinName = (a: Akajin): string => FORMS[formOf(a)].name;
/** ついていてほしい、福の姿か。 */
export const isLucky = (a: Akajin): boolean => a.form === 'black';
/** ただならぬ姿に化けているか（曲が変わる）。 */
export const isScary = (a: Akajin): boolean => !!a.form && !isLucky(a);

/** ほかの社長へ移る。ふつうの姿なら、とりついた月は数え直し。 */
export const moveAkajin = (a: Akajin, holderId: string): Akajin => ({
  ...a,
  holderId,
  months: a.form ? a.months : 0,
});
/** おふだ・温泉・目的地到着で追いはらう。福の姿は消え、ふつうの姿で現れる。 */
export const sendAkajin = (a: Akajin | null, holderId: string): Akajin =>
  a && !isLucky(a) ? moveAkajin(a, holderId) : { holderId, months: 0 };

/** 何をしたか。盤面の演出はこれで決まる。 */
export type MischiefAct =
  | 'morph' // 変身した
  | 'waste' // ムダづかい
  | 'drop' // カードをすてた
  | 'sell' // 店を叩き売った
  | 'sleep' // 寝ていた
  | 'poor' // うばうお金がなかった
  | 'debt' // 借金をころがした
  | 'chain' // 線を伝って道づれ
  | 'boom' // バブルでもうけた
  | 'burst' // バブルがはじけた
  | 'fly' // 遠くへ飛ばした
  | 'gift'; // お金をくれた

export type Mischief = {
  playerId: string;
  act: MischiefAct;
  /** 悪さをした姿（変身のときは、化けたあとの姿）。 */
  form: AkajinForm;
  /** これで元の姿に戻るか。 */
  ends: boolean;
  text: string;
  /** 現金の増減（0 = なし）。 */
  cash: number;
  /** 増えた借金。 */
  debt: number;
  /** 捨てられた手札の位置（なければ null）。 */
  dropCard: number | null;
  /** 勝手に売られた店（なければ null）。 */
  soldCity: string | null;
  /** 道づれになった会社と、うばわれた額（正の値）。 */
  hits: { id: string; amount: number }[];
  /** 飛ばされた先の駅（なければ null）。 */
  to: string | null;
};

const WASTES = [
  '「ねえねえ社長、これ買っといたよ〜」と高級な応接セットを注文した',
  '「在庫は多いほどえらいんでしょ？」と倉庫いっぱい仕入れた',
  '「経費で落ちる落ちる〜」と豪華な社員旅行を予約した',
  '「請求書？ 2回払っといたよ！」と二重払いした',
  '「社長の銅像、建てといたよ！」と駅前に金ピカの像を注文した',
  '「タクシーで日本一周してきた！」と領収書の山を出した',
];
const BIG_WASTES = [
  '「社長室にプールがほしい！」と本社を勝手に大改装した',
  '「ロケット、買っちゃった！」とんでもない請求書がとどいた',
  '「全国で大宴会じゃ〜！」と会社の金庫を空にしにかかった',
];

const MIN_LOSS = 200_000;
const UNIT = 100_000;
const units = (v: number): number => Math.round(v / UNIT) * UNIT;

/** 変身のしやすさ（とりついて悪さをした回数ごと）。 */
const MORPH_CHANCE = [0.3, 0.6, 0.85, 1];

export type MischiefContext = {
  cash: number;
  netWorth: number;
  handSize: number;
  /** あといくら借りられるか。 */
  borrowRoom: number;
  /** 売られうる店（安い順）と、その叩き売り価格。 */
  cheapest: { cityId: string; name: string; price: number } | null;
  /** 線で直接つながっている、ほかの会社。 */
  partners: { id: string; name: string; cash: number }[];
  /** 飛ばされうる、遠くの駅。 */
  far: { id: string; name: string }[];
};

/** 何に化けるか。いまの状況で悪さができない姿は選ばない。 */
function pickMorph(ctx: MischiefContext, r: number): Morph {
  const list = MORPHS.filter(
    (f) =>
      (f !== 'chain' || ctx.partners.length > 0) &&
      (f !== 'revo' || ctx.borrowRoom >= MIN_LOSS * 5),
  );
  let left = r * list.reduce((n, f) => n + FORMS[f].weight, 0);
  return list.find((f) => (left -= FORMS[f].weight) < 0) ?? 'big';
}

/**
 * 今月の悪さを決める純粋関数。現金は手持ちの範囲でしか減らさず、借金も
 * 借りられる範囲でしか増やさない（アカジンだけで即倒産はしない。
 * 集金日や決算が苦しくなるのが怖さの中身）。
 */
export function rollMischief(
  a: Akajin,
  ctx: MischiefContext,
  rand: () => number,
): Mischief {
  const form = formOf(a);
  const base: Mischief = {
    playerId: a.holderId,
    act: 'waste',
    form,
    ends: a.months + 1 >= FORMS[form].stay,
    text: '',
    cash: 0,
    debt: 0,
    dropCard: null,
    soldCity: null,
    hits: [],
    to: null,
  };
  const worth = Math.max(0, ctx.netWorth);
  /** 総資産に対する割合で、ばらつきのある額。 */
  const share = (rate: number) =>
    units(Math.max(MIN_LOSS, worth * rate) * (0.7 + rand() * 0.6));
  const lose = (want: number) => Math.min(Math.max(0, ctx.cash), want);
  const poor: Mischief = {
    ...base,
    act: 'poor',
    text: '「ちぇっ、財布がからっぽだ〜」とふてくされた',
  };

  switch (form) {
    case 'normal': {
      const chance = MORPH_CHANCE[Math.min(a.months, MORPH_CHANCE.length - 1)];
      if (rand() < chance) {
        const to = pickMorph(ctx, rand());
        return {
          ...base,
          act: 'morph',
          form: to,
          text: `アカジンが「${FORMS[to].name}」に変身した！`,
        };
      }
      break;
    }
    case 'revo': {
      const want = share(0.02 * 1.7 ** a.months);
      const debt = Math.min(units(want), ctx.borrowRoom);
      if (debt <= 0)
        return { ...poor, text: '「もう貸してくれる銀行がない…」としょげた' };
      return {
        ...base,
        act: 'debt',
        debt,
        text: `「リボなら毎月ラクラク〜」借金の玉をころがした（借金 +${formatMan(debt)}）`,
      };
    }
    case 'chain': {
      const mine = lose(share(0.035));
      const hits = ctx.partners
        .map((p) => ({ id: p.id, amount: Math.min(Math.max(0, p.cash), mine) }))
        .filter((h) => h.amount > 0);
      if (mine <= 0) return poor;
      return {
        ...base,
        act: 'chain',
        cash: -mine,
        hits,
        text: hits.length
          ? `「みんなで落ちればこわくない！」線でつながった会社も道づれに（それぞれ −${formatMan(mine)}まで）`
          : `「ひとりはさみしいよ〜」と鎖をふりまわした（−${formatMan(mine)}）`,
      };
    }
    case 'bubble': {
      if (rand() < 0.22 + a.months * 0.2) {
        const loss = lose(share(0.16));
        return {
          ...base,
          act: 'burst',
          ends: true,
          cash: -loss,
          text: `パァン！ バブルがはじけた！（${loss > 0 ? '−' : ''}${formatMan(loss)}）`,
        };
      }
      const gain = share(0.06 * 1.35 ** a.months);
      return {
        ...base,
        act: 'boom',
        cash: gain,
        text: `「上がる上がる〜！」株がふくらんだ（+${formatMan(gain)}）`,
      };
    }
    case 'tobashi': {
      const to = ctx.far[Math.floor(rand() * ctx.far.length)];
      if (!to) break;
      return {
        ...base,
        act: 'fly',
        to: to.id,
        text: `「ヤバい帳簿は、飛ばしちゃえ〜！」列車が${to.name}まで飛んだ`,
      };
    }
    case 'black': {
      const gain = share(0.05);
      return {
        ...base,
        act: 'gift',
        cash: gain,
        text: `「ムダを見なおしておいたよ」と、うかせたお金をくれた（+${formatMan(gain)}）`,
      };
    }
  }

  const big = form === 'big';
  const r = rand();
  if (big && r < 0.4 && ctx.cheapest) {
    return {
      ...base,
      act: 'sell',
      cash: ctx.cheapest.price,
      soldCity: ctx.cheapest.cityId,
      text: `「${ctx.cheapest.name}の店、${formatMan(ctx.cheapest.price)}で売っちゃった！」と店を叩き売りした`,
    };
  }
  if (!big && r < 0.4 && ctx.handSize > 0) {
    return {
      ...base,
      act: 'drop',
      dropCard: Math.floor(rand() * ctx.handSize),
      text: '「このカード、もう使わないよね？」とカードを1枚すてた',
    };
  }
  if (!big && r > 0.86) {
    return { ...base, act: 'sleep', text: '帳簿をまくらに、ぐうぐう寝ている…' };
  }
  const loss = lose(share(big ? 0.12 : 0.045));
  if (loss <= 0) return poor;
  const lines = big ? BIG_WASTES : WASTES;
  return {
    ...base,
    cash: -loss,
    text: `${lines[Math.floor(rand() * lines.length)]}（−${formatMan(loss)}）`,
  };
}

/** 悪さのあとのアカジン。変身したか、元に戻ったか。 */
export function afterMischief(a: Akajin, m: Mischief): Akajin {
  if (m.act === 'morph')
    return { holderId: a.holderId, months: 0, form: m.form as Morph };
  if (m.ends) return { holderId: a.holderId, months: 0 };
  return { ...a, months: a.months + 1 };
}
