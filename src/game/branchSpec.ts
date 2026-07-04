import type { BranchSpec } from './types';

/**
 * 拠点（店舗）レベル表。中小企業の社長が全国に出店し、店舗を育てて会社を
 * 大きくしていく成長段階。金額は円。
 * fee は他社の社長が立ち寄ったときに発生する「取引額（仕入れ・利用代金）」。
 *
 * v0.5 バランス（30ターン制）：
 *   - 限界回収期間はレベルが上がるほど長い（Lv1 ≈ 6T → Lv5 ≈ 14T）。
 *     序盤の新規出店と、育った街への集中強化のどちらも正解になり得る。
 *   - fee は「目的地レースで他社の回廊を通る」緊張の源。中盤以降の現金を
 *     直撃し、払えなければ買掛金（→連鎖倒産の網）になる。
 *
 * | Lv | 名称       | 出店/強化費 | 取引額  | 収益/T |
 * |----|-----------|-----------|--------|-------|
 * | 1  | 個人商店   | 50万      | 10万   | 6万   |
 * | 2  | 店舗       | 150万     | 40万   | 18万  |
 * | 3  | 主力店舗   | 400万     | 150万  | 45万  |
 * | 4  | 地域支社   | 900万     | 350万  | 100万 |
 * | 5  | 本社       | 1,800万   | 800万  | 200万 |
 */
export const BRANCH_SPECS: Record<1 | 2 | 3 | 4 | 5, BranchSpec> = {
  1: {
    level: 1,
    name: '個人商店',
    cost: 500_000,
    fee: 100_000,
    revenue: 60_000,
  },
  2: {
    level: 2,
    name: '店舗',
    cost: 1_500_000,
    fee: 400_000,
    revenue: 180_000,
  },
  3: {
    level: 3,
    name: '主力店舗',
    cost: 4_000_000,
    fee: 1_500_000,
    revenue: 450_000,
  },
  4: {
    level: 4,
    name: '地域支社',
    cost: 9_000_000,
    fee: 3_500_000,
    revenue: 1_000_000,
  },
  5: {
    level: 5,
    name: '本社',
    cost: 18_000_000,
    fee: 8_000_000,
    revenue: 2_000_000,
  },
};

export const MAX_BRANCH_LEVEL = 5 as const;

/** レベル 1..level までの累計投資額（簿価）。時価評価は gameStore が行う。 */
export function branchValue(level: 1 | 2 | 3 | 4 | 5): number {
  let sum = 0;
  for (let l = 1 as 1 | 2 | 3 | 4 | 5; l <= level; l++) {
    sum += BRANCH_SPECS[l].cost;
  }
  return sum;
}

/** 現在 level から次レベルへ強化する費用（level=5 は不可で 0）。 */
export function upgradeCost(level: 1 | 2 | 3 | 4 | 5): number {
  if (level >= MAX_BRANCH_LEVEL) return 0;
  return BRANCH_SPECS[(level + 1) as 2 | 3 | 4 | 5].cost;
}
