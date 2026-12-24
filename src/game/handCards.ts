/**
 * 手持ちカード。カードマス（黄）でもらい（売り場では買い）、自分の番の
 * サイコロ前に 1 枚使える。guard のカードは、攻撃されたときに自動で働く。
 * 効果の適用は gameStore.useCard が行う。
 */
export type HandCardId =
  | 'express'
  | 'bullet'
  | 'linear'
  | 'exact'
  | 'charter'
  | 'swap'
  | 'strike'
  | 'slow'
  | 'steal'
  | 'claim'
  | 'cutter'
  | 'rumor'
  | 'takeover'
  | 'invite'
  | 'gather'
  | 'cancel'
  | 'guard'
  | 'mirror'
  | 'insurance'
  | 'talisman'
  | 'booster'
  | 'grant'
  | 'factoring'
  | 'reschedule';

/** カードの使いみち。guard は使わずに持っておくカード。 */
export type CardGroup = 'move' | 'attack' | 'guard' | 'help';

export type HandCard = {
  id: HandCardId;
  name: string;
  icon: string;
  /** カードの帯色。 */
  color: string;
  description: string;
  /** 抽選の重み。 */
  weight: number;
  group: CardGroup;
  /** カード売り場での値段の目安（年が進むと上がる）。 */
  price: number;
};

/** 手札の上限。あふれた分は換金される。 */
export const HAND_MAX = 8;
/** 手札があふれたときの換金額。 */
export const OVERFLOW_CASH = 300_000;

/** 相手の社長を 1 人えらんで使うカード。 */
export const TARGET_CARDS = new Set<HandCardId>([
  'swap',
  'strike',
  'slow',
  'steal',
  'claim',
  'cutter',
  'rumor',
  'takeover',
  'invite',
]);

/**
 * カードの攻防 1 回分。盤面の演出とカットインが使う。
 * mirror のとき、実際に効果を受けたのは from のほう。
 */
export type Duel = {
  /** 何回めの攻防か（同じカードが続いても見分けられるように）。 */
  id: number;
  card: HandCardId;
  from: string;
  to: string[];
  outcome: 'hit' | 'guard' | 'mirror';
  /** 結果の説明。 */
  text: string;
};

