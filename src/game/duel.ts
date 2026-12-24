import type { Akajin } from './akajin';
import type { Branch, Player } from './types';
import { akajinName, isLucky, sendAkajin } from './akajin';
import { marketValueOf, netWorth } from './finance';
import { lineBase, ownersOf, type DominoState } from './domino';
import { monthOf, nextClosing } from './calendar';
import { formatMan } from './format';
import { HAND_CARDS, HAND_MAX, type Duel, type HandCardId } from './handCards';
import { CITY_BY_ID } from './mapData';

/**
 * カードの攻防。状態を受け取り、変わったところだけを返す純粋関数。
 *
 *   攻撃 → 相手の手札に「はね返し」があれば、仕掛けた側が効果を受ける
 *        → 「警備員」があれば、何も起きない
 *        → どちらもなければ命中
 */
export type DuelState = DominoState & { turn: number; akajin: Akajin | null };
type Change = Partial<
  Pick<DuelState, 'players' | 'branches' | 'credits' | 'lines' | 'akajin'>
> & { text: string };

const UNIT = 100_000;
/** 請求書カードの額（相手の総資産に対する割合）と、最低額。 */
export const CLAIM_RATE = 0.08;
const CLAIM_MIN = 500_000;

const cityName = (id: string): string => CITY_BY_ID[id]?.name ?? id;
const edit = (
  players: Player[],
  id: string,
  f: (p: Player) => Partial<Player>,
): Player[] => players.map((p) => (p.id === id ? { ...p, ...f(p) } : p));

/** 請求書の額。 */
export function claimOf(s: DuelState, vic: Player): number {
  const raw = Math.max(CLAIM_MIN, netWorth(vic, s) * CLAIM_RATE);
  return Math.round(raw / UNIT) * UNIT;
}

/** TOB で買える、いちばん値打ちのある店。 */
export function takeoverTarget(
  s: DuelState,
  atk: Player,
  vicId: string,
): { cityId: string; price: number } | null {
  return (
    Object.entries(s.branches)
      .filter(([, b]) => b.ownerId === vicId)
      .map(([cityId, b]) => ({
        cityId,
        price: marketValueOf(cityId, b.level, s.economy, s.develop[cityId]),
      }))
      .filter((x) => x.price <= atk.cash)
      .sort((a, b) => b.price - a.price)[0] ?? null
  );
}

/** いちばん太い線（切られる線）。 */
function thickest(s: DuelState, id: string) {
  return s.lines
    .filter((l) => ownersOf(l, s.branches).includes(id))
    .map((l) => ({ l, base: lineBase(l, s) }))
    .sort((a, b) => b.base - a.base)[0]?.l;
}

/** 攻撃が当たったときの効果。空振りになるなら null。 */
export function strikeWith(
  s: DuelState,
  card: HandCardId,
  atkId: string,
  vicId: string,
  rand: number,
): Change | null {
  const atk = s.players.find((p) => p.id === atkId);
  const vic = s.players.find((p) => p.id === vicId);
  if (!atk || !vic || vic.bankrupt || atkId === vicId) return null;
  const { players } = s;
  switch (card) {
    case 'swap':
      if (atk.position === vic.position) return null;
      return {
        players: edit(
          edit(players, atkId, () => ({ position: vic.position })),
          vicId,
          () => ({ position: atk.position }),
        ),
        text: `${atk.name}と${vic.name}の列車が入れかわった！`,
      };
    case 'strike':
      return {
        players: edit(players, vicId, (p) => ({ skip: p.skip + 1 })),
        text: `${vic.name}は次の番がお休み！`,
      };
    case 'slow':
      if (vic.slow) return null;
      return {
        players: edit(players, vicId, () => ({ slow: true })),
        text: `${vic.name}の次のサイコロは1〜3だけ！`,
      };
    case 'steal': {
      if (vic.cards.length === 0) return null;
      const i = Math.floor(rand * vic.cards.length);
      const got = vic.cards[i];
      const lost = edit(players, vicId, (p) => ({
        cards: p.cards.filter((_, k) => k !== i),
      }));
      return {
        players: edit(lost, atkId, (p) =>
          p.cards.length < HAND_MAX ? { cards: [...p.cards, got] } : {},
        ),
        text: `${atk.name}は${vic.name}から「${HAND_CARDS[got].name}」をうばった！`,
      };
    }
    case 'claim': {
      const amount = claimOf(s, vic);
      const dueTurn = nextClosing(s.turn);
      const last = s.credits.reduce((m, x) => Math.max(m, +x.id.slice(1)), 0);
      return {
        credits: [
          ...s.credits,
          {
            id: `C${last + 1}`,
            supplierId: atkId,
            buyerId: vicId,
            amount,
            dueTurn,
          },
        ],
        text: `${vic.name}は${monthOf(dueTurn)}月の集金日に${formatMan(amount)}払うはめに！`,
      };
    }
    case 'cutter': {
      const l = thickest(s, vicId);
      if (!l) return null;
      return {
        lines: s.lines.filter((x) => x !== l),
        text: `${cityName(l.a)}と${cityName(l.b)}の線がプツンと切れた！`,
      };
    }
    case 'rumor': {
      const top = Object.entries(s.branches)
        .filter(([, b]) => b.ownerId === vicId && b.level >= 2)
        .sort((a, b) => b[1].level - a[1].level)[0];
      if (!top) return null;
      const [cid, b] = top;
      return {
        branches: {
          ...s.branches,
          [cid]: { ...b, level: (b.level - 1) as Branch['level'] },
        },
        text: `${vic.name}の${cityName(cid)}の店が小さくなった！`,
      };
    }
    case 'takeover': {
      const t = takeoverTarget(s, atk, vicId);
      if (!t) return null;
      return {
        branches: {
          ...s.branches,
          [t.cityId]: { ...s.branches[t.cityId], ownerId: atkId },
        },
        players: edit(
          edit(players, atkId, (p) => ({
            cash: p.cash - t.price,
            acquired: (p.acquired ?? 0) + 1,
          })),
          vicId,
          (p) => ({ cash: p.cash + t.price }),
        ),
        text: `${atk.name}が${cityName(t.cityId)}の店を${formatMan(t.price)}で買い取った！`,
      };
    }
    case 'invite': {
      if (s.akajin?.holderId === vicId && !isLucky(s.akajin)) return null;
      const akajin = sendAkajin(s.akajin, vicId);
      return {
        akajin,
        text: `${akajinName(akajin)}が${vic.name}にとりついた！`,
      };
    }
    default:
      return null;
  }
}

