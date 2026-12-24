/**
 * ゲーム設計書 10-3 / 実装設計書 6 に基づくドメイン型。
 */

import type { HandCardId } from './handCards';

export type CityType =
  | 'urban' // 都市（旧: 工業・観光・金融を統合）
  | 'agriculture' // 農業地域
  | 'rural'; // 過疎地域

/** マスの種類。駅以外は止まると自動で効果が出て手番が終わる。 */
export type SquareKind =
  | 'plus'
  | 'minus'
  | 'card'
  | 'airport'
  | 'spa'
  | 'shop'
  | 'lottery';

/** 盤面の 1 マス（駅を含む）。座標は格子（列・行）。 */
export type BoardNode = {
  id: string;
  kind: SquareKind | 'station';
  /** 特別なマスの名前（登別温泉など）。 */
  name?: string;
  col: number;
  row: number;
};

export type City = {
  id: string;
  name: string;
  type: CityType;
  /** 格子座標（x=列, y=行） */
  x: number;
  y: number;
  population: number; // 10-100
  industryIndex: number; // 10-100
  /** 名産（店の店名になる。例：札幌の「みそラーメン」）。 */
  product: string;
  ownerId?: string | null;
  branchLevel?: 0 | 1 | 2 | 3 | 4 | 5;
};

/** 都市間の路線（無向エッジ）。 */
export type Route = {
  from: string;
  to: string;
};

/**
 * 手番のフェーズ。
 *   roll       : サイコロ待ち（カードを 1 枚使える）
 *   move       : 出目が確定し、1 マスずつ移動中
 *   sos        : 集金月に取引先が危ないとき、助けるか切るかを選ぶ
 *   square     : プラス / マイナス / カードマスの二択（選ぶと手番終了）
 *   pay        : 他社の駅での支払い（いま現金 / あとで掛け）
 *   link       : 線を張る相手を選ぶ
 *   arrival    : 目的地に一番乗りした演出中
 *   event      : 駅でイベントカードを引いた（カード演出中）
 *   action     : 駅での行動（出店・強化・銀行など）
 *   mischief   : アカジンの悪さの演出中（閉じると手番終了）
 *   closing    : 集金日（3 か月ごと）の決済ドミノ
 *   settlement : 3 月末の決算発表中
 *   gameover   : ゲーム終了（結果表示）
 */
export type GamePhase =
  | 'sos'
  | 'roll'
  | 'move'
  | 'square'
  | 'pay'
  | 'link'
  | 'arrival'
  | 'event'
  | 'action'
  | 'mischief'
  | 'closing'
  | 'settlement'
  | 'gameover';

export type Player = {
  id: string;
  name: string;
  /** 表示色（プレイヤー1〜4: 青・赤・緑・橙）。CSS 文字列。 */
  color: string;
  /** CPU 操作か。 */
  isCpu: boolean;
  /** 現在地（cityId）。 */
  position: string;
  cash: number;
  debt: number;
  /** 脱落したか（2 度目の倒産）。ターンから外れる。 */
  bankrupt: boolean;
  /** 1 度目の倒産から再建したか。もう 1 度倒れると脱落する。 */
  revived: boolean;
  /** 保険証券：次の集金日、取引先の倒産で損をしない。 */
  insured: boolean;
  /** 倍増伝票：次の集金日、線からの入金が 2 倍。 */
  boosted: boolean;
  /** DX 化レベル（0〜3）。全部の店の売上に永続ブーストがかかる。 */
  dx: number;
  /** 経営支援SaaS（ビジネスマッチング）に加入中か。集金日ごとに会費。 */
  saas: boolean;
  /** 手持ちカード（最大 HAND_MAX 枚）。 */
  cards: HandCardId[];
  /** 休みになる残り手番数（運休カード）。 */
  skip: number;
  /** 一度でも銀行から借りたか / 店を買収した回数（実績の判定用）。 */
  borrowed?: boolean;
  acquired?: number;
  /** 徐行：次のサイコロは 1〜3 しか出ない。 */
  slow?: boolean;
  /** カードで攻撃した回数 / 守った回数（実績の判定用）。 */
  attacks?: number;
  /** 最後に攻撃してきた社長（ライバルの仕返しに使う）。 */
  grudge?: string;
  blocks?: number;
};

/** 問屋。赤マスの手形の相手になる、ゲームの外の会社。 */
export const WHOLESALER = 'wholesaler';

/**
 * 掛け（あとで払う約束）の 1 本。dueTurn の集金日に、buyer が supplier へ
 * 現金で払う。払えなければ buyer は倒産し、supplier は受け取れない。
 */
export type TradeCredit = {
  id: string;
  /** 売り手（代金を受け取る側＝あとでもらうお金を持つ）。問屋なら WHOLESALER。 */
  supplierId: string;
  /** 買い手（代金をあとで払う側＝あとで払うお金を持つ）。 */
  buyerId: string;
  /** 金額（円）。 */
  amount: number;
  /** 支払期日の集金日（ターン）。 */
  dueTurn: number;
};

/** 都市に建つ支店。レベル 1〜5。 */
export type Branch = {
  ownerId: string;
  level: 1 | 2 | 3 | 4 | 5;
};

/** 難易度（CPU の思考品質）。 */
export type Difficulty = 'easy' | 'normal' | 'hard';

/**
 * ゲームセットアップ設定。タイトル画面で選び、startGame へ渡す。
 * reset は直近の config でリスタートする。
 */
export type GameConfig = {
  /** 人間プレイヤーの表示名。 */
  playerName: string;
  /** CPU（ライバル社）の数。 */
  cpuCount: 1 | 2 | 3;
  /** CPU の難易度。 */
  difficulty: Difficulty;
  /** 最大ターン数（この経過で総資産一位が勝利）。 */
  maxTurn: 12 | 36 | 60;
  /** 「きょうの決戦」の日付（YYYY-MM-DD）。その日は全員が同じ条件になる。 */
  daily?: string;
  /** チュートリアル。セーブも戦績も残さない。 */
  lesson?: boolean;
};

/** ゲームログ 1 件（画面の出来事ログ・履歴用）。 */
export type LogEntry = {
  id: number;
  /** その出来事が起きたターン。 */
  turn: number;
  /** 主体プレイヤー id（システムイベントは省略）。 */
  playerId?: string;
  /** 表示テキスト。 */
  text: string;
  /** 分類（アイコン・フィルタ用）。 */
  category:
    | 'move'
    | 'trade'
    | 'build'
    | 'event'
    | 'economy'
    | 'bankrupt'
    | 'loan'
    | 'system';
};

/** 支店レベルごとの諸元（ゲーム設計書 4-2）。 */
export type BranchSpec = {
  level: 1 | 2 | 3 | 4 | 5;
  name: string;
  /** 設立／そのレベルへの強化費用（円）。 */
  cost: number;
  /** 他プレイヤーが止まったときの利用料（円）。 */
  fee: number;
  /** 毎ターンの収益（円）。 */
  revenue: number;
};
