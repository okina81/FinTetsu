import type { CityType } from './types';

/** 社長の会社カラー（P1〜P4）。3D の列車・拠点と UI の両方で使う。 */
export const PLAYER_COLORS = [
  '#2f86f6', // 青
  '#f0476a', // 赤
  '#2fb457', // 緑
  '#f79a1e', // 橙
] as const;

/** 駅のタイプごとの色（駅のホームと凡例で共通）。 */
export const CITY_TYPE_CSS: Record<CityType, string> = {
  urban: '#2f86f6',
  agriculture: '#2fb457',
  rural: '#f79a1e',
};

export const CITY_TYPE_LABEL: Record<CityType, string> = {
  urban: '都市',
  agriculture: '農業地域',
  rural: '過疎地域',
};
