import { describe, it, expect } from 'vitest';
import {
  afterMischief,
  FORMS,
  moveAkajin,
  rollMischief,
  sendAkajin,
  type Akajin,
  type AkajinForm,
  type MischiefContext,
  type Morph,
} from './akajin';

const ctx: MischiefContext = {
  cash: 5_000_000,
  netWorth: 50_000_000,
  handSize: 3,
  borrowRoom: 20_000_000,
  cheapest: { cityId: 'otaru', name: '小樽', price: 2_000_000 },
  partners: [
    { id: 'p2', name: 'B社', cash: 9_000_000 },
    { id: 'p3', name: 'C社', cash: 100_000 },
  ],
  far: [{ id: 'naha', name: '那覇' }],
};
/** 決まった順に値を返す乱数。尽きたら最後の値。 */
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[Math.min(i++, v.length - 1)];
};
const as = (form?: Morph, months = 0): Akajin => ({
  holderId: 'p1',
  months,
  form,
});

describe('アカジン', () => {
  it('変身は運しだいだが、悪さを3回したら必ず変身する', () => {
    expect(rollMischief(as(), ctx, seq(0.9)).act).not.toBe('morph');
    expect(rollMischief(as(), ctx, seq(0.1)).act).toBe('morph');
    expect(rollMischief(as(undefined, 3), ctx, seq(0.99)).act).toBe('morph');
  });

  it('6つの姿すべてに化ける。線がなければレンサジンにはならない', () => {
    const forms = (c: MischiefContext) =>
      new Set(
        Array.from(
          { length: 100 },
          (_, i) => rollMischief(as(undefined, 5), c, seq(0, i / 100)).form,
        ),
      );
    expect(forms(ctx).size).toBe(6);
    expect(forms({ ...ctx, partners: [] }).has('chain')).toBe(false);
    expect(forms({ ...ctx, borrowRoom: 0 }).has('revo')).toBe(false);
  });

  it('変身した月は何もとられず、決まった回数で元に戻る', () => {
    const m = rollMischief(as(undefined, 5), ctx, seq(0));
    expect([m.cash, m.debt, m.hits.length, m.to]).toEqual([0, 0, 0, null]);
    let a = afterMischief(as(undefined, 5), m);
    expect(a).toEqual({ holderId: 'p1', months: 0, form: 'big' });
    for (let i = 0; i < FORMS.big.stay; i++)
      a = afterMischief(a, rollMischief(a, ctx, seq(0.9)));
    expect(a).toEqual({ holderId: 'p1', months: 0 });
  });

  it('リボジンの借金は月ごとにふくらみ、借りられる額は超えない', () => {
    const debt = (months: number, c = ctx) =>
      rollMischief(as('revo', months), c, seq(0.5)).debt;
    expect(debt(1)).toBeGreaterThan(debt(0));
    expect(debt(3)).toBeGreaterThan(debt(0) * 3);
    expect(debt(3, { ...ctx, borrowRoom: 300_000 })).toBe(300_000);
  });

  it('レンサジンは、取引先からも手持ちの範囲でうばう', () => {
    const m = rollMischief(as('chain'), ctx, seq(0.5));
    expect(m.cash).toBeLessThan(0);
    expect(m.hits).toEqual([
      { id: 'p2', amount: -m.cash },
      { id: 'p3', amount: 100_000 },
    ]);
  });

  it('バブルジンはもうけさせるが、はじけると損をして元に戻る', () => {
    expect(rollMischief(as('bubble'), ctx, seq(0.9, 0.5)).cash).toBeGreaterThan(
      0,
    );
    const pop = rollMischief(as('bubble', 1), ctx, seq(0, 0.5));
    expect(pop.act).toBe('burst');
    expect(pop.cash).toBeLessThan(0);
    expect(afterMischief(as('bubble', 1), pop).form).toBeUndefined();
  });

  it('トバシジンは遠くの駅へ飛ばし、クロジンはお金をくれる', () => {
    expect(rollMischief(as('tobashi'), ctx, seq(0)).to).toBe('naha');
    expect(rollMischief(as('black'), ctx, seq(0.5)).cash).toBeGreaterThan(0);
  });

  it('どの姿でも、手持ちより多くはうばわない', () => {
    const broke = { ...ctx, cash: 0, borrowRoom: 0, handSize: 0 };
    for (const f of Object.keys(FORMS) as AkajinForm[])
      for (let i = 0; i < 20; i++) {
        const a = as(f === 'normal' ? undefined : f, i % 4);
        const m = rollMischief(a, broke, seq(i / 20, 0.99, i / 20));
        expect(m.cash).toBeGreaterThanOrEqual(0);
        expect(m.debt).toBe(0);
      }
  });

  it('変身した姿のまま移り、福の姿は追いはらうと消える', () => {
    expect(moveAkajin(as('revo', 2), 'p2')).toEqual({
      holderId: 'p2',
      months: 2,
      form: 'revo',
    });
    expect(moveAkajin(as(undefined, 3), 'p2').months).toBe(0);
    expect(sendAkajin(as('black', 1), 'p2')).toEqual({
      holderId: 'p2',
      months: 0,
    });
  });
});
