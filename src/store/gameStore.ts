import { create } from 'zustand';
import type { Branch, GamePhase, TradeCredit, Player } from '@/game/types';
import {
  canStep,
  nextStepToward,
  reachableDestinations,
  type MoveOption,
} from '@/game/pathfind';
import { CITY_BY_ID, CITIES } from '@/game/mapData';
import { PLAYER_COLORS, CITY_TYPE_LABEL } from '@/game/theme';
import { CITY_TYPE_INFO } from '@/game/cityType';
import type { CityType } from '@/game/types';
import {
  BRANCH_SPECS,
  MAX_BRANCH_LEVEL,
  branchValue,
  upgradeCost,
} from '@/game/branchSpec';
import { pickDestination, arrivalBonus } from '@/game/destination';
import { drawEventCard, type EventCard } from '@/game/eventCards';
import { storage } from '@/lib/persist';

/** 到着時にイベントカードを引く確率（取引・目的地到着マスを除く）。 */
const EVENT_CHANCE = 0.35;

/** セーブデータの localStorage キーと、保存する状態のスナップショット型。 */
const SAVE_KEY = 'fintetsu:save:v2';
type SavedGame = {
  turn: number;
  players: Player[];
  currentPlayerIndex: number;
  branches: Record<string, Branch>;
  economy: EconomyLevel;
  develop: Record<string, number>;
  credits: TradeCredit[];
  destination: string | null;
};

/** 買掛金（取引信用）に毎ターンかかる金利相当のコスト（8%）。膨らむと資金繰りを圧迫。 */
const TRADE_CREDIT_RATE = 0.08;
/** 買掛金の自動繰上返済で手元に残す現金バッファ。 */
const REPAY_RESERVE = 500_000;
/** 自己資本比率の危険ライン（8%）。下回ると信用不安・危険水域。 */
export const CAPITAL_FLOOR = 0.08;

let creditSeq = 0;
const nextCreditId = (): string => `C${++creditSeq}`;

/** プレイヤーの買掛金（取引先に後払いで負っている代金）の総額＝負債。 */
function payablesOf(credits: TradeCredit[], id: string): number {
  return credits.reduce((s, c) => (c.buyerId === id ? s + c.amount : s), 0);
}
/** プレイヤーの売掛金（取引先から後払いで受け取る代金）の総額＝資産。 */
function receivablesOf(credits: TradeCredit[], id: string): number {
  return credits.reduce((s, c) => (c.supplierId === id ? s + c.amount : s), 0);
}

/**
 * 拠点の時価評価（v0.5）。投資額（地価補正込み）× 評価掛目 70% × 景気。
 * 出店・強化は「現金 → 目減りするリスク資産」への転換であり、
 * 攻めすぎれば債務超過（純資産マイナス）で倒産し得る。
 */
const VALUE_RATE = 0.7;

/** 景気レベルごとの拠点評価倍率（不況で下がり好況で上がる＝買い時/売り時）。 */
export function valuationMultiplier(economy: EconomyLevel): number {
  if (economy <= 2) return 0.85;
  if (economy >= 4) return 1.15;
  return 1.0;
}

/** 都市の地価倍率（出店・強化・評価すべてに掛かる）。 */
function landMult(cityId: string): number {
  const type = CITY_BY_ID[cityId]?.type ?? 'urban';
  return CITY_TYPE_INFO[type].buildMult;
}

/** 1 拠点の時価（円）。 */
function marketValueOf(
  cityId: string,
  level: 1 | 2 | 3 | 4 | 5,
  economy: EconomyLevel,
): number {
  return Math.round(
    branchValue(level) *
      landMult(cityId) *
      VALUE_RATE *
      valuationMultiplier(economy),
  );
}

/** プレイヤーが保有する拠点（店舗）の時価評価額合計。 */
function branchEquity(
  player: Player,
  branches: Record<string, Branch>,
  economy: EconomyLevel,
): number {
  let v = 0;
  for (const cid in branches) {
    if (branches[cid].ownerId === player.id)
      v += marketValueOf(cid, branches[cid].level, economy);
  }
  return v;
}
/** 純資産 = 現金 + 拠点時価 + 売掛金 − 買掛金。 */
function netWorth(
  player: Player,
  branches: Record<string, Branch>,
  credits: TradeCredit[],
  economy: EconomyLevel,
): number {
  return (
    player.cash +
    branchEquity(player, branches, economy) +
    receivablesOf(credits, player.id) -
    payablesOf(credits, player.id)
  );
}
/** 総資産（自己資本比率の分母）＝純資産 + 買掛金 = 現金 + 拠点 + 売掛金。 */
function grossAssets(
  player: Player,
  branches: Record<string, Branch>,
  credits: TradeCredit[],
  economy: EconomyLevel,
): number {
  return (
    player.cash +
    branchEquity(player, branches, economy) +
    receivablesOf(credits, player.id)
  );
}

/** 自己資本比率（0〜1）。総資産ゼロなら 1 とみなす。 */
export function capitalRatioOf(
  player: Player,
  branches: Record<string, Branch>,
  credits: TradeCredit[],
  economy: EconomyLevel,
): number {
  const gross = grossAssets(player, branches, credits, economy);
  if (gross <= 0) return player.bankrupt ? 0 : 1;
  return netWorth(player, branches, credits, economy) / gross;
}

/** 自己資本比率から信用格付けを返す（倒産は D）。 */
export function ratingOf(ratio: number, bankrupt: boolean): string {
  if (bankrupt) return 'D';
  if (ratio >= 0.6) return 'AAA';
  if (ratio >= 0.45) return 'AA';
  if (ratio >= 0.3) return 'A';
  if (ratio >= CAPITAL_FLOOR) return 'BBB';
  if (ratio >= 0.03) return 'BB';
  if (ratio > 0) return 'B';
  return 'CCC';
}

/** 取引代金のうち即金で払う割合。残りは商慣行として掛け（買掛金）になる。 */
const CASH_SETTLE_RATIO = 0.5;

/** 拠点買収（M&A）のプレミアム倍率。時価に上乗せしないと売り手が応じない想定。 */
const ACQUIRE_PREMIUM = 1.5;

/** 拠点買収（M&A）の価格＝時価 × 買収プレミアム。 */
function acquireCostOf(
  cityId: string,
  level: 1 | 2 | 3 | 4 | 5,
  economy: EconomyLevel,
): number {
  return Math.round(marketValueOf(cityId, level, economy) * ACQUIRE_PREMIUM);
}

