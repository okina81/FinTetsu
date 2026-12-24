import type { Branch, Player } from './types';
import { BRANCH_SPECS } from './branchSpec';
import { CITY_BY_ID } from './mapData';
import { graphDistance } from './pathfind';
import {
  borrowLimitOf,
  capitalRatioOf,
  economyMultiplier,
  loanRateOf,
  ratingOf,
  type Books,
} from './finance';

/**
 * 決済ドミノ — フィン鉄の中核。
 *
 * 店と店を「線」でつなぐと網になる。集金日（6・9・12・3 月の終わり）に、
 *   1. 全社がいっせいに支払う（掛けの代金・先払い・利息）
 *   2. 払えない会社は倒産し、その会社に触れている線が切れる。掛けの線の
 *      相手は損をかぶり、それで払えなくなれば次の会社も倒れる
 *   3. 残った網にお金が流れる。線と会社が多い網ほど、倍率が上がる
 *
 * もうけを増やす線が、そのまま倒産の通り道になる。どちらに転ぶかは
 * forecast（いまの状態で集金日が来たら）で、いつでも先に確かめられる。
 *
 * ここは全部、同じ入力なら同じ答えになる純粋関数。
 */

/** 店と店を結ぶ線。持ち主は、両端の店の持ち主。 */
export type Line = {
  id: string;
  a: string;
  b: string;
  /** true = 掛け（先払いがいるが大きい）/ false = 現金（小さいが安全）。 */
  credit: boolean;
};

/** 線を張れる距離（マス）。 */
export const LINK_RANGE = 14;
/** 掛けの線：先払いと入金（元の額に対する倍率）。 */
export const CREDIT_PREPAY = 0.7;
export const CREDIT_PAYOUT = 1.2;
/** 現金の線の入金。先払いはない。 */
export const CASH_PAYOUT = 0.35;
/** 掛けの線の相手が倒産したときの損。 */
export const CONTAGION = 6;
/** 種類のちがう街を結ぶと増える（産地直送）。 */
export const MIX_BONUS = 1.4;
/** 網の倍率：線 1 本・会社 1 社ごとの上乗せ。 */
export const MULT_PER_LINE = 0.05;
export const MULT_PER_COMPANY = 0.2;
export const MULT_MAX = 2.5;
/** SaaS の会費（集金日ごと）と、入金の上乗せ。 */
export const SAAS_FEE = 400_000;
export const SAAS_BONUS = 0.2;

/** 店から出せる線の数。大きい店ほど多い。 */
export const portsOf = (level: number): number => PORTS[level - 1];
const PORTS = [2, 2, 3, 3, 4];

export type DominoState = Books & {
  players: Player[];
  lines: Line[];
};

type Branches = Record<string, Branch>;

const other = (l: Line, city: string) => (l.a === city ? l.b : l.a);
const touches = (l: Line, city: string) => l.a === city || l.b === city;

export const linesAt = (lines: Line[], city: string): Line[] =>
  lines.filter((l) => touches(l, city));

/** 線の元の額（両端の店の月の売上の合計に対する倍率）。 */
const LINE_BASE = 0.5;

/** 線 1 本の元の額。両端の店の売上で決まる。 */
export function lineBase(
  l: Pick<Line, 'a' | 'b'>,
  s: Pick<DominoState, 'branches' | 'economy'>,
): number {
  const x = s.branches[l.a];
  const y = s.branches[l.b];
  if (!x || !y) return 0;
  const mixed = CITY_BY_ID[l.a]?.type !== CITY_BY_ID[l.b]?.type;
  const raw =
    (BRANCH_SPECS[x.level].revenue + BRANCH_SPECS[y.level].revenue) *
    LINE_BASE *
    economyMultiplier(s.economy) *
    (mixed ? MIX_BONUS : 1);
  return Math.round(raw / 10_000) * 10_000;
}
export const prepayOf = (l: Line, base: number): number =>
  l.credit ? Math.round(base * CREDIT_PREPAY) : 0;

/** 線でつながった店のまとまり。 */
export type Net = {
  /** お金が流れる順。大きい店から広がる。 */
  lines: Line[];
  owners: string[];
  mult: number;
};

export function multOf(lines: number, owners: number): number {
  const m = 1 + MULT_PER_LINE * (lines - 1) + MULT_PER_COMPANY * (owners - 1);
  return Math.min(MULT_MAX, Math.round(m * 100) / 100);
}

