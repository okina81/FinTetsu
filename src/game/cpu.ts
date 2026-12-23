import type { GameStore } from '@/store/gameStore';
import { randOf } from '@/store/gameStore';
import { isLucky } from './akajin';
import { BRANCH_SPECS, MAX_BRANCH_LEVEL } from './branchSpec';
import { nextClosing } from './calendar';
import {
  personaFor,
  EASY_RANDOM_MOVE_CHANCE,
  CPU_STYLE_ORDER,
  type CpuPersona,
} from './cpuPersona';
import { arrivalBonus } from './destination';
import { ownersOf, type LinkOption } from './domino';
import { LOAN_ROUND } from './finance';
import {
  HAND_CARDS,
  HAND_MAX,
  TARGET_CARDS,
  type HandCardId,
} from './handCards';
import { claimOf, takeoverTarget } from './duel';
import { flightsFrom } from './squares';
import type { Player } from './types';
import { CITY_BY_ID, NODE_BY_ID } from './mapData';
import { graphDistance, type MoveOption } from './pathfind';

/**
 * CPU の思考。性格（ペルソナ）× 難易度で決まり、乱数は種から引く。
 * 画面では useCpuController が間をとって 1 つずつ呼び、早送りと
 * バランス測定では autoStep が続けて呼ぶ。
 */

type Get = () => GameStore;

/** 手番の会社のペルソナ（席順 × 難易度）。 */
export function personaOf(s: GameStore): CpuPersona {
  // p1 は人間なので、CPU の席順は index-1（p2→0, p3→1, ...）
  const i = Math.max(0, s.currentPlayerIndex - 1) % CPU_STYLE_ORDER.length;
  return personaFor(CPU_STYLE_ORDER[i], s.config.difficulty);
}

const meOf = (s: GameStore) => s.players[s.currentPlayerIndex];

/** 次の締め日に要るお金（受け取れる売掛金は差し引く）。 */
function closingNeed(s: GameStore, id: string): number {
  const a = s.forecast().accounts.find((x) => x.playerId === id);
  return a ? a.due + a.prepay + a.fixed + a.loss - a.collected : 0;
}

/** 投資のあとに残しておきたい現金。 */
const keepOf = (s: GameStore, p: CpuPersona): number =>
  p.cashReserve + Math.max(0, closingNeed(s, meOf(s).id)) * p.caution;

/** 残りの締め日の回数。 */
const closingsLeft = (s: GameStore): number =>
  Math.floor((s.config.maxTurn - nextClosing(s.turn)) / 3) + 1;

/**
 * 移動先選び。候補ごとに点数をつけて、いちばん高いものを選ぶ：
 *   - 目的地にちょうど届くなら直行
 *   - 基本は目的地までの距離。そこに「止まるマスのうれしさ」を足す
 *   - easy はときどき気まぐれ、hard は他社の駅を代金の額で避ける
 */