/**
 * 買い手 buyer が売り手 supplier の拠点で取引（仕入れ・利用）したときの決済。
 * B2B の商慣行どおり、代金の半分は現金で即払い、残り半分は「掛け」で
 * 後払い＝買掛金になる（supplier は同額の売掛金を持つ）。現金が足りなければ
 * 掛けの比率がさらに増える。返り値の credit が今回生まれた買掛金。
 * この掛け取引のエッジの網が、そのまま「取引先倒産→売掛金焦げ付き」の
 * 連鎖倒産の伝播経路になる。買掛金は余剰現金で自動繰上返済される（endTurn）。
 */
function settleTransaction(
  players: Player[],
  buyerId: string,
  supplierId: string,
  fee: number,
  credits: TradeCredit[],
): { players: Player[]; credits: TradeCredit[]; credit: number } {
  const buyer = players.find((p) => p.id === buyerId);
  const cashDue = Math.round(fee * CASH_SETTLE_RATIO);
  const paidCash = Math.min(cashDue, Math.max(0, buyer?.cash ?? 0));
  const credit = fee - paidCash;
  const players2 = players.map((p) => {
    if (p.id === buyerId) return { ...p, cash: p.cash - paidCash };
    if (p.id === supplierId) return { ...p, cash: p.cash + paidCash };
    return p;
  });
  const credits2 =
    credit > 0
      ? [
          ...credits,
          { id: nextCreditId(), supplierId, buyerId, amount: credit },
        ]
      : credits;
  return { players: players2, credits: credits2, credit };
}

/**
 * 連鎖倒産を不動点まで解決する。
 * 「現金マイナス（資金繰り倒産）」または「純資産マイナス（債務超過）」の会社を倒産させ、
 * その会社に絡む全取引信用を消滅させる。倒産した取引先に売掛金を持っていた会社は
 * その債権（資産）を失うため、それで純資産がマイナスに転じれば次の会社も倒産する＝連鎖。
 */
function resolveDefaults(
  players: Player[],
  branches: Record<string, Branch>,
  credits: TradeCredit[],
  economy: EconomyLevel,
): {
  players: Player[];
  branches: Record<string, Branch>;
  credits: TradeCredit[];
  failed: string[];
} {
  let ps = players;
  let br = branches;
  let cr = credits;
  const failed: string[] = [];

  for (;;) {
    const victim = ps.find(
      (p) => !p.bankrupt && (p.cash < 0 || netWorth(p, br, cr, economy) < 0),
    );
    if (!victim) break;
    failed.push(victim.id);
    // 倒産：手元現金は消し、拠点は失われ（評価額は毀損）、絡む取引信用は消滅。
    ps = ps.map((p) =>
      p.id === victim.id ? { ...p, bankrupt: true, cash: 0 } : p,
    );
    br = Object.fromEntries(
      Object.entries(br).filter(([, b]) => b.ownerId !== victim.id),
    );
    cr = cr.filter(
      (c) => c.supplierId !== victim.id && c.buyerId !== victim.id,
    );
  }
  return { players: ps, branches: br, credits: cr, failed };
}

/**
 * ゲームデザイン v0.5。
 * ゲーム状態（Zustand）と、サイコロ→移動→目的地レース→拠点経済→勝敗のループ。
 *
 * Phaser（PieceLayer）と React（HUD・ボタン・結果表示）は同一のこのストアを
 * 購読する。CPU の自動操作は useCpuController（React 側）が駆動する。
 */

const MAX_TURN = 30;
const START_CASH = 3_000_000;
const VICTORY_ASSETS = 100_000_000; // 特殊勝利：総資産1億円

/** 地域育成 1 段ごとの収益ブースト（+25%）。 */
export const DEVELOP_BONUS = 0.25;
/** 地域育成 1 回の費用は拠点の基本収益に連動（回収 ≈ 10 ターンで一定）。 */
const DEVELOP_COST_MULT = 2.5;
function developCostOf(level: 1 | 2 | 3 | 4 | 5): number {
  return Math.round(BRANCH_SPECS[level].revenue * DEVELOP_COST_MULT);
}

// --- 経営投資レイヤー（補助金 / ビジネスマッチングSaaS / DX化） ---
// 参考：地域金融機関が提供する経営支援SaaS（Big Advance／ココペリ）の座組み。
// SaaS が「マッチング・DX支援・補助金情報」を束ね、DX と補助金を後押しする。

/** DX 化の最大レベル。 */
const DX_MAX = 3;
/** DX 化を 1 段上げる費用（レベル 1→3）。 */
const DX_COSTS: Record<1 | 2 | 3, number> = {
  1: 3_000_000,
  2: 5_000_000,
  3: 8_000_000,
};
/** DX 化 1 段ごとの全拠点売上ブースト（+10%）。拠点数が多いほど効く。 */
const DX_BONUS = 0.1;

/** 経営支援SaaS の毎ターン固定費（サブスク料・20万）。資金繰りを圧迫する。 */
const SAAS_FEE = 200_000;
/** SaaS 加入中、自社拠点に止まられたときの取引額（収入）の倍率（マッチング上乗せ）。 */
const SAAS_MATCH_MULT = 1.25;
/** SaaS 加入中、買掛金にかかる金利相当コストの割引率（与信・資金繰り支援で半減）。 */
const SAAS_CREDIT_DISCOUNT = 0.5;

/** 補助金の還元率（投資額に対して戻る割合）。SaaS 加入中は手厚い。 */
const SUBSIDY_RATE = 0.3;
const SUBSIDY_RATE_SAAS = 0.4;

/** DX 投資・過疎地域出店に対する補助金額（SaaS 加入なら還元率UP）。 */
function subsidyFor(cost: number, saas: boolean): number {
  return Math.round(cost * (saas ? SUBSIDY_RATE_SAAS : SUBSIDY_RATE));
}
/** DX レベルに応じた全拠点売上の倍率。 */
function dxMultiplier(dx: number): number {
  return 1 + dx * DX_BONUS;
}
/** 次の DX レベルへの費用（最大なら 0）。 */
function dxCostOf(dx: number): number {
  if (dx >= DX_MAX) return 0;
  return DX_COSTS[(dx + 1) as 1 | 2 | 3];
}