/** 盤面の線を網ごとに分ける。 */
export function netsOf(lines: Line[], branches: Branches): Net[] {
  const at = new Map<string, Line[]>();
  for (const l of lines) {
    if (!branches[l.a] || !branches[l.b]) continue;
    for (const c of [l.a, l.b]) at.set(c, [...(at.get(c) ?? []), l]);
  }
  const roots = [...at.keys()].sort(
    (x, y) => branches[y].level - branches[x].level || (x < y ? -1 : 1),
  );
  const seen = new Set<string>();
  const nets: Net[] = [];
  for (const root of roots) {
    if (seen.has(root)) continue;
    seen.add(root);
    const queue = [root];
    const flow: Line[] = [];
    const used = new Set<string>();
    const owners = new Set<string>();
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i];
      owners.add(branches[c].ownerId);
      for (const l of at.get(c)!) {
        if (used.has(l.id)) continue;
        used.add(l.id);
        flow.push(l);
        const n = other(l, c);
        if (seen.has(n)) continue;
        seen.add(n);
        queue.push(n);
      }
    }
    nets.push({
      lines: flow,
      owners: [...owners],
      mult: multOf(flow.length, owners.size),
    });
  }
  return nets;
}

/** 線の両端の持ち主（同じ会社なら 1 社）。 */
export function ownersOf(l: Pick<Line, 'a' | 'b'>, branches: Branches) {
  const x = branches[l.a]?.ownerId;
  const y = branches[l.b]?.ownerId;
  return [...new Set([x, y].filter((v): v is string => !!v))];
}

/** 網 1 つが、会社ごとにもたらす入金。ちがう会社どうしなら両方に満額入る。 */
function payoutOf(net: Net, s: DominoState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of net.lines) {
    const pay =
      lineBase(l, s) * (l.credit ? CREDIT_PAYOUT : CASH_PAYOUT) * net.mult;
    for (const id of ownersOf(l, s.branches)) out[id] = (out[id] ?? 0) + pay;
  }
  for (const id in out) {
    const p = s.players.find((q) => q.id === id);
    out[id] = Math.round(
      out[id] * (p?.saas ? 1 + SAAS_BONUS : 1) * (p?.boosted ? 2 : 1),
    );
  }
  return out;
}

/** ある会社の、線からのもうけ（入金 − 先払い）。線を張るかの判断に使う。 */
export function lineProfit(s: DominoState, id: string): number {
  let sum = 0;
  for (const net of netsOf(s.lines, s.branches)) {
    if (!net.owners.includes(id)) continue;
    sum += payoutOf(net, s)[id] ?? 0;
    for (const l of net.lines)
      if (ownersOf(l, s.branches).includes(id))
        sum -= prepayOf(l, lineBase(l, s));
  }
  return sum;
}

/** 集金日の 1 社分の明細。 */
export type Account = {
  playerId: string;
  cash: number;
  /** 期日が来たあとで払うお金。 */
  due: number;
  prepay: number;
  /** 利息と SaaS の会費。 */
  fixed: number;
  /** 取引先の倒産でかぶった損。 */
  loss: number;
  /** 期日が来て、実際に払ってもらえたあとでもらうお金。 */
  collected: number;
  /** 足りずに銀行から借りた額。 */
  bridge: number;
  /** 銀行に頼ってもなお足りない額（0 なら無事）。 */
  short: number;
  failed: boolean;
  /** 線からの入金。 */
  income: number;
};

export type Failure = {
  playerId: string;
  /** 引き金になった、先に倒れた会社。自分で倒れたなら null。 */
  by: string | null;
  /** 2 度目の倒産で脱落したか（1 度目は再建できる）。 */
  out: boolean;
  /** 倒れた会社の線。 */
  cut: string[];
};

export type ClosingNet = {
  lineIds: string[];
  owners: string[];
  mult: number;
  /** 網全体で動いた額と、会社ごとの入金。 */
  total: number;
  income: Record<string, number>;
};

export type ClosingReport = {
  turn: number;
  accounts: Account[];
  failures: Failure[];
  nets: ClosingNet[];
};

const sum = <T>(xs: T[], f: (x: T) => number) =>
  xs.reduce((t, x) => t + f(x), 0);