export function pickMove(s: GameStore): MoveOption | null {
  const options = s.reachableNow();
  if (options.length === 0) return null;
  const me = meOf(s);
  const dest = s.destination;
  const { difficulty } = s.config;

  const direct = dest && options.find((o) => o.dest === dest);
  if (direct) return direct;
  if (difficulty === 'easy' && randOf(s, 'whim') < EASY_RANDOM_MOVE_CHANCE)
    return options[Math.floor(randOf(s, 'whim', 1) * options.length)];

  const aka = s.akajin;
  const mine = aka?.holderId === me.id;
  const cursed = mine && !isLucky(aka);
  /** すれ違いで、アカジンをわたす・もらうことのうれしさ。 */
  const contact = (path: string[]): number => {
    if (!aka) return 0;
    const met = s.players.filter(
      (p) => p.id !== me.id && !p.bankrupt && path.includes(p.position),
    );
    if (!met.some((p) => mine || p.id === aka.holderId)) return 0;
    return mine === isLucky(aka) ? -5 : 5;
  };
  /** 目的地へ 1 マス近づくことの値打ち（円）。 */
  const step = arrivalBonus(s.turn) / 14;
  const appeal = (id: string): number => {
    const kind = NODE_BY_ID[id]?.kind;
    if (kind === 'plus') return 1.5;
    if (kind === 'minus') return -2;
    if (kind === 'card') return me.cards.length < HAND_MAX - 2 ? 2 : 0.5;
    if (kind === 'lottery') return 2;
    if (kind === 'shop') return me.cash > 3_000_000 ? 2 : 0.5;
    if (kind === 'spa') return cursed ? 9 : 1.5;
    if (kind === 'airport') {
      // 飛んだ先が、いまより目的地にずっと近ければ値打ちがある
      const f = flightsFrom(id, dest, s.turn)[0];
      const saved = dest && f ? graphDistance(id, dest) - f.left : 0;
      return f && me.cash > f.fare * 2 ? Math.max(0, saved) * 0.8 : 0;
    }
    const b = s.branches[id];
    if (!b) {
      const c = CITY_BY_ID[id];
      const size = c ? (c.population + c.industryIndex) / 100 : 0;
      return 3 + (difficulty === 'hard' ? size : 0);
    }
    if (b.ownerId !== me.id)
      return difficulty === 'hard'
        ? -BRANCH_SPECS[b.level].fee / step
        : -0.7 * b.level;
    return b.level < MAX_BRANCH_LEVEL ? 2.5 : 0;
  };
  return options
    .map((o, i) => ({
      o,
      v:
        appeal(o.dest) +
        contact(o.path.slice(1)) -
        (dest ? graphDistance(o.dest, dest) : 0) +
        randOf(s, 'move', i) * 0.5, // 同点は毎回同じにならないように
    }))
    .reduce((a, b) => (b.v > a.v ? b : a)).o;
}

/** この攻撃カードを、この相手に使う値打ち（円のつもりの点数）。 */
function harm(s: GameStore, id: HandCardId, vic: Player): number {
  const me = meOf(s);
  const need = Math.max(0, closingNeed(s, vic.id));
  switch (id) {
    case 'claim': {
      // 締め日に払えなくなる額なら、倒産までねらえる
      const amount = claimOf(s, vic);
      return amount * (need + amount > vic.cash ? 2 : 1);
    }
    case 'takeover':
      return (takeoverTarget(s, me, vic.id)?.price ?? 0) * 0.8;
    case 'rumor':
      return Object.values(s.branches).reduce(
        (m, b) => (b.ownerId === vic.id ? Math.max(m, b.level * 1e6) : m),
        0,
      );
    case 'cutter':
      return s.lines.some(
        (l) =>
          ownersOf(l, s.branches).includes(vic.id) &&
          !ownersOf(l, s.branches).includes(me.id),
      )
        ? 1.5e6
        : 0;
    case 'steal':
      return vic.cards.length * 4e5;
    case 'strike':
      return 2e6;
    case 'slow':
      return 1e6;
    case 'invite':
      // 福の姿は手放さず、よその福はこわしにいく
      if (!s.akajin) return 2e6;
      if (isLucky(s.akajin)) return s.akajin.holderId === me.id ? 0 : 4e6;
      return s.akajin.holderId === me.id ? 5e6 : 2e6;
    default:
      return 0;
  }
}

/** 攻撃カードを使う。仕返しの相手がいればその社長、いなければ首位をねらう。 */
function attack(s: GameStore, persona: CpuPersona): boolean {
  const me = meOf(s);
  const mad = me.grudge !== undefined;
  if (randOf(s, 'fight') >= Math.min(1, persona.fight + (mad ? 0.3 : 0)))
    return false;
  const rivals = s.players.filter((p) => p.id !== me.id && !p.bankrupt);
  const best = [...rivals].sort(
    (a, b) => s.totalAssets(b.id) - s.totalAssets(a.id),
  )[0];
  const plans = me.cards
    .flatMap((id, i) =>
      HAND_CARDS[id].group === 'attack' && TARGET_CARDS.has(id)
        ? rivals.map((v) => ({
            i,
            seat: s.players.indexOf(v),
            v:
              harm(s, id, v) *
              (v.id === me.grudge ? 2.5 : 1) *
              (v === best ? 1.6 : 1) *
              (0.7 + randOf(s, 'prey', i * 10 + s.players.indexOf(v)) * 0.6),
          }))
        : [],
    )
    .filter((p) => p.v > 0)
    .sort((a, b) => b.v - a.v);
  return plans.some((p) => s.useCard(p.i, p.seat));
}

