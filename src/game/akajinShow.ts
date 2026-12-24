import type { MischiefAct } from './akajin';

/** 悪さの芝居の長さ（秒・等速）。盤面・字幕・ライバルの待ち時間がこれに合わせる。 */
export const ACT_TIME: Record<MischiefAct, number> = {
  morph: 4.2,
  waste: 2.1,
  drop: 2,
  sell: 3,
  sleep: 1.9,
  poor: 1.7,
  debt: 2.6,
  chain: 2.6,
  boom: 2.3,
  burst: 2.9,
  fly: 3.1,
  gift: 2.3,
};
/** 変身する瞬間（秒）。 */
export const MORPH_AT = 1.75;
/** ライバルの悪さを読む時間（ミリ秒・等速）。 */
export const ACT_READ = 2200;
/** カードの攻防のカットインを出しておく時間（ミリ秒・等速）。 */
export const DUEL_MS = 3600;
