import { describe, it, expect } from 'vitest';
import {
  applyClosing,
  closeBooks,
  CONTAGION,
  CREDIT_PAYOUT,
  linkOptions,
  lineBase,
  MULT_MAX,
  multOf,
  netsOf,
  portsOf,
  prepayOf,
  type DominoState,
  type Line,
} from './domino';
import type { Branch, Player } from './types';

const player = (id: string, over: Partial<Player> = {}): Player => ({
  id,
  name: id,
  isCpu: id !== 'p1',
  position: 'tokyo',
  color: '#fff',
  cash: 10_000_000,
  debt: 0,
  bankrupt: false,
  revived: false,
  insured: false,
  boosted: false,
  dx: 0,
  saas: false,
  cards: [],
  skip: 0,
  ...over,
});
const shop = (ownerId: string, level: Branch['level'] = 2): Branch => ({
  ownerId,
  level,
});
const line = (a: string, b: string, credit = true): Line => ({
  id: `${a}-${b}`,
  a,
  b,
  credit,
});
const state = (over: Partial<DominoState> = {}): DominoState => ({
  players: ['p1', 'p2', 'p3', 'p4'].map((id) => player(id)),
  branches: {
    osaka: shop('p1'),
    kyoto: shop('p2'),
    nagoya: shop('p3'),
    kobe: shop('p4'),
  },
  lines: [
    line('osaka', 'kyoto'),
    line('kyoto', 'nagoya'),
    line('nagoya', 'kobe'),
  ],
  credits: [],
  economy: 3,
  develop: {},
  ...over,
});
const debt = (buyerId: string, amount: number) => ({
  id: 'C1',
  supplierId: 'wholesaler',
  buyerId,
  amount,
  dueTurn: 3,
});

describe('網と倍率', () => {
  it('つながった線は 1 つの網になり、離れた線は別の網になる', () => {
    const s = state();
    expect(netsOf(s.lines, s.branches)).toHaveLength(1);
    const cut = netsOf([s.lines[0], s.lines[2]], s.branches);
    expect(cut.map((n) => n.owners.length)).toEqual([2, 2]);
  });

  it('線と会社が多いほど倍率が上がり、上限で止まる', () => {
    expect(multOf(1, 1)).toBe(1);
    expect(multOf(2, 1)).toBeGreaterThan(multOf(1, 1));
    expect(multOf(1, 2)).toBeGreaterThan(multOf(2, 1));
    expect(multOf(999, 4)).toBe(MULT_MAX);
  });
});

