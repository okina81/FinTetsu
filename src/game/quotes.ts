import type { GameStore } from '@/store/gameStore';
import { isLucky } from './akajin';

/** 出来事の種類ごとの、社長 4 人のひとこと（席順）。 */
const LINES = {
  build: [
    ['ここに店を出すぞ！', 'いい場所を見つけた！'],
    ['イケイケで出店だ！', '早い者勝ちだぜ！'],
    ['堅実に一軒ずつ、じゃ', 'ここは手堅いのう'],
    ['計算どおりの立地ね', '黒字の見込み、十分よ'],
  ],
  grow: [
    ['もっと大きくしよう！', '看板を大きくするぞ'],
    ['ドーンと増築だ！', '目指せ、てっぺん！'],
    ['時が満ちたわい', '老舗の貫禄じゃ'],
    ['投資の効果は明らかね', '次の段階へ進めるわ'],
  ],
  fee: [
    ['うっ、取引額が高い…', 'お手やわらかに…'],
    ['ちっ、払ってやるよ！', '倍にして返すぜ！'],
    ['痛い出費じゃのう', 'むむ、やられたわい'],
    ['想定外の支出だわ', '次は遠回りしましょう'],
  ],
  plus: [
    ['やった、臨時収入！', 'ツイてる！'],
    ['ガッポリだぜ！', 'これで攻められる！'],
    ['ありがたいことじゃ', '貯金、貯金'],
    ['うれしい誤算ね', '運用に回すわ'],
  ],
  minus: [
    ['そんなぁ…', 'トホホ…'],
    ['なんだとー！？', '痛くもかゆくもねぇ！'],
    ['腰が抜けそうじゃ', '備えあればこそ…'],
    ['予算オーバーだわ', '見直しが必要ね'],
  ],
  goal: [
    ['一番乗りだー！', '着いた！'],
    ['オレ様が一番だぜ！', '見たか、この速さ！'],
    ['ふぉっふぉっ、着いたぞい', '急がば回れじゃ'],
    ['完璧なルートだったわ', '予定どおりね'],
  ],
  link: [
    ['いっしょにもうけよう！', 'つながったね！'],
    ['ドカンといこうぜ！', '掛けで勝負だ！'],
    ['末長くお頼み申す', '信用第一じゃ'],
    ['いい取引になりそう', 'リスクは計算ずみよ'],
  ],
  hurt: [
    ['うわぁ、やられた！', 'お、覚えてろ〜！'],
    ['てめぇ、倍返しだ！', 'やりやがったな！'],
    ['な、なんということじゃ', 'ぐぬぬ…忘れんぞ'],
    ['そんな手があったのね…', 'この借りは返すわ'],
  ],
  block: [
    ['ふっふーん、守ったよ！', 'そうはいかないぞ！'],
    ['効かねぇなぁ！', 'オレ様に通じるかよ！'],
    ['備えあれば憂いなしじゃ', '甘い甘い'],
    ['想定ずみよ', '残念でした'],
  ],
  lucky: [
    ['福の神だ、やったー！', 'ずっとここにいてね！'],
    ['オレ様の人徳だな！', '来た来た来たー！'],
    ['ありがたや、ありがたや', '長生きはするもんじゃ'],
    ['完璧な経営のごほうびね', 'だれにも渡さないわ'],
  ],
  morph: [
    ['な、なに！？ 変わったぞ！', 'うわぁ、助けてー！'],
    ['なんじゃこりゃー！？', 'お、おもしれぇ…！'],
    ['ひえぇ、くわばら…', '寿命がちぢむわい'],
    ['想定外よ、こんなの！', '悪い予感しかしないわ'],
  ],
  akajin: [
    ['わっ、アカジン！？', 'こっちに来ないで！'],
    ['くっつくな、暑苦しい！', 'オレに憑くとはいい度胸だ'],
    ['なんまんだぶ…', 'これは参ったのう'],
    ['赤字は大きらい！', '早く誰かに渡さないと'],
  ],
} as const;

export type LineKind = keyof typeof LINES;
type Said = { playerId: string; text: string; kind: LineKind };

/** 状態の変化から、だれが何を言うかを決める。何もなければ null。 */
export function lineFor(s: GameStore, p: GameStore): Said | null {
  const say = (id: string, kind: LineKind): Said | null => {
    const seat = s.players.findIndex((q) => q.id === id);
    if (seat < 0 || s.players[seat].bankrupt) return null;
    const l = LINES[kind][seat % 4];
    return { playerId: id, text: l[(s.turn + seat) % l.length], kind };
  };
  const me = s.players[s.currentPlayerIndex];
  if (!me) return null;
  if (s.duel && s.duel.id !== p.duel?.id && s.duel.to.length > 0)
    return say(s.duel.to[0], s.duel.outcome === 'hit' ? 'hurt' : 'block');
  if (s.phase === 'arrival' && p.phase !== 'arrival') return say(me.id, 'goal');
  if (s.akajin && s.akajin.holderId !== p.akajin?.holderId)
    return say(s.akajin.holderId, isLucky(s.akajin) ? 'lucky' : 'akajin');
  // 変身のおどろきは、芝居が終わって番が進むときに
  if (p.mischief?.act === 'morph' && !s.mischief)
    return say(
      p.mischief.playerId,
      p.mischief.form === 'black' ? 'lucky' : 'morph',
    );
  if (s.phase === 'square' && p.phase !== 'square' && s.square) {
    if (s.square.kind === 'plus') return say(me.id, 'plus');
    if (s.square.kind === 'minus') return say(me.id, 'minus');
  }
  if (p.phase === 'pay' && s.phase !== 'pay') return say(me.id, 'fee');
  if (s.lines.length > p.lines.length && p.phase === 'link')
    return say(me.id, 'link');
  if (s.branches !== p.branches && s.phase === 'action') {
    const now = s.branches[me.position];
    const was = p.branches[me.position];
    if (now?.ownerId === me.id && now.level !== was?.level)
      return say(me.id, was?.ownerId === me.id ? 'grow' : 'build');
  }
  return null;
}
