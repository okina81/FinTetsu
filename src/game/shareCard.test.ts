import { describe, it, expect } from 'vitest';
import { bestMult, markOf, shareText } from './shareCard';

const entry = (income: number, paid: number, failed: string[] = []) => ({
  turn: 3,
  income: { p1: income, p2: 500 },
  paid: { p1: paid, p2: 0 },
  mult: { p1: income / 100, p2: 1 },
  failed,
});

describe('結果カード', () => {
  it('集金日の成績を 1 文字で表す', () => {
    expect(markOf(entry(900, 100), 'p1')).toBe('👑');
    expect(markOf(entry(300, 100), 'p1')).toBe('🟩');
    expect(markOf(entry(100, 300), 'p1')).toBe('🟥');
    expect(markOf(entry(0, 0), 'p1')).toBe('⬜');
    expect(markOf(entry(0, 300, ['p1']), 'p1')).toBe('💥');
  });

  it('コピー用の文に、順位・資産・成績・倍率が入る', () => {
    const log = [entry(300, 100), entry(200, 300, ['p1'])];
    expect(bestMult(log, 'p1')).toBe(3);
    const text = shareText({
      title: 'フィン鉄 きょうの決戦 2026/12/24',
      rank: 2,
      assets: 55_000_000,
      won: false,
      log,
      selfId: 'p1',
    });
    expect(text).toContain('2位');
    expect(text).toContain('🟩💥');
    expect(text).toContain('×3.00');
  });
});
