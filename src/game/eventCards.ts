import type { CityType } from './types';

/**
 * イベントカード（ゲームデザイン v0.5）。
 * チャンス（好）/ ハプニング（悪）/ 地域経済（地域連動）の 3 種。
 *
 * v0.5：現金の増減は固定額ではなく「純資産に対する割合」を基本にした。
 * 序盤に致命傷にならず、終盤も空気にならない（運の寄与を一定に保つ）。
 *
 * 効果は確定的に適用できるよう、タグ付きの EventEffect で表現する：
 *   - cash        : 固定額の現金増減
 *   - cashPct     : 純資産に比例した現金増減（clamp あり・gameStore で解決）
 *   - economy     : 景気レベルを増減（クランプ）
 *   - cityDevelop : 指定産業タイプの都市の地域育成段数を増減（収益に波及）
 *   - debtRelief  : 引いたプレイヤーのあとで払うお金を ratio 倍にする（リスケ・債権放棄）
 */

export type EventCategory = 'chance' | 'happening' | 'regional';

export type EventEffect =
  | { kind: 'cash'; amount: number }
  | { kind: 'cashPct'; pct: number }
  | { kind: 'economy'; delta: number }
  | { kind: 'cityDevelop'; cityType: CityType; delta: number }
  | { kind: 'debtRelief'; ratio: number };

export type EventCard = {
  id: string;
  category: EventCategory;
  title: string;
  description: string;
  effect: EventEffect;
};

export const EVENT_DECK: EventCard[] = [
  // 🎴 チャンス
  {
    id: 'boj-cut',
    category: 'chance',
    title: '街がにぎわっている',
    description: 'みんながよく買い物をする（景気アップ）',
    effect: { kind: 'economy', delta: 1 },
  },
  {
    id: 'local-grant',
    category: 'chance',
    title: '国からの応援金',
    description: '応援金がもらえる（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: 0.08 },
  },
  {
    id: 'big-deal',
    category: 'chance',
    title: '大きな注文が入った',
    description: 'たくさん売れてもうかる（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: 0.1 },
  },
  {
    id: 'new-client',
    category: 'chance',
    title: '有名な会社がお客さんに',
    description: 'まとめ買いしてくれた（+150万）',
    effect: { kind: 'cash', amount: 1_500_000 },
  },
  {
    id: 'reschedule',
    category: 'chance',
    title: '支払いをまけてもらった',
    description: '「あとで払うお金」が半分になる',
    effect: { kind: 'debtRelief', ratio: 0.5 },
  },
  // 💀 ハプニング
  {
    id: 'recall',
    category: 'happening',
    title: '売った品物に不良品',
    description: 'おわびのお金がかかる（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: -0.08 },
  },
  {
    id: 'cold-consumption',
    category: 'happening',
    title: 'みんなが節約ムード',
    description: 'あまり買い物をしなくなる（景気ダウン）',
    effect: { kind: 'economy', delta: -1 },
  },
  {
    id: 'quake',
    category: 'happening',
    title: '大きな台風',
    description: '店の修理にお金がかかる（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: -0.1 },
  },
  {
    id: 'cost-surge',
    category: 'happening',
    title: '材料が値上がり',
    description: 'もうけがへってしまう（景気ダウン）',
    effect: { kind: 'economy', delta: -1 },
  },
  // 🏙️ 地域経済
  {
    id: 'inbound',
    category: 'regional',
    title: '外国の観光客がいっぱい',
    description: '都市がにぎわう（都市の売上アップ）',
    effect: { kind: 'cityDevelop', cityType: 'urban', delta: 1 },
  },
  {
    id: 'factory-move',
    category: 'regional',
    title: '工場が引っこした',
    description: '都市の人がへった（都市の売上ダウン）',
    effect: { kind: 'cityDevelop', cityType: 'urban', delta: -1 },
  },
  {
    id: 'bad-harvest',
    category: 'regional',
    title: 'お天気が悪くて不作',
    description: '野菜があまりとれない（農業の街の売上ダウン）',
    effect: { kind: 'cityDevelop', cityType: 'agriculture', delta: -1 },
  },
  {
    id: 'sixth-industry',
    category: 'regional',
    title: '農園カフェが大ブーム',
    description: 'とれたての味が大人気（農業の街の売上アップ）',
    effect: { kind: 'cityDevelop', cityType: 'agriculture', delta: 1 },
  },
  {
    id: 'migration',
    category: 'regional',
    title: 'いなか暮らしが人気',
    description: '小さな町に人がふえた（小さな町の売上アップ）',
    effect: { kind: 'cityDevelop', cityType: 'rural', delta: 1 },
  },
  // 🎴 チャンス（追加）
  {
    id: 'ecommerce-success',
    category: 'chance',
    title: 'ネット通販が大人気',
    description: '全国から注文がくる（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: 0.09 },
  },
  {
    id: 'succession-settled',
    category: 'chance',
    title: 'たのもしい新人が入社',
    description: '会社も街も元気になる（景気アップ）',
    effect: { kind: 'economy', delta: 1 },
  },
  {
    id: 'weak-yen-export',
    category: 'chance',
    title: '外国で大ヒット',
    description: '海外でもよく売れる（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: 0.06 },
  },
  {
    id: 'trade-show-success',
    category: 'chance',
    title: 'お祭りの出店で大成功',
    description: '行列ができて大もうけ（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: 0.11 },
  },
  {
    id: 'local-media-feature',
    category: 'chance',
    title: '地元テレビで紹介される',
    description: '評判が上がり、「あとで払うお金」が3割へる',
    effect: { kind: 'debtRelief', ratio: 0.7 },
  },
  // 💀 ハプニング（追加）
  {
    id: 'labor-shortage',
    category: 'happening',
    title: '店員さんが足りない',
    description: '人をふやすのにお金がかかる（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: -0.07 },
  },
  {
    id: 'strong-yen-imports',
    category: 'happening',
    title: '船の荷物がおくれた',
    description: '売る品物がなくて損をした（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: -0.06 },
  },
  {
    id: 'minimum-wage-hike',
    category: 'happening',
    title: '電気代が値上がり',
    description: 'どの店もお金がかかる（景気ダウン）',
    effect: { kind: 'economy', delta: -1 },
  },
  {
    id: 'supplier-price-hike',
    category: 'happening',
    title: '仕入れの値段が上がった',
    description: '品物を買うお金がふえた（会社が大きいほど多い）',
    effect: { kind: 'cashPct', pct: -0.05 },
  },
  {
    id: 'invoice-system-cost',
    category: 'happening',
    title: '新しいレジにてんてこまい',
    description: 'どの店もいそがしくて売れない（景気ダウン）',
    effect: { kind: 'economy', delta: -1 },
  },
  // 🏙️ 地域経済（追加）
  {
    id: 'rural-subsidy-expansion',
    category: 'regional',
    title: '小さな町が大人気',
    description: 'テレビで紹介された（小さな町の売上アップ）',
    effect: { kind: 'cityDevelop', cityType: 'rural', delta: 1 },
  },
  {
    id: 'agriculture-labor-crisis',
    category: 'regional',
    title: '畑の手伝いが足りない',
    description: '野菜が運べない（農業の街の売上ダウン）',
    effect: { kind: 'cityDevelop', cityType: 'agriculture', delta: -1 },
  },
];

/** デッキからランダムに 1 枚引く。 */
export function drawEventCard(rand: number): EventCard {
  return EVENT_DECK[Math.floor(rand * EVENT_DECK.length)];
}