/** サイコロ前のカード。使ったら true。 */
export function decideCard(
  s: GameStore,
  persona: CpuPersona = personaOf(s),
): boolean {
  if (s.phase !== 'roll' || s.cardUsed) return false;
  const me = meOf(s);
  if (me.cards.length === 0) return false;
  if (s.config.difficulty === 'easy' && randOf(s, 'cardWhim') < 0.5)
    return false;
  const dist = s.destination ? graphDistance(me.position, s.destination) : 0;
  const mine = s.lines.filter((l) => ownersOf(l, s.branches).includes(me.id));
  const receivable = s.credits.reduce(
    (t, c) => (c.supplierId === me.id ? t + c.amount : t),
    0,
  );
  const tryUse = (id: HandCardId, when: boolean, arg?: number): boolean => {
    const i = me.cards.indexOf(id);
    return when && i >= 0 && s.useCard(i, arg);
  };
  const rivals = s.players.filter((p) => p.id !== me.id && !p.bankrupt);
  // 目的地のすぐ近くにいる社長と入れかわる
  const near = s.destination
    ? rivals
        .map((p) => ({ p, d: graphDistance(p.position, s.destination!) }))
        .sort((a, b) => a.d - b.d)[0]
    : undefined;
  const owed = s.payableOf(me.id);
  return (
    tryUse('talisman', s.akajin?.holderId === me.id && !isLucky(s.akajin)) ||
    tryUse('exact', dist >= 1 && dist <= 6, dist) ||
    tryUse('insurance', s.forecast().failures.length > 0) ||
    tryUse('cancel', owed > 3_000_000 && owed > receivable * 2) ||
    tryUse(
      'swap',
      !!near && near.d <= 6 && dist - near.d >= 6,
      near && s.players.indexOf(near.p),
    ) ||
    tryUse('gather', dist > 14 && !!near && near.d <= 6) ||
    attack(s, persona) ||
    tryUse('charter', dist >= 14) ||
    tryUse('linear', dist >= 12) ||
    tryUse('bullet', dist >= 9) ||
    tryUse('express', dist >= 6) ||
    tryUse('booster', mine.length >= 2) ||
    tryUse('grant', true) ||
    tryUse('reschedule', s.payableOf(me.id) > 1_500_000) ||
    tryUse('factoring', receivable > 1_500_000)
  );
}

/** カードマスでほしい順。 */
const WANTED: HandCardId[] = [
  'linear',
  'charter',
  'booster',
  'bullet',
  'exact',
  'grant',
  'talisman',
  'insurance',
  'express',
  'mirror',
  'takeover',
  'guard',
  'claim',
  'strike',
  'steal',
  'rumor',
  'swap',
  'invite',
  'cutter',
  'gather',
  'slow',
  'cancel',
  'reschedule',
  'factoring',
];

/** 線の選び方：どの相手と、掛けか現金か。 */
function bestLink(
  s: GameStore,
  options: LinkOption[],
  persona: CpuPersona,
): { index: number; credit: boolean; gain: number } {
  const failing = new Set(s.forecast().failures.map((f) => f.playerId));
  const smart = s.config.difficulty === 'hard';
  const room = meOf(s).cash - keepOf(s, persona);
  return options
    .map((o, index) => {
      const shaky =
        !!o.partnerId && (smart ? failing.has(o.partnerId) : o.rating === 'B');
      const credit =
        !shaky &&
        room >= o.prepay * persona.caution &&
        randOf(s, 'credit', index) < persona.creditLove;
      return { index, credit, gain: credit ? o.creditGain : o.cashGain };
    })
    .reduce((a, b) => (b.gain > a.gain ? b : a));
}