/**
 * 集金日を計算する。入金は「だれが払えたか」で決まり、払えたかは入金で
 * 決まるので、倒れる会社がなくなるまで繰り返して答えを求める。
 */
export function closeBooks(s: DominoState, turn: number): ClosingReport {
  const live = s.players.filter((p) => !p.bankrupt);
  const due = s.credits.filter((c) => c.dueTurn <= turn);
  const info = s.lines.map((l) => {
    const base = lineBase(l, s);
    return { l, base, owners: ownersOf(l, s.branches) };
  });
  const failures: Failure[] = [];
  const down = new Set<string>();

  const account = (p: Player): Account => {
    const mine = info.filter((i) => i.owners.includes(p.id));
    const a = {
      playerId: p.id,
      cash: p.cash,
      due: sum(due, (c) => (c.buyerId === p.id ? c.amount : 0)),
      prepay: sum(mine, (i) => prepayOf(i.l, i.base)),
      fixed: Math.round(p.debt * loanRateOf(p, s)) + (p.saas ? SAAS_FEE : 0),
      loss: p.insured
        ? 0
        : sum(mine, (i) =>
            i.l.credit && i.owners.some((o) => o !== p.id && down.has(o))
              ? Math.round(i.base * CONTAGION)
              : 0,
          ),
      collected: sum(due, (c) =>
        c.supplierId === p.id && !down.has(c.buyerId) ? c.amount : 0,
      ),
    };
    const gap = a.due + a.prepay + a.fixed + a.loss - a.cash - a.collected;
    const bridge = Math.min(Math.max(0, gap), borrowLimitOf(p, s));
    return {
      ...a,
      bridge,
      short: Math.max(0, gap - bridge),
      failed: false,
      income: 0,
    };
  };

  /** 倒れた会社のうち、この会社にいちばん大きな損をさせた相手。 */
  const culprit = (id: string): string | null => {
    let best: string | null = null;
    let max = 0;
    for (const f of failures) {
      const hurt =
        sum(due, (c) =>
          c.supplierId === id && c.buyerId === f.playerId ? c.amount : 0,
        ) +
        sum(info, (i) =>
          i.l.credit && i.owners.includes(id) && i.owners.includes(f.playerId)
            ? i.base * CONTAGION
            : 0,
        );
      if (hurt > max) {
        max = hurt;
        best = f.playerId;
      }
    }
    return best;
  };

  for (;;) {
    // 同じ波で倒れる会社は、足りない額の大きい順に並べる
    const wave = live
      .filter((p) => !down.has(p.id))
      .map(account)
      .filter((a) => a.short > 0)
      .sort((x, y) => y.short - x.short);
    if (wave.length === 0) break;
    const blamed = wave.map((a) => culprit(a.playerId));
    wave.forEach((a, k) => {
      down.add(a.playerId);
      failures.push({
        playerId: a.playerId,
        by: blamed[k],
        out: !!s.players.find((p) => p.id === a.playerId)?.revived,
        cut: info
          .filter((i) => i.owners.includes(a.playerId))
          .map((i) => i.l.id),
      });
    });
  }

  const cut = new Set(failures.flatMap((f) => f.cut));
  const nets = netsOf(
    s.lines.filter((l) => !cut.has(l.id)),
    s.branches,
  ).map((n): ClosingNet => {
    const income = payoutOf(n, s);
    return {
      lineIds: n.lines.map((l) => l.id),
      owners: n.owners,
      mult: n.mult,
      income,
      total: sum(Object.values(income), (v) => v),
    };
  });
  const accounts = live.map((p) => {
    const a = account(p);
    return down.has(p.id)
      ? { ...a, failed: true, bridge: 0 }
      : { ...a, income: sum(nets, (n) => n.income[p.id] ?? 0) };
  });
  return { turn, accounts, failures, nets };
}

/** 再建した会社の元手。 */
export const REVIVE_CASH = 3_000_000;

/** 倒産で消えるもの。 */
const CLEAN = { debt: 0, saas: false, insured: false, boosted: false };