export type EconomyLevel = 1 | 2 | 3 | 4 | 5;

/** 景気レベルごとの収益倍率（不況 -30% / 普通 / 好況 +30%）。 */
export function economyMultiplier(economy: EconomyLevel): number {
  if (economy <= 2) return 0.7;
  if (economy >= 4) return 1.3;
  return 1.0;
}

export function economyLabel(economy: EconomyLevel): string {
  if (economy <= 2) return '不況';
  if (economy >= 4) return '好況';
  return '普通';
}

const clampEconomy = (n: number): EconomyLevel =>
  Math.max(1, Math.min(5, n)) as EconomyLevel;

/** イベントカード cashPct の最小・最大振れ幅（円）。 */
const EVENT_CASH_MIN = 500_000;
const EVENT_CASH_MAX = 10_000_000;

/** 全プレイヤー共通のスタート駅。目的地レースは公平な同一地点から始める。 */
const START_CITY = 'tokyo';

/** プレイヤー初期配置（人間1 + CPU3）。目的地レースのため全員同じ駅から。 */
const PLAYER_SEED: Array<Pick<Player, 'id' | 'name' | 'isCpu' | 'position'>> = [
  { id: 'p1', name: 'あなた', isCpu: false, position: START_CITY },
  { id: 'p2', name: 'ライバル社A', isCpu: true, position: START_CITY },
  { id: 'p3', name: 'ライバル社B', isCpu: true, position: START_CITY },
  { id: 'p4', name: 'ライバル社C', isCpu: true, position: START_CITY },
];

function makePlayers(): Player[] {
  return PLAYER_SEED.map((seed, i) => ({
    ...seed,
    color: PLAYER_COLORS[i],
    cash: START_CASH,
    debt: 0,
    bankrupt: false,
    dx: 0,
    saas: false,
  }));
}

/**
 * プレイヤーの総資産（純資産）= 現金 + 拠点時価 + 売掛金 − 買掛金。
 */
function assetsOf(
  player: Player,
  branches: Record<string, Branch>,
  credits: TradeCredit[],
  economy: EconomyLevel,
): number {
  return netWorth(player, branches, credits, economy);
}

/**
 * 1 拠点のターン収益（都市タイプ・景気・地域育成を反映）。
 * 収益 = 基本収益 × タイプ倍率 × 景気倍率 × (1 + 育成段数 × ボーナス)。
 */
function branchRevenue(
  level: 1 | 2 | 3 | 4 | 5,
  economy: EconomyLevel,
  developLevel: number,
  cityType: CityType,
): number {
  const base = BRANCH_SPECS[level].revenue;
  const mult =
    CITY_TYPE_INFO[cityType].revenueMult *
    economyMultiplier(economy) *
    (1 + developLevel * DEVELOP_BONUS);
  return Math.round(base * mult);
}

/** 地価補正を反映した出店費。 */
function buildCostFor(cityId: string): number {
  return Math.round(BRANCH_SPECS[1].cost * landMult(cityId));
}

/** 地価補正を反映した強化費。 */
function upgradeCostFor(level: 1 | 2 | 3 | 4 | 5, cityId: string): number {
  return Math.round(upgradeCost(level) * landMult(cityId));
}

export type GameStore = {
  turn: number;
  phase: GamePhase;
  dice: number | null;
  players: Player[];
  currentPlayerIndex: number;
  /** move フェーズ：残り歩数。 */
  stepsRemaining: number;
  /** move フェーズ：今ターンに踏んだ経路（[出発駅, ...]）。stepBack 用。 */
  movePath: string[];
  /** アニメーション待ちの移動キュー（次に踏む駅 id 列）。 */
  pendingSteps: string[];
  /** 到達可能マスのハイライト表示（トグル・既定 OFF）。 */
  highlightOn: boolean;
  /** おまかせ長押し中の早送りフラグ（アニメ速度アップ）。 */
  fastForward: boolean;
  /** 都市 id -> 拠点。未出店は未登録。 */
  branches: Record<string, Branch>;
  /** 景気レベル（1 不況 〜 5 好況）。収益と拠点評価に影響。 */
  economy: EconomyLevel;
  /** 都市 id -> 地域育成（産業育成）の段数。収益ブースト。 */
  develop: Record<string, number>;
  /** 取引信用（売掛/買掛）の一覧（売り手→買い手のエッジ＝連鎖倒産の経路）。 */
  credits: TradeCredit[];
  /** 目的地レースの現在の目的地（cityId）。一番乗りでボーナス。 */
  destination: string | null;
  /** 到着時に引いたイベントカード（演出中のみ非 null）。 */
  activeCard: EventCard | null;
  /** 直近の出来事（ステータス表示用）。 */
  message: string;
  /** ゲーム終了時の勝者 id。 */
  winnerId: string | null;
  /** タイトル画面を抜けてゲームを開始したか。 */
  started: boolean;
  /** 情報ポップアップで表示中の都市 id。 */
  inspectCityId: string | null;
  /** マップ上でマウスホバー中の都市 id（経路プレビューの強調に使う）。 */
  hoverCityId: string | null;

  // --- アクション ---
  startGame: () => void;
  /** 都市情報ポップアップを開く / 閉じる。 */
  inspectCity: (cityId: string | null) => void;
  /** マップのホバー都市を設定（GameScene から）。 */
  setHoverCity: (cityId: string | null) => void;
  rollDice: () => void;
  /** 手動移動：隣接駅へ 1 歩キューする。 */
  moveStep: (cityId: string) => void;
  /** おまかせ：目的地への最短経路の次の 1 歩をキューする。 */
  autoStep: () => void;
  /** ハイライト選択・CPU：残り歩数ちょうどの経路をまとめてキューする。 */
  moveAlongPath: (path: string[]) => void;
  /** PieceLayer がアニメ完了ごとに呼ぶ：キュー先頭の 1 歩を確定する。 */
  commitStep: () => void;
  /** 1 マス戻る（同一ターン内のみ）。 */
  stepBack: () => void;
  setHighlightOn: (on: boolean) => void;
  setFastForward: (on: boolean) => void;
  buildBranch: () => void;
  upgradeBranch: () => void;
  /** 自社拠点を時価で売却して現金化する（資金繰りの逃げ道／好況の売り抜け）。 */
  sellBranch: (cityId: string) => void;
  /** 現在地の他社拠点を時価×プレミアムで買収する（M&A）。 */
  acquireBranch: () => void;
  /** 現在地の自社拠点で地域育成（産業育成）を行う。 */
  developCity: () => void;
  /** DX 化に投資して全拠点の売上を底上げする（補助金が一部戻る）。 */
  investDX: () => void;
  /** 経営支援SaaS（ビジネスマッチング）の加入 / 解約を切り替える。 */
  toggleSaas: () => void;
  /** 引いたイベントカードの効果を適用し、行動フェーズへ進む。 */
  applyEventCard: () => void;
  endTurn: () => void;
  reset: () => void;

  // --- セーブ / ロード（中断再開） ---
  /** 現在の局面を localStorage に保存する。 */
  saveGame: () => void;
  /** 保存した局面を読み込んで再開する（無ければ false）。 */
  loadGame: () => boolean;
  /** セーブデータの有無。 */
  hasSavedGame: () => boolean;
  /** セーブデータを削除する。 */
  clearSavedGame: () => void;

  // --- セレクタ ---
  currentPlayer: () => Player;
  totalAssets: (playerId: string) => number;
  /** プレイヤーの買掛金（取引信用の負債）の総額。 */
  payableOf: (playerId: string) => number;
  /** 拠点の現在の時価（売却額）。未出店なら 0。 */
  branchMarketValue: (cityId: string) => number;
  /** プレイヤーの自己資本比率（0〜1）と信用格付け。 */
  capital: (playerId: string) => { ratio: number; rating: string };
  /** move フェーズ：残り歩数ちょうどで到達できる移動先（ハイライト用）。 */
  reachableNow: () => MoveOption[];
  /** 現在地で人間が取れる行動（build / upgrade / develop / DX / SaaS / 買収 可否）。 */
  actionAt: (playerId: string) => {
    canBuild: boolean;
    canUpgrade: boolean;
    canDevelop: boolean;
    canInvestDX: boolean;
    buildCost: number;
    upgradeCost: number;
    developCost: number;
    dxLevel: number;
    dxCost: number;
    saas: boolean;
    saasFee: number;
    /** 現在地の他社拠点を買収できるか（自社拠点・現金不足・拠点なしは不可）。 */
    canAcquire: boolean;
    /** 買収費用（時価 × プレミアム）。買収不可なら 0。 */
    acquireCost: number;
  };
};

