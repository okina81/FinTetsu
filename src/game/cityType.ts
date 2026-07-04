import type { CityType } from './types';

/**
 * 都市タイプごとの「常時効果」。マスの色を意味のあるものにするための単一の真実源。
 *   revenueMult : 毎ターン収益の倍率（タイプ補正）。
 *   buildMult   : 出店費の倍率（過疎地域は安い）。
 *   effect      : プレイヤー向けの一言説明（凡例・ポップアップに表示）。
 *
 * 色は theme.ts の CITY_TYPE_COLOR / CITY_TYPE_CSS と対応する。
 */
export const CITY_TYPE_INFO: Record<
  CityType,
  { revenueMult: number; buildMult: number; effect: string }
> = {
  urban: {
    revenueMult: 1.15,
    buildMult: 1.0,
    effect: '商業が集積し売上が高い街',
  },
  agriculture: {
    revenueMult: 0.95,
    buildMult: 1.0,
    effect: '売上は控えめ／天候に左右',
  },
  rural: {
    revenueMult: 0.85,
    buildMult: 0.6,
    effect: '出店費が安い／伸びしろ大',
  },
};