/** 集金日の結果を盤面に反映する。 */
export function applyClosing(
  s: DominoState,
  r: ClosingReport,
): Pick<DominoState, 'players' | 'branches' | 'credits' | 'lines'> {
  const down = new Map(r.failures.map((f) => [f.playerId, f]));
  const players = s.players.map((p) => {
    const f = down.get(p.id);
    if (f)
      return f.out
        ? { ...p, ...CLEAN, bankrupt: true, cash: 0 }
        : { ...p, ...CLEAN, revived: true, cash: REVIVE_CASH };
    const a = r.accounts.find((x) => x.playerId === p.id);
    if (!a) return p;
    const paid = a.due + a.prepay + a.fixed + a.loss;
    return {
      ...p,
      insured: false,
      boosted: false,
      cash: a.cash + a.collected + a.bridge - paid + a.income,
      debt: p.debt + a.bridge,
      borrowed: p.borrowed || a.bridge > 0,
    };
  });
  const branches = Object.fromEntries(
    Object.entries(s.branches).filter(([, b]) => !down.has(b.ownerId)),
  );
  return {
    players,
    branches,
    credits: s.credits.filter(
      (c) =>
        c.dueTurn > r.turn && !down.has(c.buyerId) && !down.has(c.supplierId),
    ),
    lines: s.lines.filter((l) => branches[l.a] && branches[l.b]),
  };
}

/** 新しく張れる線の候補。 */
export type LinkOption = {
  a: string;
  b: string;
  /** 相手の会社（自社どうしなら null）と、その信用。 */
  partnerId: string | null;
  rating: string | null;
  mixed: boolean;
  /** 集金日ごとに増えるもうけ（先払いを引いた額）。 */
  creditGain: number;
  cashGain: number;
  prepay: number;
  /** 掛けにして相手が倒産したときの損。 */
  risk: number;
};

/** at を渡すと、その駅の店から出る線だけを探す。 */
export function linkOptions(
  now: DominoState,
  id: string,
  max: number,
  at?: string,
): LinkOption[] {
  // 倍増伝票は次の 1 回だけなので、「集金日ごとの見込み」には入れない
  const s: DominoState = {
    ...now,
    players: now.players.map((p) => ({ ...p, boosted: false })),
  };
  const free = (c: string) =>
    linesAt(s.lines, c).length < portsOf(s.branches[c].level);
  const shops = Object.keys(s.branches).filter(free);
  const mine = shops.filter((c) => s.branches[c].ownerId === id);
  const seen = new Set(s.lines.map((l) => [l.a, l.b].sort().join()));
  const pairs: { a: string; b: string; base: number; inter: boolean }[] = [];
  for (const a of mine)
    for (const b of shops) {
      if (a === b || (at && a !== at && b !== at)) continue;
      const key = [a, b].sort().join();
      if (seen.has(key) || graphDistance(a, b) > LINK_RANGE) continue;
      seen.add(key);
      pairs.push({
        a,
        b,
        base: lineBase({ a, b }, s),
        inter: s.branches[b].ownerId !== id,
      });
    }
  pairs.sort((x, y) => y.base - x.base);
  // 自社どうしと他社相手を、どちらも候補に残す
  const short = [
    ...pairs.filter((p) => p.inter).slice(0, 5),
    ...pairs.filter((p) => !p.inter).slice(0, 5),
  ];
  const before = lineProfit(s, id);
  const gain = (a: string, b: string, credit: boolean) =>
    lineProfit({ ...s, lines: [...s.lines, { id: 'new', a, b, credit }] }, id) -
    before;
  const options = short
    .map(({ a, b, base, inter }): LinkOption => {
      const partner = inter
        ? s.players.find((p) => p.id === s.branches[b].ownerId)
        : undefined;
      return {
        a,
        b,
        partnerId: partner?.id ?? null,
        rating: partner
          ? ratingOf(capitalRatioOf(partner, s), partner.bankrupt)
          : null,
        mixed: CITY_BY_ID[a]?.type !== CITY_BY_ID[b]?.type,
        creditGain: gain(a, b, true),
        cashGain: gain(a, b, false),
        prepay: Math.round(base * CREDIT_PREPAY),
        risk: partner ? Math.round(base * CONTAGION) : 0,
      };
    })
    .sort((x, y) => y.creditGain - x.creditGain);
  const top = options.slice(0, max);
  const missing = options.find(
    (o) => !top.some((t) => !t.partnerId === !o.partnerId),
  );
  if (missing && top.length === max) top[max - 1] = missing;
  return top;
}
