import type { Difficulty } from './types';

/**
 * CPU プレイヤーのペルソナ（経営スタイル）定義。
 *
 * 各ライバル社に「性格」を与え、行動を機械的でなく企業らしくする。
 * ペルソナは cpu.ts のふるまいをパラメータで駆動する。名前もペルソナ由来。
 *
 *   - 攻撃型（イケイケ商事）：現金バッファ小・強化/M&A/借入に積極。
 *   - 守備型（堅実物産）：バッファ大・自己資本重視・借入を嫌う。
 *   - 中庸（バランス興産）：その中間。
 */
export type CpuStyle = 'aggressive' | 'defensive' | 'balanced';

export type CpuPersona = {
  /** 表示名（プレイヤーカードに出る）。 */
  name: string;
  style: CpuStyle;
  /** 投資後に手元へ残す現金バッファ（円）。小さいほど攻める。 */
  cashReserve: number;
  /** 強化を実行する確率。 */
  upgradeChance: number;
  /** DX 投資を実行する確率。 */
  dxChance: number;
  /** 地域育成を実行する確率。 */
  developChance: number;
  /** M&A（買収）を実行する確率。 */
  acquireChance: number;
  /**
   * 借入への積極度（0=使わない〜1=限度いっぱい踏み込む）。
   * 借入で投資資金を作るかどうかの判断に使う。
   */
  borrowAppetite: number;
  /** 締め日の支払いのうち、投資の前に取り分けておく割合。低いほど危ない。 */
  caution: number;
  /** 線を掛けで張る確率（残りは現金の線）。 */
  creditLove: number;
  /** 攻撃カードを持っているとき、その番に使う確率。 */
  fight: number;
  /** SaaS に加入するのに必要な最低拠点数。 */
  saasMinBranches: number;
};

/** ペルソナ定義（style ごとの基準値）。難易度で微調整される。 */
export const CPU_PERSONAS: Record<CpuStyle, Omit<CpuPersona, 'name'>> = {
  aggressive: {
    style: 'aggressive',
    cashReserve: 200_000,
    upgradeChance: 0.95,
    dxChance: 0.85,
    developChance: 0.7,
    acquireChance: 0.85,
    borrowAppetite: 1,
    caution: 0.45,
    creditLove: 0.95,
    fight: 0.9,
    saasMinBranches: 2,
  },
  defensive: {
    style: 'defensive',
    cashReserve: 1_300_000,
    upgradeChance: 0.85,
    dxChance: 0.5,
    developChance: 0.4,
    acquireChance: 0.3,
    borrowAppetite: 0.3,
    caution: 1,
    creditLove: 0.5,
    fight: 0.4,
    saasMinBranches: 4,
  },
  balanced: {
    style: 'balanced',
    cashReserve: 1_000_000,
    upgradeChance: 0.85,
    dxChance: 0.65,
    developChance: 0.5,
    acquireChance: 0.55,
    borrowAppetite: 0.5,
    caution: 0.9,
    creditLove: 0.65,
    fight: 0.65,
    saasMinBranches: 3,
  },
};

/** ペルソナの表示名（style → 社名）。 */
export const PERSONA_NAMES: Record<CpuStyle, string> = {
  aggressive: 'イケイケ商事',
  defensive: '堅実物産',
  balanced: 'バランス興産',
};

/** CPU の登場順（席順）。人間の次から aggressive → defensive → balanced。 */
export const CPU_STYLE_ORDER: CpuStyle[] = [
  'aggressive',
  'defensive',
  'balanced',
];

/**
 * 難易度でペルソナの思考品質を微調整して返す。
 *   - easy   : 乱択が混じり借入を使わない（ゆるい）。
 *   - normal : ペルソナ基準そのまま。
 *   - hard   : 借入・M&A に踏み込みつつ、締め日の支払いは必ず取り分ける。
 *              危ない取引先を見抜いて線を切り、他社の高い駅も避ける。
 */
export function personaFor(
  style: CpuStyle,
  difficulty: Difficulty,
): CpuPersona {
  const base = { ...CPU_PERSONAS[style], name: PERSONA_NAMES[style] };
  if (difficulty === 'easy') {
    return {
      ...base,
      borrowAppetite: 0, // easy は借入を使わない
      fight: base.fight * 0.5,
      upgradeChance: base.upgradeChance * 0.7,
      dxChance: base.dxChance * 0.6,
      acquireChance: base.acquireChance * 0.5,
      cashReserve: base.cashReserve + 500_000, // より保守的
    };
  }
  if (difficulty === 'hard') {
    return {
      ...base,
      borrowAppetite: Math.min(1, base.borrowAppetite + 0.2),
      upgradeChance: Math.min(1, base.upgradeChance + 0.05),
      dxChance: Math.min(1, base.dxChance + 0.1),
      acquireChance: Math.min(1, base.acquireChance + 0.15),
      cashReserve: Math.round(base.cashReserve * 0.5),
      caution: Math.max(1.05, base.caution),
      creditLove: Math.min(1, base.creditLove + 0.25),
    };
  }
  return base;
}

/** easy 難易度で移動に乱択を混ぜる確率。 */
export const EASY_RANDOM_MOVE_CHANCE = 0.35;