describe('集金日', () => {
  it('掛けの線は先払いのあと、両端の会社に満額ずつ入る', () => {
    const s = state({ lines: [line('osaka', 'kyoto')] });
    const base = lineBase(s.lines[0], s);
    const r = closeBooks(s, 3);
    const [a, b] = r.accounts;
    const income = Math.round(base * CREDIT_PAYOUT * multOf(1, 2));
    expect(a).toMatchObject({ income, prepay: prepayOf(s.lines[0], base) });
    expect(b.income).toBe(income);
    const after = applyClosing(s, r);
    expect(after.players[0].cash).toBe(10_000_000 - a.prepay + income);
  });

  it('倒産した会社の線が切れて網が割れ、相手は損をかぶる', () => {
    const s = state({ credits: [debt('p3', 90_000_000)] });
    const r = closeBooks(s, 3);
    expect(r.failures.map((f) => f.playerId)).toEqual(['p3']);
    expect(r.failures[0].cut).toEqual(['kyoto-nagoya', 'nagoya-kobe']);
    expect(r.nets.map((n) => n.lineIds)).toEqual([['osaka-kyoto']]);
    const p2 = r.accounts.find((a) => a.playerId === 'p2')!;
    expect(p2.loss).toBe(lineBase(s.lines[1], s) * CONTAGION);
    // 直接つながっていない会社は損をしない
    expect(r.accounts.find((a) => a.playerId === 'p1')!.loss).toBe(0);
  });

  it('損をかぶって払えなくなると、線をつたって倒産が広がる', () => {
    const s = state({ credits: [debt('p4', 90_000_000)] });
    // 借りる余地がなく、ふだんの支払いがぎりぎり足りる会社を並べる
    s.players = s.players.map((p) => ({ ...p, debt: 90_000_000 }));
    for (const a of closeBooks({ ...s, credits: [] }, 3).accounts)
      s.players.find((p) => p.id === a.playerId)!.cash =
        a.prepay + a.fixed + (a.playerId === 'p1' ? 50_000_000 : 0);
    const r = closeBooks(s, 3);
    expect(r.failures.map((f) => [f.playerId, f.by])).toEqual([
      ['p4', null],
      ['p3', 'p4'],
      ['p2', 'p3'],
    ]);
    expect(r.accounts.find((a) => a.playerId === 'p1')!.failed).toBe(false);
  });

  it('現金の線と保険証券は、連鎖の損を止める', () => {
    const cash = state({
      lines: [line('osaka', 'kyoto', false)],
      credits: [debt('p2', 90_000_000)],
    });
    expect(closeBooks(cash, 3).accounts[0].loss).toBe(0);
    const insured = state({ credits: [debt('p2', 90_000_000)] });
    expect(closeBooks(insured, 3).accounts[0].loss).toBeGreaterThan(0);
    insured.players[0].insured = true;
    expect(closeBooks(insured, 3).accounts[0].loss).toBe(0);
  });

  it('倍増伝票で入金が 2 倍になり、集金日が終わると消える', () => {
    const s = state();
    const once = closeBooks(s, 3).accounts[0].income;
    s.players[0].boosted = true;
    const r = closeBooks(s, 3);
    expect(Math.abs(r.accounts[0].income - once * 2)).toBeLessThanOrEqual(1);
    expect(applyClosing(s, r).players[0].boosted).toBe(false);
  });

  it('1 度目の倒産は再建、2 度目は脱落。店と線は失う', () => {
    const s = state({ credits: [debt('p1', 90_000_000)] });
    const first = applyClosing(s, closeBooks(s, 3));
    expect(first.players[0]).toMatchObject({ revived: true, bankrupt: false });
    expect(first.branches.osaka).toBeUndefined();
    expect(first.lines).toHaveLength(2);
    s.players[0].revived = true;
    const again = applyClosing(s, closeBooks(s, 3));
    expect(again.players[0].bankrupt).toBe(true);
  });

  it('お金の合計が合う：会社どうしの支払いでは増えも減りもしない', () => {
    const s = state({
      lines: [],
      credits: [{ ...debt('p1', 3_000_000), supplierId: 'p2' }],
    });
    const after = applyClosing(s, closeBooks(s, 3));
    const total = (ps: Player[]) => ps.reduce((t, p) => t + p.cash, 0);
    expect(total(after.players)).toBe(total(s.players));
  });
});

describe('線の候補', () => {
  it('張ってある線や、口の埋まった店は候補に出ない', () => {
    const s = state({ lines: [line('osaka', 'kyoto')] });
    const options = linkOptions(s, 'p1', 10);
    expect(options.length).toBeGreaterThan(0);
    for (const o of options)
      expect([o.a, o.b].sort()).not.toEqual(['kyoto', 'osaka']);
    // osaka（Lv2）の口は 2 つ。2 本張ると候補がなくなる
    expect(portsOf(2)).toBe(2);
    s.lines.push(line('osaka', 'kobe'));
    expect(linkOptions(s, 'p1', 10)).toEqual([]);
  });

  it('見込みの額は、実際に張ったときの増え方と同じ', () => {
    const s = state({ lines: [line('osaka', 'kyoto')] });
    const o = linkOptions(s, 'p1', 1)[0];
    const profit = (lines: Line[]) => {
      const a = closeBooks({ ...s, lines }, 3).accounts[0];
      return a.income - a.prepay;
    };
    const gain = profit([...s.lines, line(o.a, o.b, true)]) - profit(s.lines);
    expect(Math.abs(gain - o.creditGain)).toBeLessThanOrEqual(2);
  });
});