/** 二択・支払い・線・取引先の知らせに答える。答えたら true。 */
export function decideChoice(
  s: GameStore,
  persona: CpuPersona = personaOf(s),
): boolean {
  const me = meOf(s);
  if (s.phase === 'pay' && s.bill) {
    const calm = me.cash - s.bill.cash >= keepOf(s, persona);
    s.payBill(calm ? 'cash' : 'credit');
    return true;
  }
  if (s.phase === 'square' && s.square) {
    const q = s.square;
    if (q.kind === 'card') {
      const rank = (c: HandCardId) => WANTED.indexOf(c);
      const best = q.cards.reduce((a, b) => (rank(b) < rank(a) ? b : a));
      s.chooseSquare(q.cards.indexOf(best));
    } else if (q.kind === 'minus') {
      s.chooseSquare(me.cash - q.amount >= keepOf(s, persona) ? 0 : 1);
    } else if (q.kind === 'airport') {
      const f = q.flights[0];
      const saved = s.destination
        ? graphDistance(me.position, s.destination) - f.left
        : 0;
      const worth = (saved * arrivalBonus(s.turn)) / 14;
      const go = worth > f.fare * 1.5 && me.cash - f.fare >= keepOf(s, persona);
      s.chooseSquare(go ? 0 : -1);
    } else if (q.kind === 'spa') {
      const shield = me.cards.includes('guard') || me.cards.length >= HAND_MAX;
      s.chooseSquare(q.akajin || shield ? 0 : 1);
    } else if (q.kind === 'shop') {
      // ほしい順に、余裕のあるかぎり 2 枚まで買う
      let left = me.cash - keepOf(s, persona) - 500_000;
      q.stock
        .map((w, k) => ({ k, w, r: WANTED.indexOf(w.id) }))
        .sort((a, b) => a.r - b.r)
        .filter((x) => x.w.price <= left && ((left -= x.w.price), true))
        .slice(0, 2)
        .sort((a, b) => b.k - a.k) // 後ろから買えば番号がずれない
        .forEach((x) => s.chooseSquare(x.k));
      s.chooseSquare(-1);
    } else if (q.kind === 'lottery') {
      if (!q.prize)
        s.chooseSquare(me.cash - q.price >= keepOf(s, persona) ? 1 : 0);
      s.chooseSquare(0);
    } else {
      // 線の見込みは、残りの締め日ぶんまで（先のことは割り引く）
      const o = q.canLink ? s.linkChoices()[0] : undefined;
      const worth = o ? o.creditGain * Math.min(4, closingsLeft(s)) : 0;
      s.chooseSquare(worth > q.amount ? 1 : 0);
    }
    return true;
  }
  if (s.phase === 'link' && s.link) {
    const best = bestLink(s, s.link.options, persona);
    s.chooseLink(best.gain > 0 ? best.index : null, best.credit);
    // マスの二択に戻ったら、現金をもらう
    if (best.gain <= 0 && s.link.square) s.chooseSquare(0);
    return true;
  }
  if (s.phase === 'sos' && s.sos) {
    const { need, loss } = s.sos;
    const can = me.cash >= need && me.cash - need >= keepOf(s, persona) - loss;
    s.answerSos(can && need < loss * 2 ? 'help' : 'cut');
    return true;
  }
  return false;
}

/** 1 回の駅訪問で CPU が行う行動の上限。 */
const ACTIONS_PER_VISIT = 4;

/** 駅での行動。資金が続くかぎり、何段か続ける。 */
export function runCpuActions(get: Get, persona?: CpuPersona): void {
  cutBadLines(get);
  if (get().actionAt(meOf(get()).id).canLink) {
    get().openLink();
    decideChoice(get(), persona);
  }
  for (let i = 0; i < ACTIONS_PER_VISIT; i++) {
    const before = get();
    if (before.phase !== 'action') return;
    decideAction(before, persona);
    if (get().players === before.players) break;
  }
  repay(get, persona);
}

/** 倒れそうな取引先との掛けの線を切る（hard は必ず、normal は気づけば）。 */
function cutBadLines(get: Get): void {
  const s = get();
  const { difficulty } = s.config;
  if (difficulty === 'easy') return;
  if (difficulty === 'normal' && randOf(s, 'notice') < 0.6) return;
  const me = meOf(s);
  const failing = s.forecast().failures.map((f) => f.playerId);
  for (const l of s.lines) {
    const owners = ownersOf(l, s.branches);
    if (
      l.credit &&
      owners.includes(me.id) &&
      owners.some((o) => o !== me.id && failing.includes(o))
    )
      get().cutLine(l.id);
  }
}