/** move フェーズ中に直前にいた駅（引き返し禁止の対象）。 */
function cameFromOf(movePath: string[], pendingSteps: string[]): string | null {
  const full = [...movePath, ...pendingSteps];
  return full.length >= 2 ? full[full.length - 2] : null;
}

export const useGameStore = create<GameStore>((set, get) => ({
  turn: 1,
  phase: 'roll',
  dice: null,
  players: makePlayers(),
  currentPlayerIndex: 0,
  stepsRemaining: 0,
  movePath: [],
  pendingSteps: [],
  highlightOn: false,
  fastForward: false,
  branches: {},
  economy: 3,
  develop: {},
  credits: [],
  destination: null,
  activeCard: null,
  message: 'サイコロを振って移動しよう',
  winnerId: null,
  started: false,
  inspectCityId: null,
  hoverCityId: null,

  startGame: () => {
    const dest = pickDestination(START_CITY);
    set({
      started: true,
      destination: dest,
      message: `🎯 最初の目的地は ${CITY_BY_ID[dest]?.name}！ サイコロを振って移動しよう`,
    });
  },

  inspectCity: (cityId) => set({ inspectCityId: cityId }),

  setHoverCity: (cityId) => {
    if (get().hoverCityId !== cityId) set({ hoverCityId: cityId });
  },

  rollDice: () => {
    const { phase, players, currentPlayerIndex } = get();
    if (phase !== 'roll') return;
    const roll = 1 + Math.floor(Math.random() * 6);
    const me = players[currentPlayerIndex];
    set({
      dice: roll,
      stepsRemaining: roll,
      movePath: [me.position],
      pendingSteps: [],
      phase: 'move',
      inspectCityId: null,
      message: `${me.name}：${roll} が出た！${roll} マス進もう`,
    });
  },

  moveStep: (cityId) => {
    const { phase, movePath, pendingSteps, stepsRemaining } = get();
    if (phase !== 'move') return;
    if (pendingSteps.length >= stepsRemaining) return; // 出目以上は積めない
    const queued = [...movePath, ...pendingSteps];
    const from = queued[queued.length - 1];
    if (!canStep(from, cityId, cameFromOf(movePath, pendingSteps))) return;
    set({ pendingSteps: [...pendingSteps, cityId] });
  },

  autoStep: () => {
    const { phase, destination, movePath, pendingSteps, stepsRemaining } =
      get();
    if (phase !== 'move' || !destination) return;
    if (pendingSteps.length >= stepsRemaining) return;
    const queued = [...movePath, ...pendingSteps];
    const from = queued[queued.length - 1];
    const next = nextStepToward(
      from,
      destination,
      cameFromOf(movePath, pendingSteps),
    );
    if (next) set({ pendingSteps: [...pendingSteps, next] });
  },

  moveAlongPath: (path) => {
    const { phase, stepsRemaining, movePath, pendingSteps } = get();
    if (phase !== 'move' || pendingSteps.length > 0) return;
    // path は現在地を含まない「次に踏む駅」の列。残り歩数ちょうどのみ許可。
    if (path.length !== stepsRemaining) return;
    let from = movePath[movePath.length - 1];
    let prev = cameFromOf(movePath, []);
    for (const cityId of path) {
      if (!canStep(from, cityId, prev)) return;
      prev = from;
      from = cityId;
    }
    set({ pendingSteps: path });
  },

  commitStep: () => {
    const {
      phase,
      pendingSteps,
      players,
      currentPlayerIndex,
      movePath,
      stepsRemaining,
    } = get();
    if (phase !== 'move' || pendingSteps.length === 0) return;
    const [next, ...rest] = pendingSteps;
    const players2 = players.map((p, i) =>
      i === currentPlayerIndex ? { ...p, position: next } : p,
    );
    const remaining = stepsRemaining - 1;
    set({
      players: players2,
      movePath: [...movePath, next],
      pendingSteps: rest,
      stepsRemaining: remaining,
    });
    if (remaining === 0) arrive(set, get);
  },

  stepBack: () => {
    const { phase, pendingSteps, movePath, players, currentPlayerIndex } =
      get();
    if (phase !== 'move' || pendingSteps.length > 0) return;
    if (movePath.length < 2) return; // このターンまだ動いていない
    const nextPath = movePath.slice(0, -1);
    const back = nextPath[nextPath.length - 1];
    set((s) => ({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, position: back } : p,
      ),
      movePath: nextPath,
      stepsRemaining: s.stepsRemaining + 1,
      message: `1 マス戻った（残り ${s.stepsRemaining + 1} 歩）`,
    }));
  },

  setHighlightOn: (on) => set({ highlightOn: on }),
  setFastForward: (on) => set({ fastForward: on }),

  applyEventCard: () => {
    const {
      phase,
      activeCard,
      players,
      currentPlayerIndex,
      economy,
      develop,
      branches,
      credits,
    } = get();
    if (phase !== 'event' || !activeCard) return;
    const me = players[currentPlayerIndex];
    const effect = activeCard.effect;

    let players2 = players;
    let credits2 = credits;
    let nextEconomy = economy;
    let nextDevelop = develop;
    let detail = '';

    switch (effect.kind) {
      case 'cash':
        players2 = players.map((p, i) =>
          i === currentPlayerIndex ? { ...p, cash: p.cash + effect.amount } : p,
        );
        detail = `${me.name} の現金 ${effect.amount >= 0 ? '+' : '−'}${formatMan(Math.abs(effect.amount))}`;
        break;
      case 'cashPct': {
        // 純資産に比例（最小50万・最大1,000万にクランプ）
        const nw = netWorth(me, branches, credits, economy);
        const magnitude = Math.min(
          EVENT_CASH_MAX,
          Math.max(EVENT_CASH_MIN, Math.abs(Math.round(nw * effect.pct))),
        );
        const amount = effect.pct >= 0 ? magnitude : -magnitude;
        players2 = players.map((p, i) =>
          i === currentPlayerIndex ? { ...p, cash: p.cash + amount } : p,
        );
        detail = `${me.name} の現金 ${amount >= 0 ? '+' : '−'}${formatMan(Math.abs(amount))}`;
        break;
      }
      case 'debtRelief': {
        const before = payablesOf(credits, me.id);
        credits2 = credits
          .map((c) =>
            c.buyerId === me.id
              ? { ...c, amount: Math.round(c.amount * effect.ratio) }
              : c,
          )
          .filter((c) => c.amount > 0);
        const after = payablesOf(credits2, me.id);
        detail =
          before > 0
            ? `${me.name} の買掛金 ${formatMan(before)} → ${formatMan(after)}`
            : `${me.name} に買掛金はなかった`;
        break;
      }
      case 'economy':
        nextEconomy = clampEconomy(economy + effect.delta);
        detail = `景気 → ${economyLabel(nextEconomy)}`;
        break;
      case 'cityDevelop': {
        nextDevelop = { ...develop };
        for (const city of CITIES) {
          if (city.type === effect.cityType) {
            nextDevelop[city.id] = Math.max(
              0,
              (nextDevelop[city.id] ?? 0) + effect.delta,
            );
          }
        }
        detail = `${CITY_TYPE_LABEL[effect.cityType]}の収益が${effect.delta >= 0 ? '上昇' : '低下'}`;
        break;
      }
    }

    set({
      players: players2,
      credits: credits2,
      economy: nextEconomy,
      develop: nextDevelop,
      activeCard: null,
      phase: 'action',
      message: `🃏 ${activeCard.title}：${detail}`,
    });
  },

  buildBranch: () => {
    const { phase, players, currentPlayerIndex, branches } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    if (branches[cid]) return; // 既に拠点がある
    const cityType = CITY_BY_ID[cid]?.type ?? 'urban';
    const cost = buildCostFor(cid);
    if (me.cash < cost) return;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    // 過疎地域への出店は地方創生補助金の対象（投資額の一部が戻る）
    const subsidy = cityType === 'rural' ? subsidyFor(cost, me.saas) : 0;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash - cost + subsidy } : p,
      ),
      branches: { ...branches, [cid]: { ownerId: me.id, level: 1 } },
      message:
        `${me.name} は ${cityName} に ${BRANCH_SPECS[1].name}（${formatMan(cost)}）を出店` +
        (subsidy > 0 ? `（地方創生補助金 +${formatMan(subsidy)}）` : ''),
    });
  },

  upgradeBranch: () => {
    const { phase, players, currentPlayerIndex, branches } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId !== me.id || b.level >= MAX_BRANCH_LEVEL) return;
    const cost = upgradeCostFor(b.level, cid);
    if (me.cash < cost) return;
    const nextLevel = (b.level + 1) as 2 | 3 | 4 | 5;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash - cost } : p,
      ),
      branches: { ...branches, [cid]: { ownerId: me.id, level: nextLevel } },
      message: `${me.name} は ${cityName} を ${BRANCH_SPECS[nextLevel].name}（${formatMan(cost)}）に強化`,
    });
  },

  sellBranch: (cityId) => {
    const { phase, players, currentPlayerIndex, branches, economy } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const b = branches[cityId];
    if (!b || b.ownerId !== me.id) return;
    const value = marketValueOf(cityId, b.level, economy);
    const rest = { ...branches };
    delete rest[cityId];
    const cityName = CITY_BY_ID[cityId]?.name ?? cityId;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash + value } : p,
      ),
      branches: rest,
      message: `${me.name} は ${cityName} の拠点を売却（+${formatMan(value)}・${economyLabel(economy)}相場）`,
    });
  },

  acquireBranch: () => {
    const { phase, players, currentPlayerIndex, branches, economy } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId === me.id) return; // 拠点なし・自社拠点は買収不可
    const owner = players.find((p) => p.id === b.ownerId);
    if (!owner || owner.bankrupt) return; // 倒産企業の拠点は既に消滅しているはず
    const price = acquireCostOf(cid, b.level, economy);
    if (me.cash < price) return;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    set({
      players: players.map((p) => {
        if (p.id === me.id) return { ...p, cash: p.cash - price };
        if (p.id === owner.id) return { ...p, cash: p.cash + price };
        return p;
      }),
      branches: { ...branches, [cid]: { ownerId: me.id, level: b.level } },
      message: `🤝 ${me.name} は ${cityName} の ${owner.name} の拠点を ${formatMan(price)} で買収！`,
    });
  },

  developCity: () => {
    const { phase, players, currentPlayerIndex, branches, develop } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId !== me.id) return; // 自社拠点のある都市のみ育成可
    const cost = developCostOf(b.level);
    if (me.cash < cost) return;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash - cost } : p,
      ),
      develop: { ...develop, [cid]: (develop[cid] ?? 0) + 1 },
      message: `${me.name} は ${cityName} の産業を育成（${formatMan(cost)}）→ 売上UP`,
    });
  },

  investDX: () => {
    const { phase, players, currentPlayerIndex } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    if (me.dx >= DX_MAX) return;
    const cost = dxCostOf(me.dx);
    if (me.cash < cost) return;
    // DX 投資は補助金（ものづくり補助金など）の対象。投資額の一部が戻る。
    const subsidy = subsidyFor(cost, me.saas);
    const nextDx = me.dx + 1;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex
          ? { ...p, cash: p.cash - cost + subsidy, dx: nextDx }
          : p,
      ),
      message:
        `${me.name} は DX 化に投資（${formatMan(cost)}）→ Lv${nextDx}・全拠点売上+${Math.round(nextDx * DX_BONUS * 100)}%` +
        (subsidy > 0 ? `（補助金 +${formatMan(subsidy)}）` : ''),
    });
  },

  toggleSaas: () => {
    const { phase, players, currentPlayerIndex } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const next = !me.saas;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, saas: next } : p,
      ),
      message: next
        ? `${me.name} は経営支援SaaS（ビジネスマッチング）に加入（月額${formatMan(SAAS_FEE)}）`
        : `${me.name} は経営支援SaaS を解約`,
    });
  },

  endTurn: () => {
    const {
      phase,
      players,
      currentPlayerIndex,
      branches,
      turn,
      economy,
      develop,
      credits,
      destination,
    } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];

    // 収益：自分の全拠点の収益を回収（景気・地域育成・DX 化を反映）
    const dxMult = dxMultiplier(me.dx);
    let revenue = 0;
    for (const cid in branches) {
      if (branches[cid].ownerId === me.id) {
        revenue += branchRevenue(
          branches[cid].level,
          economy,
          develop[cid] ?? 0,
          CITY_BY_ID[cid]?.type ?? 'urban',
        );
      }
    }
    revenue = Math.round(revenue * dxMult);
    let players2 = players.map((p, i) =>
      i === currentPlayerIndex ? { ...p, cash: p.cash + revenue } : p,
    );
    let credits2 = credits;
    let branches2 = branches;

    // 経営支援SaaS の月額固定費（加入中のみ）。資金繰りを圧迫する。
    const saasFee = me.saas ? SAAS_FEE : 0;
    if (saasFee > 0) {
      players2 = players2.map((p) =>
        p.id === me.id ? { ...p, cash: p.cash - saasFee } : p,
      );
    }

    // 買掛金の金利相当コスト：自分の買掛金に毎ターン費用が発生し、各仕入先へ支払う。
    // SaaS（与信・資金繰り支援）加入中はこのコストが軽減される。
    // 払いきれなければ資金繰りが行き詰まり（現金マイナス）、倒産判定にかかる。
    const myPayables = credits.filter((c) => c.buyerId === me.id);
    const creditRate = me.saas
      ? TRADE_CREDIT_RATE * SAAS_CREDIT_DISCOUNT
      : TRADE_CREDIT_RATE;
    let interestPaid = 0;
    if (myPayables.length > 0) {
      const perSupplier: Record<string, number> = {};
      for (const c of myPayables) {
        const amt = Math.round(c.amount * creditRate);
        perSupplier[c.supplierId] = (perSupplier[c.supplierId] ?? 0) + amt;
        interestPaid += amt;
      }
      // SaaS 月額を引いた後の現金で利息を払えるか
      const cashNow = players2[currentPlayerIndex].cash;
      const canPay = cashNow >= interestPaid;
      players2 = players2.map((p) => {
        if (p.id === me.id) return { ...p, cash: p.cash - interestPaid };
        // 払える場合のみ仕入先へ入金（払えない＝資金繰り倒産で債権は連鎖で焦げ付く）
        if (canPay && perSupplier[p.id])
          return { ...p, cash: p.cash + perSupplier[p.id] };
        return p;
      });
    }

    // 買掛金の自動繰上返済：余剰現金（バッファを超える分）で掛けを返す。
    // 現金に余裕があれば無利息のうちに返し終わり、攻めた経営ほど掛けが残る。
    let repaid = 0;
    {
      let avail = players2[currentPlayerIndex].cash - REPAY_RESERVE;
      if (avail > 0 && credits2.some((c) => c.buyerId === me.id)) {
        const paidTo: Record<string, number> = {};
        credits2 = credits2
          .map((c) => {
            if (c.buyerId !== me.id || avail <= 0) return c;
            const pay = Math.min(c.amount, avail);
            avail -= pay;
            repaid += pay;
            paidTo[c.supplierId] = (paidTo[c.supplierId] ?? 0) + pay;
            return { ...c, amount: c.amount - pay };
          })
          .filter((c) => c.amount > 0);
        if (repaid > 0) {
          players2 = players2.map((p) => {
            if (p.id === me.id) return { ...p, cash: p.cash - repaid };
            if (paidTo[p.id]) return { ...p, cash: p.cash + paidTo[p.id] };
            return p;
          });
        }
      }
    }

    // 連鎖倒産を解決（倒産・拠点喪失・取引信用の消滅・伝播）
    const settled = resolveDefaults(players2, branches2, credits2, economy);
    players2 = settled.players;
    branches2 = settled.branches;
    credits2 = settled.credits;
    const failedMsg =
      settled.failed.length > 0
        ? ` 💥 ${settled.failed
            .map((id) => players.find((p) => p.id === id)?.name ?? id)
            .join(' → ')} が倒産！`
        : '';

    // 次の手番：倒産した会社は飛ばす。一周回ったらターン+1。
    const alive = players2.filter((p) => !p.bankrupt);
    let nextIndex = currentPlayerIndex;
    for (let i = 0; i < players2.length; i++) {
      nextIndex = (nextIndex + 1) % players2.length;
      if (!players2[nextIndex].bankrupt) break;
    }
    const wrapped = nextIndex <= currentPlayerIndex;
    const nextTurn = wrapped ? turn + 1 : turn;

    // 新しいラウンドの頭で景気がランダムに変動（不況↔好況）
    let nextEconomy = economy;
    if (wrapped) {
      const drift = Math.floor(Math.random() * 3) - 1; // -1 / 0 / +1
      nextEconomy = clampEconomy(economy + drift);
    }

    // 勝敗判定（純資産は credits・時価を反映）。倒産者は対象外。
    const contenders = alive.length > 0 ? alive : players2;
    const argmax = contenders.reduce((best, p) =>
      assetsOf(p, branches2, credits2, nextEconomy) >
      assetsOf(best, branches2, credits2, nextEconomy)
        ? p
        : best,
    );
    const richReached = alive.find(
      (p) => assetsOf(p, branches2, credits2, nextEconomy) >= VICTORY_ASSETS,
    );

    // 自分以外の全社が倒産したら即終了（連鎖倒産による勝利）。
    if (alive.length <= 1) {
      storage.remove(SAVE_KEY);
      set({
        players: players2,
        branches: branches2,
        credits: credits2,
        phase: 'gameover',
        winnerId: alive[0]?.id ?? argmax.id,
        message: `ライバルが全社倒産！ 生き残った ${alive[0]?.name ?? argmax.name} の勝利`,
      });
      return;
    }
    if (nextTurn > MAX_TURN) {
      storage.remove(SAVE_KEY);
      set({
        players: players2,
        branches: branches2,
        credits: credits2,
        phase: 'gameover',
        winnerId: argmax.id,
        message: `ゲーム終了！ 勝者は ${argmax.name}`,
      });
      return;
    }
    if (richReached) {
      storage.remove(SAVE_KEY);
      set({
        players: players2,
        branches: branches2,
        credits: credits2,
        phase: 'gameover',
        winnerId: richReached.id,
        message: `${richReached.name} が総資産1億円を達成！`,
      });
      return;
    }

    // 安定点（次プレイヤーの roll 直前）で自動セーブ
    storage.setJSON(SAVE_KEY, {
      turn: nextTurn,
      players: players2,
      currentPlayerIndex: nextIndex,
      branches: branches2,
      economy: nextEconomy,
      develop,
      credits: credits2,
      destination,
    } satisfies SavedGame);

    const next = players2[nextIndex];
    const econMsg =
      nextEconomy !== economy
        ? ` ［景気${nextEconomy > economy ? '上昇' : '悪化'}→${economyLabel(nextEconomy)}］`
        : '';
    const flows: string[] = [];
    if (revenue > 0) flows.push(`売上 ${formatMan(revenue)}`);
    if (interestPaid > 0) flows.push(`買掛金利息 −${formatMan(interestPaid)}`);
    if (repaid > 0) flows.push(`買掛返済 −${formatMan(repaid)}`);
    if (saasFee > 0) flows.push(`SaaS −${formatMan(saasFee)}`);
    const flowMsg =
      flows.length > 0 ? `${me.name}：${flows.join(' / ')} → ` : '';
    set({
      players: players2,
      branches: branches2,
      credits: credits2,
      currentPlayerIndex: nextIndex,
      turn: nextTurn,
      economy: nextEconomy,
      dice: null,
      stepsRemaining: 0,
      movePath: [],
      pendingSteps: [],
      fastForward: false,
      phase: 'roll',
      message: `${flowMsg}${next.name} の番${failedMsg}${econMsg}`,
    });
  },

  reset: () => {
    const dest = pickDestination(START_CITY);
    set({
      turn: 1,
      phase: 'roll',
      dice: null,
      players: makePlayers(),
      currentPlayerIndex: 0,
      stepsRemaining: 0,
      movePath: [],
      pendingSteps: [],
      fastForward: false,
      branches: {},
      economy: 3,
      develop: {},
      credits: [],
      destination: dest,
      activeCard: null,
      message: `🎯 最初の目的地は ${CITY_BY_ID[dest]?.name}！ サイコロを振って移動しよう`,
      winnerId: null,
      started: true, // リプレイはタイトルを経由せず即開始
      inspectCityId: null,
    });
  },

  saveGame: () => {
    const {
      turn,
      players,
      currentPlayerIndex,
      branches,
      economy,
      develop,
      credits,
      destination,
    } = get();
    const snapshot: SavedGame = {
      turn,
      players,
      currentPlayerIndex,
      branches,
      economy,
      develop,
      credits,
      destination,
    };
    storage.setJSON(SAVE_KEY, snapshot);
    set({ message: '💾 セーブしました' });
  },

  loadGame: () => {
    const saved = storage.getJSON<SavedGame>(SAVE_KEY);
    if (!saved) return false;
    // 移動・選択・カードなどの一時状態はクリアし、安定した roll から再開
    set({
      turn: saved.turn,
      players: saved.players,
      currentPlayerIndex: saved.currentPlayerIndex,
      branches: saved.branches,
      economy: saved.economy,
      develop: saved.develop,
      credits: saved.credits ?? [],
      destination:
        saved.destination ??
        pickDestination(saved.players[saved.currentPlayerIndex].position),
      phase: 'roll',
      dice: null,
      stepsRemaining: 0,
      movePath: [],
      pendingSteps: [],
      fastForward: false,
      activeCard: null,
      winnerId: null,
      started: true,
      message: '📂 セーブデータから再開',
    });
    return true;
  },

  hasSavedGame: () => storage.get(SAVE_KEY) != null,

  clearSavedGame: () => storage.remove(SAVE_KEY),

  currentPlayer: () => {
    const { players, currentPlayerIndex } = get();
    return players[currentPlayerIndex];
  },

  totalAssets: (playerId) => {
    const { players, branches, credits, economy } = get();
    const p = players.find((x) => x.id === playerId);
    return p ? assetsOf(p, branches, credits, economy) : 0;
  },

  payableOf: (playerId) => payablesOf(get().credits, playerId),

  branchMarketValue: (cityId) => {
    const { branches, economy } = get();
    const b = branches[cityId];
    return b ? marketValueOf(cityId, b.level, economy) : 0;
  },

  capital: (playerId) => {
    const { players, branches, credits, economy } = get();
    const p = players.find((x) => x.id === playerId);
    if (!p) return { ratio: 1, rating: 'AAA' };
    const ratio = capitalRatioOf(p, branches, credits, economy);
    return { ratio, rating: ratingOf(ratio, p.bankrupt) };
  },

  reachableNow: () => {
    const { phase, players, currentPlayerIndex, stepsRemaining, movePath } =
      get();
    if (phase !== 'move' || stepsRemaining <= 0) return [];
    const me = players[currentPlayerIndex];
    return reachableDestinations(
      me.position,
      stepsRemaining,
      cameFromOf(movePath, []),
    );
  },

  actionAt: (playerId) => {
    const { players, branches, economy } = get();
    const p = players.find((x) => x.id === playerId);
    if (!p) {
      return {
        canBuild: false,
        canUpgrade: false,
        canDevelop: false,
        canInvestDX: false,
        buildCost: 0,
        upgradeCost: 0,
        developCost: 0,
        dxLevel: 0,
        dxCost: 0,
        saas: false,
        saasFee: SAAS_FEE,
        canAcquire: false,
        acquireCost: 0,
      };
    }
    const b = branches[p.position];
    const buildCost = buildCostFor(p.position);
    const upCost = b ? upgradeCostFor(b.level, p.position) : 0;
    const ownsHere = !!b && b.ownerId === p.id;
    const devCost = ownsHere ? developCostOf(b!.level) : 0;
    const dxCost = dxCostOf(p.dx);
    const owner = b ? players.find((x) => x.id === b.ownerId) : undefined;
    const isRivalBranch =
      !!b && b.ownerId !== p.id && !!owner && !owner.bankrupt;
    const acquireCost = isRivalBranch
      ? acquireCostOf(p.position, b!.level, economy)
      : 0;
    return {
      canBuild: !b && p.cash >= buildCost,
      canUpgrade: ownsHere && b!.level < MAX_BRANCH_LEVEL && p.cash >= upCost,
      canDevelop: ownsHere && p.cash >= devCost,
      canInvestDX: p.dx < DX_MAX && p.cash >= dxCost,
      buildCost,
      upgradeCost: upCost,
      developCost: devCost,
      dxLevel: p.dx,
      dxCost,
      saas: p.saas,
      saasFee: SAAS_FEE,
      canAcquire: isRivalBranch && p.cash >= acquireCost,
      acquireCost,
    };
  },
}));

