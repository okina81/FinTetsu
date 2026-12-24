import type { CityType } from './types';

/**
 * 都市タイプごとの「常時効果」。マスの色を意味のあるものにするための単一の真実源。
 *   revenueMult : 毎ターン収益の倍率（タイプ補正）。
 *   buildMult   : 出店費・強化費の倍率（地価。店の時価評価にも反映される）。
 *   effect      : プレイヤー向けの一言説明（凡例・ポップアップに表示）。
 *
 * v0.5：buildMult は Lv1 出店費だけでなく強化費にも掛かる（地価の安い街は
 * 育てるのも安い）。時価評価も実際に払った額ベースなので、
 * 「安く建てて満額で資産計上する」錬金術は成立しない。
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
    effect: 'お客さんが多く、よく売れる',
  },
  agriculture: {
    revenueMult: 0.9,
    buildMult: 0.8,
    effect: '店が安い／売上はひかえめ',
  },
  rural: {
    revenueMult: 0.7,
    buildMult: 0.6,
    effect: '店がいちばん安い／応援金がもらえる',
  },
};