/** あまったお金で借入を返す。 */
function repay(get: Get, persona?: CpuPersona): void {
  const s = get();
  const me = meOf(s);
  const spare = me.cash - keepOf(s, persona ?? personaOf(s)) - 3_000_000;
  if (s.phase === 'action' && me.debt > 0 && spare > 0) s.repayLoan(spare);
}

/** CPU が買収を検討する拠点レベルの下限（育った店だけを狙う）。 */
const ACQUIRE_MIN_LEVEL = 3;

/** 投資を 1 つ：SaaS → 買収 → 出店 → 強化 → DX → 地域育成。 */
export function decideAction(
  s: GameStore,
  persona: CpuPersona = personaOf(s),
): void {
  const me = meOf(s);
  const a = s.actionAt(me.id);
  const shops = Object.values(s.branches).filter(
    (b) => b.ownerId === me.id,
  ).length;
  const keep = keepOf(s, persona);
  const afford = (cost: number) => me.cash - cost >= keep;
  const chance = (key: string, p: number) => randOf(s, key) < p;
  const here = s.branches[me.position];

  /** 少し足りないとき、性格に応じて借りて埋める。借りたら true。 */
  const borrowFor = (cost: number): boolean => {
    if (!a.canBorrow || !chance('borrow', persona.borrowAppetite)) return false;
    const need = Math.ceil((cost + keep - me.cash) / LOAN_ROUND) * LOAN_ROUND;
    if (need <= 0 || need > a.borrowLimit) return false;
    s.borrow(need);
    return true;
  };

  if (!a.saas && shops >= persona.saasMinBranches && afford(2_500_000)) {
    s.toggleSaas();
    return;
  }
  if (
    a.acquireCost > 0 &&
    here &&
    here.level >= ACQUIRE_MIN_LEVEL &&
    chance('acquire', persona.acquireChance)
  ) {
    if (afford(a.acquireCost)) return s.acquireBranch();
    if (borrowFor(a.acquireCost)) return;
  }
  if (!here && a.buildCost > 0 && CITY_BY_ID[me.position]) {
    if (afford(a.buildCost)) return s.buildBranch();
    if (borrowFor(a.buildCost)) return;
  }
  if (
    here?.ownerId === me.id &&
    here.level < MAX_BRANCH_LEVEL &&
    chance('upgrade', persona.upgradeChance)
  ) {
    if (afford(a.upgradeCost)) return s.upgradeBranch();
    if (borrowFor(a.upgradeCost)) return;
  }
  if (
    a.canInvestDX &&
    shops >= 3 &&
    afford(a.dxCost) &&
    chance('dx', persona.dxChance)
  )
    return s.investDX();
  if (
    a.canDevelop &&
    afford(a.developCost) &&
    chance('develop', persona.developChance)
  )
    s.developCity();
}

/**
 * ゲームを 1 手ぶん進める。人間の席も CPU として動かすので、脱落後の
 * 早送りとバランス測定に使う。終わっていれば false。
 */
export function autoStep(
  get: Get,
  persona: (s: GameStore) => CpuPersona = personaOf,
): boolean {
  const s = get();
  if (s.phase === 'gameover') return false;
  const who = persona(s);
  if (decideChoice(s, who)) return true;
  if (s.phase === 'roll') {
    decideCard(s, who);
    get().rollDice();
  } else if (s.phase === 'move') {
    const route = s.pendingSteps.length ? null : pickMove(s);
    if (route) s.moveAlongPath(route.path.slice(1));
    s.commitStep();
  } else if (s.phase === 'event') s.applyEventCard();
  else if (s.phase === 'arrival') s.closeArrival();
  else if (s.phase === 'mischief') s.closeMischief();
  else if (s.phase === 'closing') s.closeClosing();
  else if (s.phase === 'settlement') s.closeSettlement();
  else {
    runCpuActions(get, who);
    get().endTurn();
  }
  return true;
}
