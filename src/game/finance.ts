import type { Branch, CityType, Player, TradeCredit } from './types';
import { BRANCH_SPECS, branchValue, upgradeCost } from './branchSpec';
import { CITY_TYPE_INFO } from './cityType';
import { CITY_BY_ID } from './mapData';

/** 会社の財務を計算する純粋関数。ストアと集金日の計算（domino.ts）が共有する。 */

export type EconomyLevel = 1 | 2 | 3 | 4 | 5;
type Level = Branch['level'];

/** 財務の計算に必要な盤面。GameStore をそのまま渡せる。 */
export type Books = {
  branches: Record<string, Branch>;
  credits: TradeCredit[];
  economy: EconomyLevel;
  develop: Record<string, number>;
};

/** 景気レベルごとの収益倍率（不況 -30% / 普通 / 好況 +30%）。 */
export function economyMultiplier(economy: EconomyLevel): number {
  if (economy <= 2) return 0.7;
  if (economy >= 4) return 1.3;
  return 1.0;
}
export function economyLabel(economy: EconomyLevel): string {
  if (economy <= 2) return 'わるい';
  if (economy >= 4) return 'いい';
  return 'ふつう';
}
export const clampEconomy = (n: number): EconomyLevel =>
  Math.max(1, Math.min(5, n)) as EconomyLevel;

/** 景気レベルごとの店評価倍率（不況で下がり好況で上がる＝買い時/売り時）。 */
export function valuationMultiplier(economy: EconomyLevel): number {
  if (economy <= 2) return 0.85;
  if (economy >= 4) return 1.15;
  return 1.0;
}

/** 店の評価掛目。出店・強化は「現金 → 目減りするリスク資産」への転換になる。 */
const VALUE_RATE = 0.7;
/** 地域育成 1 段ごとの収益ブースト（+25%）。 */
export const DEVELOP_BONUS = 0.25;
/** 地域育成 1 回の費用（店の月次収益に対する倍率）。 */
const DEVELOP_COST_MULT = 2.5;

function landMult(cityId: string): number {
  return CITY_TYPE_INFO[CITY_BY_ID[cityId]?.type ?? 'urban'].buildMult;
}
export function developCostOf(level: Level): number {
  return Math.round(BRANCH_SPECS[level].revenue * DEVELOP_COST_MULT);
}
/** 地価補正を反映した出店費。 */
export function buildCostFor(cityId: string): number {
  return Math.round(BRANCH_SPECS[1].cost * landMult(cityId));
}
/** 地価補正を反映した強化費。 */
export function upgradeCostFor(level: Level, cityId: string): number {
  return Math.round(upgradeCost(level) * landMult(cityId));
}

/** 過疎地域の出店費のうち、補助金で戻りうる割合。時価には入れない。 */
const RURAL_GRANT = 0.4;

/**
 * 1 店の時価。「建てて売る」「育てて売る」だけでもうからないように、どの
 * 分も実際に払った額を上限に数える（育成は Lv1 の費用、過疎は補助金を引く）。
 */
export function marketValueOf(
  cityId: string,
  level: Level,
  economy: EconomyLevel,
  developed = 0,
): number {
  const grant =
    CITY_BY_ID[cityId]?.type === 'rural'
      ? RURAL_GRANT * BRANCH_SPECS[1].cost
      : 0;
  const book =
    (branchValue(level) - grant) * landMult(cityId) +
    Math.max(0, developed) * developCostOf(1);
  return Math.round(book * VALUE_RATE * valuationMultiplier(economy));
}

/** 1 店の月次収益（都市タイプ・景気・地域育成を反映）。 */
export function branchRevenue(
  level: Level,
  economy: EconomyLevel,
  developLevel: number,
  cityType: CityType,
): number {
  return Math.round(
    BRANCH_SPECS[level].revenue *
      CITY_TYPE_INFO[cityType].revenueMult *
      economyMultiplier(economy) *
      (1 + developLevel * DEVELOP_BONUS),
  );
}

/** あとで払うお金（あとで払う約束）の総額。 */
export function payablesOf(credits: TradeCredit[], id: string): number {
  return credits.reduce((s, c) => (c.buyerId === id ? s + c.amount : s), 0);
}
/** あとでもらうお金（あとでもらう約束）の総額。 */
export function receivablesOf(credits: TradeCredit[], id: string): number {
  return credits.reduce((s, c) => (c.supplierId === id ? s + c.amount : s), 0);
}

/** 総資産（自己資本比率の分母）＝ 現金 + 店 + あとでもらうお金。 */
export function grossAssets(p: Player, b: Books): number {
  let equity = 0;
  for (const cid in b.branches)
    if (b.branches[cid].ownerId === p.id)
      equity += marketValueOf(
        cid,
        b.branches[cid].level,
        b.economy,
        b.develop[cid],
      );
  return p.cash + equity + receivablesOf(b.credits, p.id);
}
/** 純資産 ＝ 現金 + 店時価 + あとでもらうお金 − あとで払うお金 − 借金。勝敗はこれで決まる。 */
export function netWorth(p: Player, b: Books): number {
  return grossAssets(p, b) - payablesOf(b.credits, p.id) - p.debt;
}

/** 自己資本比率の危険ライン（8%）。 */
export const CAPITAL_FLOOR = 0.08;

/** 自己資本比率（0〜1）。総資産ゼロなら 1 とみなす。 */
export function capitalRatioOf(p: Player, b: Books): number {
  const gross = grossAssets(p, b);
  if (gross <= 0) return p.bankrupt ? 0 : 1;
  return netWorth(p, b) / gross;
}

/** 自己資本比率から信用信用を返す（倒産は D）。 */
export function ratingOf(ratio: number, bankrupt: boolean): string {
  if (bankrupt) return 'D';
  if (ratio >= 0.6) return 'AAA';
  if (ratio >= 0.45) return 'AA';
  if (ratio >= 0.3) return 'A';
  if (ratio >= CAPITAL_FLOOR) return 'BBB';
  if (ratio >= 0.03) return 'BB';
  if (ratio > 0) return 'B';
  return 'CCC';
}

/** 銀行借金の利息。集金日ごとに払う（信用 BB 以下は高い）。 */
export const LOAN_RATE = 0.03;
export const LOAN_RATE_RISKY = 0.07;
/** 借金・返済額の丸め単位（10万円）。 */
export const LOAN_ROUND = 100_000;
/** 信用ごとの借金限度（総資産に対する比率）。BB 以下は新規に借りられない。 */
const LOAN_LTV: Record<string, number> = {
  AAA: 0.12,
  AA: 0.1,
  A: 0.08,
  BBB: 0.05,
};

export function loanRateOf(p: Player, b: Books): number {
  const rating = ratingOf(capitalRatioOf(p, b), p.bankrupt);
  return LOAN_LTV[rating] != null ? LOAN_RATE : LOAN_RATE_RISKY;
}

/** 追加で借りられる額（10万円単位に切り捨て）。 */
export function borrowLimitOf(p: Player, b: Books): number {
  if (p.bankrupt) return 0;
  const ltv = LOAN_LTV[ratingOf(capitalRatioOf(p, b), p.bankrupt)];
  if (ltv == null) return 0;
  const room =
    Math.floor((grossAssets(p, b) * ltv - p.debt) / LOAN_ROUND) * LOAN_ROUND;
  return Math.max(0, room);
}
