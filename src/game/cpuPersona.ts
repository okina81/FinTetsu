/**
 * CPU プレイヤーのペルソナ（経営スタイル）定義。
 *
 * 各ライバル社に「性格」を与え、行動を機械的でなく企業らしくする。
 * ペルソナは pickMove / decideAction のふるまいをパラメータで駆動する
 * （useCpuController と balanceSim が共有）。名前もペルソナ由来。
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
    saasMinBranches: 2,
  },
  defensive: {
    style: 'defensive',
    cashReserve: 2_500_000,
    upgradeChance: 0.7,
    dxChance: 0.5,
    developChance: 0.4,
    acquireChance: 0.3,
    borrowAppetite: 0.1,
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

export type Difficulty = 'easy' | 'normal' | 'hard';

/**
 * 難易度でペルソナの思考品質を微調整して返す。
 *   - easy   : 乱択が混じり借入を使わない（ゆるい）。
 *   - normal : ペルソナ基準そのまま。
 *   - hard   : 借入・M&A に踏み込み、投資判断も積極（賢い）。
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
      cashReserve: Math.round(base.cashReserve * 0.8),
    };
  }
  return base;
}

/** easy 難易度で移動に乱択を混ぜる確率。 */
export const EASY_RANDOM_MOVE_CHANCE = 0.35;
