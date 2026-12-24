import { CITIES } from './mapData';
import { graphDistance } from './pathfind';

/**
 * 目的地レース（ゲームデザイン v0.5）。
 *
 * 常に1つの「目的地」都市が指定され、最初に到着したプレイヤーが
 * 到着ボーナスを受け取る。到着すると次の目的地が抽選される。
 *
 * 狙い：移動に目的を与え、全プレイヤーを同じ回廊に集めることで
 * 「他社店での取引 → あとで払うお金 → 連鎖倒産」の中核メカニクスを発火させる。
 */

/** 目的地に選ばれる都市の人口しきい値（主要駅のみ・約47駅）。 */
const DEST_POP_MIN = 60;
/** 新しい目的地は到着者から最低このホップ数だけ離す（即着き防止）。 */
const DEST_MIN_DIST = 6;
/** 1 年決戦では、数か月で着ける距離までにする。 */
export const SPRINT_MAX_DIST = 18;

/** 到着ボーナス（円）。ゲームが進むほど大きくなり、逆転の芽を残す。 */
export function arrivalBonus(turn: number): number {
  return 2_500_000 + turn * 250_000;
}

/** 目的地候補（主要駅）。 */
const MAJOR_CITIES = CITIES.filter((c) => c.population >= DEST_POP_MIN);

/**
 * 次の目的地を抽選する。到着者の現在地 from から十分離れた主要駅を選ぶ。
 * （条件を満たす駅がない場合のみ、from 以外の主要駅から選ぶ）
 */
export function pickDestination(
  from: string,
  rand: number,
  max = Infinity,
): string {
  const far = MAJOR_CITIES.filter((c) => {
    const d = graphDistance(from, c.id);
    return c.id !== from && d >= DEST_MIN_DIST && d <= max;
  });
  const pool = far.length > 0 ? far : MAJOR_CITIES.filter((c) => c.id !== from);
  return pool[Math.floor(rand * pool.length)].id;
}
