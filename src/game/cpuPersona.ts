import type { Difficulty } from './types';

/**
 * CPU プレイヤーのペルソナ（経営スタイル）定義。
 *
 * 各ライバル社に「性格」を与え、行動を機械的でなく企業らしくする。
 * ペルソナは cpu.ts のふるまいをパラメータで駆動する。名前もペルソナ由来。
 *
 *   - 攻撃型（イケイケ商事）：現金バッファ小・強化・買収に積極。
 *   - 守備型（堅実物産）：手元のお金を多めに残す。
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
  /** M&A（買収）を実行する確率。 */
  acquireChance: number;
  /** 集金日の支払いのうち、投資の前に取り分けておく割合。低いほど危ない。 */
  caution: number;
  /** 線を掛けで張る確率（残りは現金の線）。 */
  creditLove: number;
  /** 攻撃カードを持っているとき、その番に使う確率。 */
  fight: number;
};

/** ペルソナ定義（style ごとの基準値）。難易度で微調整される。 */
export const CPU_PERSONAS: Record<CpuStyle, Omit<CpuPersona, 'name'>> = {
  aggressive: {
    style: 'aggressive',
    cashReserve: 200_000,
    upgradeChance: 0.95,
    acquireChance: 0.85,
    caution: 0.2,
    creditLove: 0.95,
    fight: 0.9,
  },
  defensive: {
    style: 'defensive',
    cashReserve: 1_300_000,
    upgradeChance: 0.85,
    acquireChance: 0.3,
    caution: 0.6,
    creditLove: 0.5,
    fight: 0.4,
  },
  balanced: {
    style: 'balanced',
    cashReserve: 1_000_000,
    upgradeChance: 0.85,
    acquireChance: 0.55,
    caution: 0.45,
    creditLove: 0.65,
    fight: 0.65,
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
 *   - easy   : 乱択が混じる（ゆるい）。
 *   - normal : ペルソナ基準そのまま。
 *   - hard   : 買収に踏み込みつつ、集金日の支払いは必ず取り分ける。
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
      fight: base.fight * 0.5,
      upgradeChance: base.upgradeChance * 0.7,
      acquireChance: base.acquireChance * 0.5,
      cashReserve: base.cashReserve + 500_000, // より保守的
    };
  }
  if (difficulty === 'hard') {
    return {
      ...base,
      upgradeChance: Math.min(1, base.upgradeChance + 0.05),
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
