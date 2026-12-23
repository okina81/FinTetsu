import type { BranchSpec } from './types';

/**
 * 拠点（店舗）レベル表。金額は円。
 *   cost    : 出店 / 強化費（駅のタイプごとの地価倍率が掛かる）
 *   fee     : 他社の社長が止まったときの取引額（仕入れ・利用代金）
 *   revenue : 月次収益。3 月の決算で SETTLEMENT_MONTHS か月分がまとめて入る
 *
 * 盤面の約 2/3 は駅以外のマスなので、他社駅に止まる機会は 1 ゲーム 7〜9 回と
 * 少ない。そのぶん fee は「現金で払うか、掛けにして締め日に賭けるか」を
 * 迷う重さにしている。revenue は取引線の額のもとにもなる（game/domino.ts）。
 * いじったら balanceSim.test.ts で確認すること。
 */
export const BRANCH_SPECS: Record<1 | 2 | 3 | 4 | 5, BranchSpec> = {
  1: {
    level: 1,
    name: '個人商店',
    cost: 500_000,
    fee: 600_000,
    revenue: 90_000,
  },
  2: {
    level: 2,
    name: '店舗',
    cost: 1_500_000,
    fee: 2_200_000,
    revenue: 270_000,
  },
  3: {
    level: 3,
    name: '主力店舗',
    cost: 4_000_000,
    fee: 6_000_000,
    revenue: 680_000,
  },
  4: {
    level: 4,
    name: '地域支社',
    cost: 9_000_000,
    fee: 13_000_000,
    revenue: 1_500_000,
  },
  5: {
    level: 5,
    name: '本社',
    cost: 18_000_000,
    fee: 28_000_000,
    revenue: 3_000_000,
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
