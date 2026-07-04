import type { CityType } from './types';

/**
 * ゲーム設計書 6-1 イベントカード。
 * チャンス（好）/ ハプニング（悪）/ 地域経済（地域連動）の 3 種。
 *
 * 効果は確定的に適用できるよう、タグ付きの EventEffect で表現する：
 *   - cash        : カードを引いたプレイヤーの現金を増減
 *   - economy     : 景気レベルを増減（クランプ）
 *   - cityDevelop : 指定産業タイプの都市の地域育成段数を増減（収益に波及）
 */

export type EventCategory = 'chance' | 'happening' | 'regional';

export type EventEffect =
  | { kind: 'cash'; amount: number }
  | { kind: 'economy'; delta: number }
  | { kind: 'cityDevelop'; cityType: CityType; delta: number };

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
    title: '日銀が金利を引き下げ',
    description: '金融緩和で景気が上向く（景気+1）',
    effect: { kind: 'economy', delta: 1 },
  },
  {
    id: 'local-grant',
    category: 'chance',
    title: '地方創生補助金',
    description: '補助金を獲得（+500万）',
    effect: { kind: 'cash', amount: 5_000_000 },
  },
  {
    id: 'fintech',
    category: 'chance',
    title: 'フィンテック提携',
    description: '提携ボーナスを獲得（+300万）',
    effect: { kind: 'cash', amount: 3_000_000 },
  },
  {
    id: 'mna',
    category: 'chance',
    title: 'M&A成功',
    description: '買収益を獲得（+400万）',
    effect: { kind: 'cash', amount: 4_000_000 },
  },
  // 💀 ハプニング
  {
    id: 'fraud',
    category: 'happening',
    title: '不正融資発覚',
    description: '制裁金を支払う（-300万）',
    effect: { kind: 'cash', amount: -3_000_000 },
  },
  {
    id: 'bankrun',
    category: 'happening',
    title: '取り付け騒ぎ',
    description: '信用不安で景気が冷え込む（景気-1）',
    effect: { kind: 'economy', delta: -1 },
  },
  {
    id: 'quake',
    category: 'happening',
    title: '地震・災害',
    description: '復旧費用が発生（-200万）',
    effect: { kind: 'cash', amount: -2_000_000 },
  },
  {
    id: 'negative-rate',
    category: 'happening',
    title: 'マイナス金利導入',
    description: '収益環境が悪化（景気-1）',
    effect: { kind: 'economy', delta: -1 },
  },
  // 🏙️ 地域経済
  {
    id: 'inbound',
    category: 'regional',
    title: 'インバウンド回復',
    description: '観光都市が活況に（観光都市の収益UP）',
    effect: { kind: 'cityDevelop', cityType: 'tourism', delta: 1 },
  },
  {
    id: 'factory-move',
    category: 'regional',
    title: '工場移転',
    description: '工業都市が打撃を受ける（工業都市の収益DOWN）',
    effect: { kind: 'cityDevelop', cityType: 'industrial', delta: -1 },
  },
  {
    id: 'bad-harvest',
    category: 'regional',
    title: '農業不作',
    description: '農業都市が不振に（農業都市の収益DOWN）',
    effect: { kind: 'cityDevelop', cityType: 'agriculture', delta: -1 },
  },
  {
    id: 'migration',
    category: 'regional',
    title: '移住促進キャンペーン',
    description: '過疎地域が活気づく（過疎地域の収益UP）',
    effect: { kind: 'cityDevelop', cityType: 'rural', delta: 1 },
  },
  // 🎴 チャンス（追加）
  {
    id: 'ipo-success',
    category: 'chance',
    title: '配下企業がIPO成功',
    description: 'IPO手数料を獲得（+250万）',
    effect: { kind: 'cash', amount: 2_500_000 },
  },
  {
    id: 'stock-dividend',
    category: 'chance',
    title: '株価上昇で配当増',
    description: '保有株の配当が急増（+350万）',
    effect: { kind: 'cash', amount: 3_500_000 },
  },
  {
    id: 'infrastructure-boom',
    category: 'chance',
    title: 'インフラ整備事業入札成功',
    description: '大型案件を受注（+450万）',
    effect: { kind: 'cash', amount: 4_500_000 },
  },
  {
    id: 'export-expansion',
    category: 'chance',
    title: '為替円安で輸出好調',
    description: '輸出企業向け融資が好況（景気+1）',
    effect: { kind: 'economy', delta: 1 },
  },
  // 💀 ハプニング（追加）
  {
    id: 'cyberattack',
    category: 'happening',
    title: 'サイバー攻撃被害',
    description: 'システム復旧に巨額費用（-400万）',
    effect: { kind: 'cash', amount: -4_000_000 },
  },
  {
    id: 'credit-event',
    category: 'happening',
    title: '大型融資先が経営危機',
    description: '貸し倒れリスク急増で損失計上（-350万）',
    effect: { kind: 'cash', amount: -3_500_000 },
  },
  {
    id: 'recession',
    category: 'happening',
    title: 'リセッション局面突入',
    description: '景気が大きく冷え込む（景気-2）',
    effect: { kind: 'economy', delta: -2 },
  },
  {
    id: 'rate-hike',
    category: 'happening',
    title: '日銀が急速に金利引き上げ',
    description: '金利上昇で企業負債が増加（景気-1）',
    effect: { kind: 'economy', delta: -1 },
  },
  // 🏙️ 地域経済（追加）
  {
    id: 'semiconductor-boom',
    category: 'regional',
    title: '半導体需要が急増',
    description: '工業都市の収益が爆発的に増加（工業都市の収益UP）',
    effect: { kind: 'cityDevelop', cityType: 'industrial', delta: 1 },
  },
  {
    id: 'furusato-tax-boom',
    category: 'regional',
    title: 'ふるさと納税が急増',
    description: '農村地域が資金獲得（過疎地域の収益UP）',
    effect: { kind: 'cityDevelop', cityType: 'rural', delta: 1 },
  },
  {
    id: 'financial-hub',
    category: 'regional',
    title: '金融都市の国際競争力強化',
    description: 'グローバル金融センターとしての地位向上（金融都市の収益UP）',
    effect: { kind: 'cityDevelop', cityType: 'financial', delta: 1 },
  },
  {
    id: 'tourism-downturn',
    category: 'regional',
    title: '観光地の不景気',
    description: 'インバウンド減少で観光都市が苦境に（観光都市の収益DOWN）',
    effect: { kind: 'cityDevelop', cityType: 'tourism', delta: -1 },
  },
  {
    id: 'regional-bank-merger',
    category: 'regional',
    title: '地銀再編による統合',
    description: 'M&Aで金融都市の効率化が進む（金融都市の収益DOWN）',
    effect: { kind: 'cityDevelop', cityType: 'financial', delta: -1 },
  },
  {
    id: 'agriculture-innovation',
    category: 'regional',
    title: 'スマート農業の実用化',
    description: '農業技術革新で農業都市が飛躍（農業都市の収益UP）',
    effect: { kind: 'cityDevelop', cityType: 'agriculture', delta: 1 },
  },
];

/** デッキからランダムに 1 枚引く。 */
export function drawEventCard(): EventCard {
  return EVENT_DECK[Math.floor(Math.random() * EVENT_DECK.length)];
}
