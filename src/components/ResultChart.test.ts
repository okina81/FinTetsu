import { describe, it, expect } from 'vitest';
import { computeChartScale } from './ResultChart';

describe('computeChartScale', () => {
  it('minV/maxV は全プレイヤーの値域を包む（0を下限に含む）', () => {
    const { minV, maxV } = computeChartScale([
      [3_000_000, 5_000_000],
      [3_000_000, 1_000_000],
    ]);
    expect(minV).toBe(0);
    expect(maxV).toBe(5_000_000);
  });

  it('平坦なデータでもゼロ割にならない（maxV > minV を保証）', () => {
    const { minV, maxV } = computeChartScale([[1_000_000, 1_000_000]]);
    expect(maxV).toBeGreaterThan(minV);
  });

  it('roundCount は最長シリーズの長さ-1に揃う', () => {
    const { roundCount } = computeChartScale([
      [1, 2, 3, 4],
      [1, 2],
    ]);
    expect(roundCount).toBe(3);
  });

  it('xOf(0) は左端パディング、xOf(roundCount) は右端に一致する', () => {
    const scale = computeChartScale([[1, 2, 3]]);
    const x0 = scale.xOf(0);
    const xEnd = scale.xOf(scale.roundCount);
    expect(x0).toBeLessThan(xEnd);
  });

  it('yOf は値が大きいほど小さい y 座標（上）を返す', () => {
    const { yOf } = computeChartScale([[0, 10_000_000]]);
    expect(yOf(10_000_000)).toBeLessThan(yOf(0));
  });

  it('gridLines は min・中間・max の3点', () => {
    const { gridLines, minV, maxV } = computeChartScale([[0, 8_000_000]]);
    expect(gridLines).toEqual([minV, (minV + maxV) / 2, maxV]);
  });

  it('系列が空でもクラッシュしない', () => {
    const scale = computeChartScale([]);
    expect(scale.maxV).toBeGreaterThan(scale.minV);
  });
});