const DEFS: HandCard[] = [
  {
    id: 'express',
    name: '特急券',
    icon: '🚃',
    color: '#2f8fe0',
    description: 'サイコロを2個ふれる',
    weight: 10,
    group: 'move',
    price: 300_000,
  },
  {
    id: 'bullet',
    name: '新幹線券',
    icon: '🚄',
    color: '#1b6fd0',
    description: 'サイコロを3個ふれる',
    weight: 6,
    group: 'move',
    price: 600_000,
  },
  {
    id: 'linear',
    name: 'リニア券',
    icon: '🚅',
    color: '#6b4fd8',
    description: 'サイコロを4個ふれる',
    weight: 3,
    group: 'move',
    price: 1000_000,
  },
  {
    id: 'exact',
    name: '好きな目カード',
    icon: '🎯',
    color: '#e2571f',
    description: '1〜6の好きな目を出せる',
    weight: 7,
    group: 'move',
    price: 500_000,
  },
  {
    id: 'charter',
    name: 'チャーター便券',
    icon: '✈️',
    color: '#0f9f8f',
    description: '目的地の近く（4〜8マス）へ飛んでからサイコロ',
    weight: 3,
    group: 'move',
    price: 1000_000,
  },
  {
    id: 'swap',
    name: '入れかえ切符',
    icon: '🔀',
    color: '#0f8fa8',
    description: 'えらんだ社長と、列車の場所を入れかえる',
    weight: 4,
    group: 'move',
    price: 700_000,
  },
  {
    id: 'strike',
    name: '運休カード',
    icon: '🚧',
    color: '#c98a00',
    description: 'えらんだ社長を1回休みにする',
    weight: 6,
    group: 'attack',
    price: 800_000,
  },
  {
    id: 'slow',
    name: '徐行カード',
    icon: '🐢',
    color: '#a07a20',
    description: 'えらんだ社長の次のサイコロが、1〜3しか出なくなる',
    weight: 8,
    group: 'attack',
    price: 300_000,
  },
  {
    id: 'steal',
    name: '引き抜きカード',
    icon: '🫳',
    color: '#8a4fc8',
    description: 'えらんだ社長のカードを1枚うばう',
    weight: 9,
    group: 'attack',
    price: 500_000,
  },
  {
    id: 'claim',
    name: '請求書カード',
    icon: '🧾',
    color: '#c23a3a',
    description: 'えらんだ社長に、次の集金日に大金を払わせる',
    weight: 9,
    group: 'attack',
    price: 800_000,
  },
  {
    id: 'cutter',
    name: '線切りカード',
    icon: '✂️',
    color: '#d04a7a',
    description: 'えらんだ社長の、いちばん太い線を切る',
    weight: 8,
    group: 'attack',
    price: 500_000,
  },
  {
    id: 'rumor',
    name: 'うわさカード',
    icon: '📣',
    color: '#b0552a',
    description: 'えらんだ社長の、いちばん大きな店を1段小さくする',
    weight: 6,
    group: 'attack',
    price: 900_000,
  },
  {
    id: 'takeover',
    name: '買い取りカード',
    icon: '🏴',
    color: '#303a5c',
    description: 'えらんだ社長の店をひとつ、自分のものに買い取る',
    weight: 6,
    group: 'attack',
    price: 1000_000,
  },
  {
    id: 'invite',
    name: '赤字の招待状',
    icon: '💌',
    color: '#b8283c',
    description: 'えらんだ社長にアカジンを送りつける',
    weight: 6,
    group: 'attack',
    price: 700_000,
  },
  {
    id: 'gather',
    name: '全員集合カード',
    icon: '📯',
    color: '#2a7fb8',
    description: 'ライバル全員を、自分のいるマスに呼びよせる',
    weight: 3,
    group: 'attack',
    price: 900_000,
  },
  {
    id: 'cancel',
    name: '帳消しカード',
    icon: '🌀',
    color: '#4a6a9a',
    description: '全員の「あとで払うお金」を、ぜんぶ0円にする',
    weight: 2,
    group: 'attack',
    price: 800_000,
  },
  {
    id: 'guard',
    name: '警備員カード',
    icon: '👮',
    color: '#2f6f5f',
    description: '持っているだけで、攻撃カードを1回ふせぐ',
    weight: 7,
    group: 'guard',
    price: 500_000,
  },
  {
    id: 'mirror',
    name: 'はね返しカード',
    icon: '🪞',
    color: '#5a8fd0',
    description: '持っているだけで、攻撃カードを1回そのまま返す',
    weight: 4,
    group: 'guard',
    price: 900_000,
  },
  {
    id: 'insurance',
    name: '保険カード',
    icon: '🛡️',
    color: '#3f7f9f',
    description: '次の集金日、つながった会社が倒産しても損をしない',
    weight: 6,
    group: 'help',
    price: 400_000,
  },
  {
    id: 'talisman',
    name: '黒字おふだ',
    icon: '🧧',
    color: '#d0312d',
    description: 'ついているアカジンを一番近いライバルへ追いはらう',
    weight: 5,
    group: 'help',
    price: 500_000,
  },
  {
    id: 'booster',
    name: '2倍カード',
    icon: '✨',
    color: '#d99a12',
    description: '次の集金日、線から入るお金が2倍になる',
    weight: 5,
    group: 'help',
    price: 700_000,
  },
  {
    id: 'grant',
    name: '補助金カード',
    icon: '🏛️',
    color: '#b8478f',
    description: '補助金がもらえる（年が進むほど高額）',
    weight: 6,
    group: 'help',
    price: 600_000,
  },
  {
    id: 'factoring',
    name: 'すぐもらうカード',
    icon: '💴',
    color: '#2e9e4f',
    description: '「あとでもらうお金」を、いますぐ全部もらう',
    weight: 3,
    group: 'help',
    price: 300_000,
  },
  {
    id: 'reschedule',
    name: '値切りカード',
    icon: '🤝',
    color: '#5a8f29',
    description: '自分の「あとで払うお金」を3割へらす',
    weight: 3,
    group: 'help',
    price: 300_000,
  },
];

export const HAND_CARDS = Object.fromEntries(
  DEFS.map((d) => [d.id, d]),
) as Record<HandCardId, HandCard>;

const TOTAL = DEFS.reduce((s, d) => s + d.weight, 0);

/** 重み付きで 1 枚引く。 */
export function drawHandCard(rand: number): HandCardId {
  let r = rand * TOTAL;
  for (const d of DEFS) {
    r -= d.weight;
    if (r < 0) return d.id;
  }
  return DEFS[0].id;
}

/** ちがうカードを n 枚引く。rand(i) は i 回目の乱数。 */
export function drawHandCards(
  n: number,
  rand: (i: number) => number,
): HandCardId[] {
  const out: HandCardId[] = [];
  for (let i = 0; out.length < n && i < 40; i++) {
    const id = drawHandCard(rand(i));
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** サイコロの個数を増やすカード。 */
export const DICE_CARDS: Partial<Record<HandCardId, number>> = {
  express: 2,
  bullet: 3,
  linear: 4,
};
