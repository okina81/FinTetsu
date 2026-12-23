import { describe, it, expect } from 'vitest';
import { dailySeed, rng, today } from './rng';

describe('rng', () => {
  it('同じ種・ターン・席・用途なら、いつも同じ値', () => {
    expect(rng.at(7, 3, 1, 'dice')).toBe(rng.at(7, 3, 1, 'dice'));
    expect(rng.at(7, 3, 1, 'dice')).not.toBe(rng.at(8, 3, 1, 'dice'));
    expect(rng.at(7, 3, 1, 'dice')).not.toBe(rng.at(7, 4, 1, 'dice'));
    expect(rng.at(7, 3, 1, 'dice')).not.toBe(rng.at(7, 3, 1, 'dice', 1));
  });

  it('サイコロの目がかたよらない', () => {
    const count = [0, 0, 0, 0, 0, 0];
    const n = 60_000;
    for (let i = 0; i < n; i++)
      count[Math.floor(rng.at(i % 500, i % 36, i % 4, 'dice', i) * 6)]++;
    for (const c of count) expect(c / n).toBeCloseTo(1 / 6, 1.8);
  });

  it('日替わりの種は日付だけで決まる', () => {
    expect(dailySeed('2026-12-24')).toBe(dailySeed('2026-12-24'));
    expect(dailySeed('2026-12-24')).not.toBe(dailySeed('2026-12-25'));
    expect(today(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