/**
 * 到着処理（残り歩数 0 になった直後に commitStep から呼ぶ）。
 * 他社拠点での取引（買掛金＋連鎖倒産判定）→ 目的地一番乗りボーナス →
 * イベント抽選の順に判定し、event / action フェーズへ遷移する。
 */
function arrive(
  set: (partial: Partial<GameStore>) => void,
  get: () => GameStore,
): void {
  const {
    players,
    currentPlayerIndex,
    branches,
    credits,
    destination,
    economy,
    turn,
  } = get();
  const me = players[currentPlayerIndex];
  const dest = me.position;
  const cityName = CITY_BY_ID[dest]?.name ?? dest;

  let message = `${me.name} は ${cityName} に到着`;
  let players2 = players;
  let credits2 = credits;
  let branches2 = branches;

  // 他社の拠点に止まったら取引（仕入れ・利用）が発生し、代金を支払う
  const branch = branches[dest];
  const paysFee = !!branch && branch.ownerId !== me.id;
  if (paysFee && branch) {
    const owner = players.find((p) => p.id === branch.ownerId);
    // 売り手が SaaS（ビジネスマッチング）加入中なら取引額が上乗せされる
    const baseFee = BRANCH_SPECS[branch.level].fee;
    const fee = Math.round(baseFee * (owner?.saas ? SAAS_MATCH_MULT : 1));
    // 現金で払える分は即支払い、足りない分は買掛金（後払い）になる
    const tx = settleTransaction(
      players2,
      me.id,
      branch.ownerId,
      fee,
      credits2,
    );
    players2 = tx.players;
    credits2 = tx.credits;
    const matchTag = owner?.saas ? '・マッチング' : '';
    message = `${me.name} は ${cityName} で ${owner?.name ?? ''} と取引、${formatMan(fee)} を支払い（仕入れ${matchTag}）`;
    if (tx.credit > 0) {
      message += `（うち ${formatMan(tx.credit)} は買掛金）`;
    }
  }

  // 🎯 目的地に一番乗り：到着ボーナスを獲得し、次の目的地を抽選
  const arrived = dest === destination;
  let destination2 = destination;
  if (arrived) {
    const bonus = arrivalBonus(turn);
    players2 = players2.map((p) =>
      p.id === me.id ? { ...p, cash: p.cash + bonus } : p,
    );
    destination2 = pickDestination(dest);
    message += ` 🎯 目的地に一番乗り！到着ボーナス ${formatMan(bonus)}。次の目的地は ${CITY_BY_ID[destination2]?.name}`;
  }

  if (paysFee) {
    // 取引で純資産が割れた会社があれば倒産 → 取引信用をたどって連鎖を判定
    const settled = resolveDefaults(players2, branches2, credits2, economy);
    players2 = settled.players;
    branches2 = settled.branches;
    credits2 = settled.credits;
    if (settled.failed.length > 0) {
      const names = settled.failed
        .map((id) => players.find((p) => p.id === id)?.name ?? id)
        .join(' → ');
      message += ` 💥 ${names} が連鎖倒産！`;
    }
  }

  // 取引・目的地到着マス以外では一定確率でイベントカードを引く
  if (!paysFee && !arrived && Math.random() < EVENT_CHANCE) {
    const card = drawEventCard();
    set({
      players: players2,
      credits: credits2,
      branches: branches2,
      pendingSteps: [],
      fastForward: false,
      phase: 'event',
      activeCard: card,
      message: `${me.name} は ${cityName} でカードを引いた`,
    });
    return;
  }

  set({
    players: players2,
    credits: credits2,
    branches: branches2,
    destination: destination2,
    pendingSteps: [],
    fastForward: false,
    phase: 'action',
    message,
  });
}

/** 円を「万」単位で表示。 */
export function formatMan(yen: number): string {
  const man = Math.round(yen / 10000);
  return `¥${man.toLocaleString('ja-JP')}万`;
}

export { MAX_TURN, VICTORY_ASSETS, START_CASH };
