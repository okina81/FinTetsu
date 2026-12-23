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
 *   - debtRelief  : 引いたプレイヤーの買掛金を ratio 倍にする（リスケ・債権放棄）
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
    title: '政府の景気対策',
    description: '消費が上向き商機が広がる（景気+1）',
    effect: { kind: 'economy', delta: 1 },
  },
  {
    id: 'local-grant',
    category: 'chance',
    title: 'ものづくり補助金 採択',
    description: '補助金を獲得（純資産の+8%）',
    effect: { kind: 'cashPct', pct: 0.08 },
  },
  {
    id: 'big-deal',
    category: 'chance',
    title: '大口受注を獲得',
    description: '受注益を獲得（純資産の+10%）',
    effect: { kind: 'cashPct', pct: 0.1 },
  },
  {
    id: 'new-client',
    category: 'chance',
    title: '大手企業と取引開始',
    description: '新規取引でまとまった売上（+150万）',
    effect: { kind: 'cash', amount: 1_500_000 },
  },
  {
    id: 'reschedule',
    category: 'chance',
    title: '支払いリスケに成功',
    description: '取引先と交渉成立。買掛金が半分に',
    effect: { kind: 'debtRelief', ratio: 0.5 },
  },
  // 💀 ハプニング
  {
    id: 'recall',
    category: 'happening',
    title: '製品リコール発生',
    description: '回収・賠償費用を支払う（純資産の-8%）',
    effect: { kind: 'cashPct', pct: -0.08 },
  },
  {
    id: 'cold-consumption',
    category: 'happening',
    title: '消費の冷え込み',
    description: '財布のひもが固くなる（景気-1）',
    effect: { kind: 'economy', delta: -1 },
  },
  {
    id: 'quake',
    category: 'happening',
    title: '地震・災害',
    description: '復旧費用が発生（純資産の-10%）',
    effect: { kind: 'cashPct', pct: -0.1 },
  },
  {
    id: 'cost-surge',
    category: 'happening',
    title: '原材料・仕入れ価格の高騰',
    description: 'コスト増で利益が圧迫される（景気-1）',
    effect: { kind: 'economy', delta: -1 },
  },
  // 🏙️ 地域経済
  {
    id: 'inbound',
    category: 'regional',
    title: 'インバウンド回復',
    description: '都市が活況に（都市の売上UP）',
    effect: { kind: 'cityDevelop', cityType: 'urban', delta: 1 },
  },
  {
    id: 'factory-move',
    category: 'regional',
    title: '工場移転',
    description: '都市が打撃を受ける（都市の売上DOWN）',
    effect: { kind: 'cityDevelop', cityType: 'urban', delta: -1 },
  },
  {
    id: 'bad-harvest',
    category: 'regional',
    title: '農業不作',
    description: '農業地域が不振に（農業地域の売上DOWN）',
    effect: { kind: 'cityDevelop', cityType: 'agriculture', delta: -1 },
  },
  {
    id: 'sixth-industry',
    category: 'regional',
    title: '六次産業化ブーム',
    description: '農業地域が活気づく（農業地域の売上UP）',
    effect: { kind: 'cityDevelop', cityType: 'agriculture', delta: 1 },
  },
  {
    id: 'migration',
    category: 'regional',
    title: '移住促進キャンペーン',
    description: '過疎地域が活気づく（過疎地域の売上UP）',
    effect: { kind: 'cityDevelop', cityType: 'rural', delta: 1 },
  },
  // 🎴 チャンス（追加）
  {
    id: 'ecommerce-success',
    category: 'chance',
    title: 'ECサイト好調',
    description: 'オンライン販売が大盛況（純資産の+9%）',
    effect: { kind: 'cashPct', pct: 0.09 },
  },
  {
    id: 'succession-settled',
    category: 'chance',
    title: '後継者が決定',
    description: '跡取りが見つかり業容拡大を検討（景気+1）',
    effect: { kind: 'economy', delta: 1 },
  },
  {
    id: 'weak-yen-export',
    category: 'chance',
    title: '円安で輸出好調',
    description: '為替有利で海外売上増（純資産の+6%）',
    effect: { kind: 'cashPct', pct: 0.06 },
  },
  {
    id: 'trade-show-success',
    category: 'chance',
    title: '業界展示会で大成功',
    description: '見本市で大口注文獲得（純資産の+11%）',
    effect: { kind: 'cashPct', pct: 0.11 },
  },
  {
    id: 'local-media-feature',
    category: 'chance',
    title: '地元テレビで紹介される',
    description: 'メディア露出で信用向上。取引先と交渉（買掛金を30%圧縮）',
    effect: { kind: 'debtRelief', ratio: 0.7 },
  },
  // 💀 ハプニング（追加）
  {
    id: 'labor-shortage',
    category: 'happening',
    title: '人手不足による経営困難',
    description: '求人難で採用コスト増加（純資産の-7%）',
    effect: { kind: 'cashPct', pct: -0.07 },
  },
  {
    id: 'strong-yen-imports',
    category: 'happening',
    title: '円高で輸入企業打撃',
    description: '為替不利でコスト増（純資産の-6%）',
    effect: { kind: 'cashPct', pct: -0.06 },
  },
  {
    id: 'minimum-wage-hike',
    category: 'happening',
    title: '最低賃金の引き上げ',
    description: '人件費増で業界全体が圧迫される（景気-1）',
    effect: { kind: 'economy', delta: -1 },
  },
  {
    id: 'supplier-price-hike',
    category: 'happening',
    title: '取引先の値上げ交渉',
    description: '仕入れ価格が高騰（純資産の-5%）',
    effect: { kind: 'cashPct', pct: -0.05 },
  },
  {
    id: 'invoice-system-cost',
    category: 'happening',
    title: 'インボイス制度対応コスト',
    description: 'システム導入で負担増（景気-1）',
    effect: { kind: 'economy', delta: -1 },
  },
  // 🏙️ 地域経済（追加）
  {
    id: 'rural-subsidy-expansion',
    category: 'regional',
    title: '過疎地域への移住補助拡大',
    description: '地方創生予算が増額（過疎地域の売上UP）',
    effect: { kind: 'cityDevelop', cityType: 'rural', delta: 1 },
  },
  {
    id: 'agriculture-labor-crisis',
    category: 'regional',
    title: '農業での人手不足',
    description: '農業従事者が減少（農業地域の売上DOWN）',
    effect: { kind: 'cityDevelop', cityType: 'agriculture', delta: -1 },
  },
];

/** デッキからランダムに 1 枚引く。 */
export function drawEventCard(rand: number): EventCard {
  return EVENT_DECK[Math.floor(rand * EVENT_DECK.length)];
}
