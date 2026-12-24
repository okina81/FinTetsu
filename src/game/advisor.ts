import type { GameStore } from '@/store/gameStore';
import { decideAction, decideCard, decideChoice } from './cpu';
import { CPU_PERSONAS, type CpuPersona } from './cpuPersona';
import { strikeWith } from './duel';
import { TARGET_CARDS } from './handCards';

/**
 * 人間の番の「おまかせ」と「おすすめ」。考える中身は CPU と同じ（cpu.ts）で、
 * 性格だけを、無理をしない社長にしておく。
 */

/** 自分の代わりをする社長。無理をせず、損をしない線だけをつなぐ。 */
export const HELPER: CpuPersona = {
  ...CPU_PERSONAS.balanced,
  name: '',
  caution: 1,
  cashReserve: 500_000,
  upgradeChance: 1,
  acquireChance: 1,
  creditLove: 0,
};

/** 対戦相手の強さがどれでも、手伝う社長は同じようにしっかり考える。 */
export const helperView = (s: GameStore): GameStore => ({
  ...s,
  config: { ...s.config, difficulty: 'hard' },
});

/** いまの場面でのおすすめ。 */
export type Advice = {
  card?: { index: number; arg?: number };
  pay?: 'cash' | 'credit';
  square?: number;
  link?: number;
  sos?: 'help' | 'cut' | 'wait';
  /** 駅での行動。buy = 店を出す・大きくする。 */
  station?: 'buy' | 'acquire' | 'link' | 'end';
};

/**
 * 実際には動かさずに、おまかせなら何をするかを調べる。
 * 操作の関数を「記録するだけ」のものに差しかえて、同じ頭脳に考えさせる。
 */
export function adviceFor(real: GameStore): Advice {
  const out: Advice = {};
  const s: GameStore = {
    ...helperView(real),
    useCard: (index, arg) => {
      // 使っても効かないカードは、すすめない
      const me = real.players[real.currentPlayerIndex];
      const id = me.cards[index];
      if (id === 'insurance' && me.insured) return false;
      if (id === 'booster' && me.boosted) return false;
      const foe = real.players[arg ?? -1];
      if (
        TARGET_CARDS.has(id) &&
        !(foe && strikeWith(real, id, me.id, foe.id, 0))
      )
        return false;
      out.card = { index, arg };
      return true;
    },
    payBill: (how) => void (out.pay ??= how),
    chooseSquare: (i) => void (out.square ??= i),
    chooseLink: (i) => void (i != null && (out.link ??= i)),
    answerSos: (a) => void (out.sos ??= a),
    buildBranch: () => void (out.station ??= 'buy'),
    upgradeBranch: () => void (out.station ??= 'buy'),
    acquireBranch: () => void (out.station ??= 'acquire'),
  };
  if (s.phase === 'roll') decideCard(s, HELPER);
  else if (s.phase === 'action') {
    // 案内するのは、店を買うか線をつなぐかだけ
    decideAction(s, HELPER);
    out.station ??= s.actionAt(s.players[s.currentPlayerIndex].id).canLink
      ? 'link'
      : 'end';
  } else decideChoice(s, HELPER);
  return out;
}