type Fought = {
  change: Omit<Change, 'text'>;
  duel: Omit<Duel, 'id'>;
};

const GUARDS = ['mirror', 'guard'] as const;
const dropCard = (p: Player, card: HandCardId): HandCardId[] => {
  const i = p.cards.indexOf(card);
  return p.cards.filter((_, k) => k !== i);
};

/** 相手を 1 人えらぶカードを使う。使っても意味がないときは null。 */
export function fight(
  s: DuelState,
  card: HandCardId,
  from: string,
  to: string,
  rand: number,
): Fought | null {
  const hit = strikeWith(s, card, from, to, rand);
  if (!hit) return null;
  const vic = s.players.find((p) => p.id === to)!;
  const atk = s.players.find((p) => p.id === from)!;
  const shield =
    HAND_CARDS[card].group === 'attack'
      ? GUARDS.find((g) => vic.cards.includes(g))
      : undefined;
  if (!shield) {
    const { text, ...change } = hit;
    return { change, duel: { card, from, to: [to], outcome: 'hit', text } };
  }
  const guarded: DuelState = {
    ...s,
    players: edit(s.players, to, (p) => ({
      cards: dropCard(p, shield),
      blocks: (p.blocks ?? 0) + 1,
    })),
  };
  if (shield === 'guard')
    return {
      change: { players: guarded.players },
      duel: {
        card,
        from,
        to: [to],
        outcome: 'guard',
        text: `${vic.name}の警備員が、がっちり守った！`,
      },
    };
  const back = strikeWith(guarded, card, to, from, rand);
  const { text = '何も起きなかった', ...change } = back ?? {};
  return {
    change: { players: guarded.players, ...change },
    duel: {
      card,
      from,
      to: [to],
      outcome: 'mirror',
      text: `${vic.name}がはね返した！ ${back ? text : `${atk.name}は無事だった`}`,
    },
  };
}

/** 全員集合：ライバルを自分のマスへ。警備員を持つ社長だけは動かない。 */
export function gatherAll(s: DuelState, from: string): Fought | null {
  const me = s.players.find((p) => p.id === from)!;
  const rivals = s.players.filter((p) => p.id !== from && !p.bankrupt);
  const moved = rivals.filter(
    (p) => p.position !== me.position && !p.cards.includes('guard'),
  );
  if (moved.length === 0) return null;
  const stay = rivals.filter((p) => p.cards.includes('guard'));
  return {
    change: {
      players: s.players.map((p) => {
        if (moved.includes(p)) return { ...p, position: me.position };
        if (stay.includes(p))
          return {
            ...p,
            cards: dropCard(p, 'guard'),
            blocks: (p.blocks ?? 0) + 1,
          };
        return p;
      }),
    },
    duel: {
      card: 'gather',
      from,
      to: moved.map((p) => p.id),
      outcome: 'hit',
      text: `ライバルが${me.name}のところへ集まった！${stay.length ? `（${stay.map((p) => p.name).join('・')}は警備員が守った）` : ''}`,
    },
  };
}

/** 帳消し：全社のあとで払うお金・手形がなくなる。 */
export function cancelAll(s: DuelState, from: string): Fought | null {
  if (s.credits.length === 0) return null;
  const total = s.credits.reduce((t, c) => t + c.amount, 0);
  return {
    change: { credits: [] },
    duel: {
      card: 'cancel',
      from,
      to: s.players
        .filter((p) => p.id !== from && !p.bankrupt)
        .map((p) => p.id),
      outcome: 'hit',
      text: `全社の「あとで払う約束」${formatMan(total)}が消えた！`,
    },
  };
}
