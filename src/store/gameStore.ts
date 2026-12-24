import { create } from 'zustand';
import type {
  Branch,
  GamePhase,
  TradeCredit,
  Player,
  GameConfig,
  LogEntry,
} from '@/game/types';
import { WHOLESALER } from '@/game/types';
import {
  canStep,
  graphDistance,
  nextStepToward,
  reachableDestinations,
  type MoveOption,
} from '@/game/pathfind';
import { CITY_BY_ID, CITIES, NODES, NODE_BY_ID } from '@/game/mapData';
import {
  isClosingMonth,
  isSettlementMonth,
  monthOf,
  nextClosing,
  squareAmount,
  yearOf,
} from '@/game/calendar';
import {
  DICE_CARDS,
  HAND_CARDS,
  HAND_MAX,
  OVERFLOW_CASH,
  TARGET_CARDS,
  drawHandCards,
  type Duel,
  type HandCardId,
} from '@/game/handCards';
import { cancelAll, fight, gatherAll, type DuelState } from '@/game/duel';
import {
  drawPrize,
  flightsFrom,
  lotteryPrice,
  newsOf,
  sellPriceOf,
  spaBonus,
  stockOf,
  type Flight,
  type Prize,
  type Ware,
} from '@/game/squares';
import {
  afterMischief,
  akajinName,
  isLucky,
  moveAkajin,
  rollMischief,
  sendAkajin,
  type Akajin,
  type Mischief,
} from '@/game/akajin';
import {
  borrowLimitOf,
  branchRevenue,
  buildCostFor,
  capitalRatioOf,
  clampEconomy,
  developCostOf,
  economyLabel,
  LOAN_ROUND,
  marketValueOf,
  netWorth,
  payablesOf,
  ratingOf,
  upgradeCostFor,
  type EconomyLevel,
} from '@/game/finance';
import {
  applyClosing,
  closeBooks,
  linesAt,
  linkOptions,
  ownersOf,
  portsOf,
  SAAS_FEE,
  type ClosingReport,
  type Line,
  type LinkOption,
} from '@/game/domino';
import { dailySeed, freshSeed, rng } from '@/game/rng';
import { formatMan } from '@/game/format';
import { shopName } from '@/game/shopName';
import { PLAYER_COLORS, CITY_TYPE_LABEL } from '@/game/theme';
import { BRANCH_SPECS, MAX_BRANCH_LEVEL } from '@/game/branchSpec';
import {
  pickDestination,
  arrivalBonus,
  SPRINT_MAX_DIST,
} from '@/game/destination';
import { drawEventCard, type EventCard } from '@/game/eventCards';
import { PERSONA_NAMES, CPU_STYLE_ORDER } from '@/game/cpuPersona';
import { storage } from '@/lib/persist';

/** 到着時にイベントカードを引く確率（取引・目的地到着マスを除く）。 */
const EVENT_CHANCE = 0.35;

/** セーブデータの localStorage キーと、保存する状態のスナップショット型。 */
const SAVE_KEY = 'fintetsu:save:v5';
/** きょうの決戦は別の枠。遊びかけのゲームを消さないため。 */
const DAILY_KEY = `${SAVE_KEY}:daily`;
const saveKeyOf = (c: GameConfig) => (c.daily ? DAILY_KEY : SAVE_KEY);
const SAVED = [
  'seed',
  'arrivals',
  'turn',
  'players',
  'currentPlayerIndex',
  'branches',
  'economy',
  'develop',
  'credits',
  'lines',
  'dominoLog',
  'destination',
  'config',
  'log',
  'assetHistory',
  'akajin',
] as const;
type SavedGame = Pick<GameStore, (typeof SAVED)[number]>;
const snapshotOf = (s: SavedGame): SavedGame =>
  Object.fromEntries(SAVED.map((k) => [k, s[k]])) as SavedGame;

/** 駅以外のマスでの二択。金額は正の値。 */
export type SquareChoice =
  | {
      kind: 'plus';
      amount: number;
      /** 現金のかわりに張れる線があるか。 */
      canLink: boolean;
    }
  | {
      kind: 'minus';
      amount: number;
      /** 手形にして締め日に払うときの額。 */
      bill: number;
    }
  | { kind: 'card'; cards: HandCardId[] }
  | { kind: 'airport'; flights: Flight[] }
  | {
      kind: 'spa';
      amount: number;
      /** つかった湯で離れていくアカジンの名前（いなければ null）。 */
      akajin: string | null;
    }
  | { kind: 'shop'; stock: Ware[] }
  | {
      kind: 'lottery';
      price: number;
      /** ひいたあとの結果。 */
      prize: Prize | null;
    };

/** 他社の駅での支払い。 */
export type Bill = {
  ownerId: string;
  cityId: string;
  /** いま現金で払う額 / 掛けにして締め日に払う額。 */
  cash: number;
  credit: number;
};

/** 線を張る相手選び。next は選び終わったあとのフェーズ。 */
export type LinkChoice = {
  options: LinkOption[];
  next: 'action' | 'end';
  /** プラスマスから来たとき、やめたら戻る二択。 */
  square?: SquareChoice;
};

/** 取引先が危ないときの知らせ。 */
export type Sos = {
  partnerId: string;
  /** 助けるのに要る現金 / 次の次の締め日に返ってくる額。 */
  need: number;
  back: number;
  /** 何もしないと、自分がかぶりそうな損。 */
  loss: number;
};

/** 締め日 1 回分の記録（結果画面とグラフ用）。 */
export type DominoEntry = {
  turn: number;
  income: Record<string, number>;
  paid: Record<string, number>;
  /** 会社ごとの、いちばん大きい網の倍率。 */
  mult: Record<string, number>;
  failed: string[];
};

/** 目的地到着の演出データ。 */
export type ArrivalResult = {
  playerId: string;
  cityId: string;
  bonus: number;
  nextDestination: string;
  /** アカジンがとりついた相手。 */
  akajinTo: string | null;
};

/** 決算の 1 社分。 */
export type SettlementRow = {
  playerId: string;
  revenue: number;
  /** この 1 年に、線から入ったお金。 */
  domino: number;
  /** この 1 年の締め日に払ったお金（正の値）。 */
  costs: number;
  assets: number;
  /** 前年度末の総資産。 */
  prevAssets: number;
  bankrupt: boolean;
};
export type Settlement = {
  year: number;
  rows: SettlementRow[];
  /** 発表のあとに進むフェーズ。 */
  next: 'roll' | 'gameover';
};

/** 決算でまとめて入る売上＝拠点の月次収益 × この月数（12 より小さいのは経費差引後のため）。 */
export const SETTLEMENT_MONTHS = 4;
/** 他社の駅の代金を掛けにしたときの上乗せ。 */
export const CREDIT_MARKUP = 1.2;
/** 赤マスの支払いを手形にしたときの上乗せ。 */
export const BILL_MARKUP = 1.5;
/** 取引先を助けたとき、次の次の締め日に戻る倍率。 */
export const HELP_RETURN = 1.3;

/** ログの保持上限（超えた分は古いものから捨てる）。 */
/** トバシジンに飛ばされる先の、最低の遠さ（マス）。 */
const FLY_DISTANCE = 14;
const LOG_MAX = 300;

/**
 * ログを 1 件追記した新しい配列を返す（最大 LOG_MAX 件）。
 * message を set する主要箇所で併せて呼ぶ。
 */
function appendLog(
  log: LogEntry[],
  turn: number,
  text: string,
  category: LogEntry['category'],
  playerId?: string,
): LogEntry[] {
  const id = (log[log.length - 1]?.id ?? 0) + 1;
  const entry: LogEntry = { id, turn, text, category, playerId };
  const next = [...log, entry];
  return next.length > LOG_MAX ? next.slice(next.length - LOG_MAX) : next;
}

/** 掛けを 1 本足す。 */
function addCredit(
  credits: TradeCredit[],
  c: Omit<TradeCredit, 'id'>,
): TradeCredit[] {
  if (c.amount <= 0) return credits;
  const last = credits.reduce((m, x) => Math.max(m, +x.id.slice(1)), 0);
  return [...credits, { ...c, id: `C${last + 1}` }];
}

/** 両端の店が残っている線だけを残す。 */
const liveLines = (lines: Line[], branches: Record<string, Branch>): Line[] => {
  const live = lines.filter((l) => branches[l.a] && branches[l.b]);
  return live.length === lines.length ? lines : live;
};

/** 拠点買収（M&A）のプレミアム倍率。時価に上乗せしないと売り手が応じない想定。 */
const ACQUIRE_PREMIUM = 1.3;

/** 拠点買収（M&A）の価格＝時価 × 買収プレミアム。 */
function acquireCostOf(
  cityId: string,
  level: Branch['level'],
  economy: EconomyLevel,
  developed: number,
): number {
  return Math.round(
    marketValueOf(cityId, level, economy, developed) * ACQUIRE_PREMIUM,
  );
}

/**
 * ゲームデザイン v0.8「決済ドミノ」。
 * ゲーム状態（Zustand）と、サイコロ→移動→目的地レース→拠点経済→勝敗のループ。
 *
 * 3D 盤面（game3d/World）と React（HUD・ボタン・結果表示）は同一のこのストアを
 * 購読する。CPU の自動操作は useCpuController（React 側）が駆動する。
 */

/** 既定の最大ターン数（表示用フォールバック。実際は config.maxTurn を使う）。 */
const MAX_TURN = 36;
const START_CASH = 3_000_000;
/** 1 年決戦は、店が育った「中盤」から始める。 */
const SPRINT_CASH = 8_000_000;
const SPRINT_CARDS = 4;
const START_CARDS = 2;
/** カード売り場で、これ以上の番号は手札（n 番め）を売る。 */
export const SELL_FROM = 100;
export const startCashOf = (maxTurn: number): number =>
  maxTurn <= 12 ? SPRINT_CASH : START_CASH;

const destRangeOf = (c: GameConfig): number =>
  c.maxTurn <= 12 ? SPRINT_MAX_DIST : Infinity;

/** 期間の途中でも、総資産がここに届いたら勝ち（1 年決戦にはない）。 */
export function victoryAssetsOf(maxTurn: number): number {
  if (maxTurn <= 12) return Infinity;
  return maxTurn <= 36 ? 300_000_000 : 1_500_000_000;
}

/** 既定のゲーム設定（あなた / CPU3 / normal / 3年）。 */
const DEFAULT_CONFIG: GameConfig = {
  playerName: 'あなた',
  cpuCount: 3,
  difficulty: 'normal',
  maxTurn: MAX_TURN,
};

// --- 経営投資レイヤー（補助金 / ビジネスマッチングSaaS / DX化） ---
// 参考：地域金融機関が提供する経営支援SaaS（Big Advance／ココペリ）の座組み。
// SaaS が「マッチング・DX支援・補助金情報」を束ね、DX と補助金を後押しする。

/** DX 化の最大レベル。 */
export const DX_MAX = 3;
/** DX 化を 1 段上げる費用（レベル 1→3）。 */
const DX_COSTS: Record<1 | 2 | 3, number> = {
  1: 3_000_000,
  2: 5_000_000,
  3: 8_000_000,
};
/** DX 化 1 段ごとの全拠点売上ブースト（+10%）。拠点数が多いほど効く。 */
const DX_BONUS = 0.1;

/** SaaS 加入中、自社拠点に止まられたときの取引額（収入）の倍率（マッチング上乗せ）。 */
const SAAS_MATCH_MULT = 1.25;
/** 他社の店に止まったとき、現金なら払う額（純粋関数）。 */
export const tollOf = (
  level: keyof typeof BRANCH_SPECS,
  saas: boolean,
): number => Math.round(BRANCH_SPECS[level].fee * (saas ? SAAS_MATCH_MULT : 1));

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

/** 現金を増減する。足りない分は銀行の緊急融資（借入）になる。 */
function withCash(p: Player, delta: number): Player {
  const cash = p.cash + delta;
  return cash >= 0
    ? { ...p, cash }
    : { ...p, cash: 0, debt: p.debt - cash, borrowed: true };
}

/** イベントカード cashPct の最小・最大振れ幅（円）。 */
const EVENT_CASH_MIN = 500_000;
const EVENT_CASH_MAX = 16_000_000;

/** 全プレイヤー共通のスタート駅。目的地レースは公平な同一地点から始める。 */
const START_CITY = 'tokyo';

/** 会社 1 つの初期状態。 */
function newPlayer(seat: number, name: string, cash: number): Player {
  return {
    id: `p${seat + 1}`,
    name,
    isCpu: seat > 0,
    position: START_CITY,
    color: PLAYER_COLORS[seat],
    cash,
    debt: 0,
    bankrupt: false,
    revived: false,
    insured: false,
    boosted: false,
    dx: 0,
    saas: false,
    cards: [],
    skip: 0,
  };
}

/**
 * 開始時の盤面。全社が東京から出発し、近くの街に店 2 つと、それを結ぶ
 * 現金の線 1 本を持つ（最初の締め日から、線がお金になるのを見せる）。
 * 1 年決戦は店・資金・カードが多く、全社が線でつながっている。店の街は種で決まる。
 */
function setup(config: GameConfig, seed: number) {
  const sprint = config.maxTurn <= 12;
  const players = Array.from({ length: config.cpuCount + 1 }, (_, i) =>
    newPlayer(
      i,
      i === 0
        ? config.playerName || 'あなた'
        : PERSONA_NAMES[CPU_STYLE_ORDER[(i - 1) % CPU_STYLE_ORDER.length]],
      startCashOf(config.maxTurn),
    ),
  );
  const branches: Record<string, Branch> = {};
  const lines: Line[] = [];
  const own: [string, string][] = [];
  const free = CITIES.filter(
    (c) =>
      c.id !== START_CITY &&
      c.type === 'urban' &&
      graphDistance(START_CITY, c.id) <= START_RANGE,
  )
    .map((c) => ({ id: c.id, r: rng.at(seed, 0, 0, `start:${c.id}`) }))
    .sort((x, y) => x.r - y.r)
    .map((c) => c.id);
  for (const p of players) {
    const a = free.shift();
    if (!a) break;
    const b = free.reduce((x, y) =>
      graphDistance(a, y) < graphDistance(a, x) ? y : x,
    );
    free.splice(free.indexOf(b), 1);
    const level = sprint ? 2 : 1;
    branches[a] = { ownerId: p.id, level };
    branches[b] = { ownerId: p.id, level };
    own.push([a, b]);
    lines.push({ id: lineId(a, b), a, b, credit: false });
    p.cards = drawHandCards(sprint ? SPRINT_CARDS : START_CARDS, (i) =>
      rng.at(seed, 0, players.indexOf(p), 'card', i),
    );
  }
  // 1 年決戦は、全社が掛けの線で輪につながったところから始まる
  if (sprint)
    own.forEach(([, b], i) => {
      const a = own[(i + 1) % own.length][0];
      if (own.length > 2 || i === 0)
        lines.push({ id: lineId(a, b), a, b, credit: true });
    });
  return { players, branches, lines };
}
/** 最初の店を置く範囲（東京からのマス数）。 */
const START_RANGE = 14;
const lineId = (a: string, b: string): string => [a, b].sort().join('-');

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
  /** 店と店を結ぶ取引線。 */
  lines: Line[];
  /** 乱数の種。同じ種なら同じ出目・同じ目的地になる。 */
  seed: number;
  /** これまでに目的地が何回変わったか。 */
  arrivals: number;
  /** この手番で線を張ったか（駅では 1 回だけ）。 */
  linked: boolean;
  /** 締め日の記録。 */
  dominoLog: DominoEntry[];
  /** 目的地レースの現在の目的地（cityId）。一番乗りでボーナス。 */
  destination: string | null;
  /** 到着時に引いたイベントカード（演出中のみ非 null）。 */
  activeCard: EventCard | null;
  /** 今回ふるサイコロの個数（カードで増える）。 */
  diceCount: number;
  /** 直近の出目（1 個ずつ）。 */
  diceFaces: number[];
  /** ダイヤ改正券で指定した目（次のサイコロに使う）。 */
  fixedRoll: number | null;
  /** この手番ですでにカードを使ったか。 */
  cardUsed: boolean;
  /** この番のはじめの状態（番の途中でセーブしたときに残す）。 */
  turnStart: SavedGame | null;
  /** お邪魔キャラ（まだ誰にもついていなければ null）。 */
  akajin: Akajin | null;
  /** 直近のカードの攻防（演出用）。 */
  duel: Duel | null;
  /** 選択中のマスの二択 / 支払い / 線の相手 / 取引先の知らせ。 */
  square: SquareChoice | null;
  bill: Bill | null;
  link: LinkChoice | null;
  sos: Sos | null;
  /** 演出中の目的地到着 / 悪さ / 締め日 / 決算。 */
  closing: ClosingReport | null;
  arrival: ArrivalResult | null;
  mischief: Mischief | null;
  settlement: Settlement | null;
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
  /** ゲームセットアップ設定（プレイヤー名・CPU数・難易度・最大ターン）。 */
  config: GameConfig;
  /** 出来事ログ（最大 300 件・古いものから捨てる）。 */
  log: LogEntry[];
  /** プレイヤー id -> ラウンドごとの総資産推移（リザルトのグラフ用）。 */
  assetHistory: Record<string, number[]>;

  // --- アクション ---
  startGame: (config?: Partial<GameConfig>) => void;
  /** 都市情報ポップアップを開く / 閉じる。 */
  inspectCity: (cityId: string | null) => void;
  /** マップのホバー都市を設定。 */
  setHoverCity: (cityId: string | null) => void;
  rollDice: () => void;
  /** サイコロ前に手札のカードを使う（1 手番 1 枚）。使えたら true。 */
  useCard: (index: number, arg?: number) => boolean;
  /** マスの二択に答える（0 = 1 つめ）。 */
  chooseSquare: (choice: number) => void;
  /** 他社の駅の代金を払う。 */
  payBill: (how: 'cash' | 'credit') => void;
  /** 駅で、線を張る相手選びを始める。 */
  openLink: () => void;
  /** 候補を選んで線を張る。null なら張らずに進む。 */
  chooseLink: (index: number | null, credit?: boolean) => void;
  /** 自分の線を切る。 */
  cutLine: (lineId: string) => void;
  /** 危ない取引先への対応を決める。 */
  answerSos: (how: 'help' | 'cut' | 'wait') => void;
  /** 演出を閉じて次へ進む。 */
  closeClosing: () => void;
  closeArrival: () => void;
  closeMischief: () => void;
  closeSettlement: () => void;
  /** 手動移動：隣接駅へ 1 歩キューする。 */
  moveStep: (cityId: string) => void;
  /** おまかせ：目的地への最短経路の次の 1 歩をキューする。 */
  autoStep: () => void;
  /** ハイライト選択・CPU：残り歩数ちょうどの経路をまとめてキューする。 */
  moveAlongPath: (path: string[]) => void;
  /** World がアニメ完了ごとに呼ぶ：キュー先頭の 1 歩を確定する。 */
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
  /** 銀行から借入する（10万円単位・限度額まで）。現金が増え debt が増える。 */
  borrow: (amount: number) => void;
  /** 借入を任意返済する（現金から debt を減らす）。 */
  repayLoan: (amount: number) => void;
  /** 買掛金を、手持ちの現金で先に払う（期日の近い順）。 */
  prepayCredits: () => void;
  /** 引いたイベントカードの効果を適用し、行動フェーズへ進む。 */
  applyEventCard: () => void;
  endTurn: () => void;
  reset: () => void;

  // --- セーブ / ロード（中断再開） ---
  /** 現在の局面を localStorage に保存する。 */
  saveGame: () => void;
  /** 保存した局面を読み込んで再開する（無ければ false）。 */
  loadGame: (daily?: string) => boolean;
  /** セーブデータの有無。daily は、その日の「きょうの決戦」の途中か。 */
  hasSavedGame: (daily?: string) => boolean;
  /** セーブデータを削除する。 */
  clearSavedGame: () => void;

  // --- セレクタ ---
  currentPlayer: () => Player;
  totalAssets: (playerId: string) => number;
  /** プレイヤーの買掛金（取引信用の負債）の総額。 */
  payableOf: (playerId: string) => number;
  /** 手番の会社が、盤面のどこかに張れる線の候補（青マス用）。 */
  linkChoices: () => LinkOption[];
  /** いまのまま次の締め日が来たら、どうなるか。 */
  forecast: () => ClosingReport;
  /** プレイヤーの銀行借入残高。 */
  debtOf: (playerId: string) => number;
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
    /** この駅の店から、新しい線を張れるか。 */
    canLink: boolean;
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
    /** 現在の追加借入可能額（10万円単位）。 */
    borrowLimit: number;
    /** 新規借入できるか（借入可能額 > 0）。 */
    canBorrow: boolean;
  };
};

/** move フェーズ中に直前にいた駅（引き返し禁止の対象）。 */
function cameFromOf(movePath: string[], pendingSteps: string[]): string | null {
  const full = [...movePath, ...pendingSteps];
  return full.length >= 2 ? full[full.length - 2] : null;
}

/** 手番・演出にまつわる一時状態の初期値。開始・再開・手番交代で使う。 */
const FRESH_TURN = {
  dice: null,
  diceCount: 1,
  diceFaces: [] as number[],
  fixedRoll: null,
  cardUsed: false,
  stepsRemaining: 0,
  movePath: [] as string[],
  pendingSteps: [] as string[],
  fastForward: false,
  activeCard: null,
  square: null,
  bill: null,
  link: null,
  linked: false,
  sos: null,
  closing: null,
  arrival: null,
  mischief: null,
  settlement: null,
};

export const useGameStore = create<GameStore>((set, get) => ({
  turn: 1,
  phase: 'roll',
  ...FRESH_TURN,
  turnStart: null,
  duel: null,
  akajin: null,
  seed: 0,
  arrivals: 0,
  lines: [],
  dominoLog: [],
  players: setup(DEFAULT_CONFIG, 0).players,
  currentPlayerIndex: 0,
  highlightOn: true,
  branches: {},
  economy: 3,
  develop: {},
  credits: [],
  destination: null,
  message: 'サイコロを振って移動しよう',
  winnerId: null,
  started: false,
  inspectCityId: null,
  hoverCityId: null,
  config: DEFAULT_CONFIG,
  log: [],
  assetHistory: {},

  startGame: (partial) => {
    const config: GameConfig = { ...DEFAULT_CONFIG, ...partial };
    const seed = config.daily ? dailySeed(config.daily) : freshSeed();
    const { players, branches, lines } = setup(config, seed);
    const dest = pickDestination(
      START_CITY,
      rng.at(seed, 0, 0, 'goal'),
      destRangeOf(config),
    );
    const economy: EconomyLevel = 3;
    // ターン1開始時点の総資産を履歴の初期値として記録
    const books = { branches, credits: [], economy, develop: {} };
    const assetHistory = Object.fromEntries(
      players.map((p) => [p.id, [netWorth(p, books)]]),
    );
    set({
      seed,
      arrivals: 0,
      turn: 1,
      phase: 'roll',
      ...FRESH_TURN,
      duel: null,
      akajin: null,
      players,
      currentPlayerIndex: 0,
      branches,
      lines,
      dominoLog: [],
      economy,
      develop: {},
      credits: [],
      destination: dest,
      winnerId: null,
      started: true,
      inspectCityId: null,
      config,
      log: appendLog(
        [],
        1,
        `ゲーム開始！ 最初の目的地は${CITY_BY_ID[dest]?.name}`,
        'system',
      ),
      assetHistory,
      message: `🎯 最初の目的地は${CITY_BY_ID[dest]?.name}！`,
    });
    set({ turnStart: snapshotOf(get()) });
  },

  inspectCity: (cityId) => set({ inspectCityId: cityId }),

  setHoverCity: (cityId) => {
    if (get().hoverCityId !== cityId) set({ hoverCityId: cityId });
  },

  rollDice: () => {
    const st = get();
    const { phase, players, currentPlayerIndex, diceCount, fixedRoll } = st;
    if (phase !== 'roll') return;
    const me = players[currentPlayerIndex];
    const sides = me.slow ? 3 : 6; // 徐行中は 1〜3 しか出ない
    const faces =
      fixedRoll != null
        ? [fixedRoll]
        : Array.from(
            { length: diceCount },
            (_, i) => 1 + Math.floor(randOf(st, 'dice', i) * sides),
          );
    const roll = faces.reduce((a, b) => a + b, 0);
    set({
      players: me.slow
        ? players.map((p) => (p.id === me.id ? { ...p, slow: false } : p))
        : players,
      dice: roll,
      diceFaces: faces,
      stepsRemaining: roll,
      movePath: [me.position],
      pendingSteps: [],
      phase: 'move',
      inspectCityId: null,
      message: `${me.name}：${roll}が出た！ ${roll}マス進もう`,
    });
  },

  useCard: (index, arg) => {
    const st = get();
    if (st.phase !== 'roll' || st.cardUsed) return false;
    const { players, currentPlayerIndex, credits, akajin, destination } = st;
    const me = players[currentPlayerIndex];
    const id = me.cards[index];
    if (!id) return false;

    const { group } = HAND_CARDS[id];
    if (group === 'guard') return false; // 持っているだけで働く

    let players2 = players.map((p) =>
      p.id === me.id
        ? { ...p, cards: p.cards.filter((_, i) => i !== index) }
        : p,
    );

    // --- 攻防：相手を選ぶカードと、全員に効くカード
    if (group === 'attack' || TARGET_CARDS.has(id)) {
      const now: DuelState = { ...st, players: players2 };
      const target = players[arg ?? -1];
      const r =
        id === 'gather'
          ? gatherAll(now, me.id)
          : id === 'cancel'
            ? cancelAll(now, me.id)
            : target
              ? fight(now, id, me.id, target.id, randOf(st, 'duel'))
              : null;
      if (!r) return false;
      const ps = r.change.players ?? players2;
      const message = `${HAND_CARDS[id].icon} ${me.name}の「${HAND_CARDS[id].name}」！ ${r.duel.text}`;
      set({
        ...r.change,
        lines: liveLines(r.change.lines ?? st.lines, st.branches),
        players: ps.map((p) => {
          if (p.id === me.id)
            return group === 'attack'
              ? { ...p, attacks: (p.attacks ?? 0) + 1, grudge: undefined }
              : p;
          // やられた相手は覚えておく（ライバルの仕返し用）
          return group === 'attack' && target?.id === p.id
            ? { ...p, grudge: me.id }
            : p;
        }),
        cardUsed: true,
        duel: { ...r.duel, id: (st.duel?.id ?? 0) + 1 },
        log: appendLog(st.log, st.turn, message, 'event', me.id),
        message,
      });
      return true;
    }
    const patchMe = (f: (p: Player) => Partial<Player>) => {
      players2 = players2.map((p) => (p.id === me.id ? { ...p, ...f(p) } : p));
    };
    const extra: Partial<GameStore> = {};
    let detail = '';

    const dice = DICE_CARDS[id];
    if (dice) {
      extra.diceCount = dice;
      detail = `サイコロが ${dice} 個になった！`;
    } else if (id === 'exact') {
      const n = Math.round(arg ?? 0);
      if (n < 1 || n > 6) return false;
      extra.fixedRoll = n;
      detail = `次の目は${n}にきまり！`;
    } else if (id === 'charter') {
      if (!destination) return false;
      const near = NODES.filter((n) => {
        const d = graphDistance(n.id, destination);
        return d >= 4 && d <= 8;
      });
      if (near.length === 0) return false;
      const to = near[Math.floor(randOf(st, 'charter') * near.length)].id;
      patchMe(() => ({ position: to }));
      detail = `${CITY_BY_ID[destination]?.name}の近くへひとっ飛び！`;
    } else if (id === 'factoring') {
      const mine = credits.filter((c) => c.supplierId === me.id);
      const total = mine.reduce((sum, c) => sum + c.amount, 0);
      if (total <= 0) return false;
      patchMe((p) => ({ cash: p.cash + total }));
      // 受け取る権利を銀行に売る。相手は期日に銀行（ゲームの外）へ払う
      extra.credits = credits.map((c) =>
        c.supplierId === me.id ? { ...c, supplierId: WHOLESALER } : c,
      );
      detail = `売掛金 ${formatMan(total)}を現金化！`;
    } else if (id === 'reschedule') {
      if (payablesOf(credits, me.id) <= 0) return false;
      extra.credits = credits.map((c) =>
        c.buyerId === me.id ? { ...c, amount: Math.round(c.amount * 0.7) } : c,
      );
      detail = '買掛金が 30% へった！';
    } else if (id === 'grant') {
      const amount = 1_500_000 + 1_000_000 * yearOf(st.turn);
      patchMe((p) => ({ cash: p.cash + amount }));
      detail = `補助金 ${formatMan(amount)}が入った！`;
    } else if (id === 'insurance') {
      if (me.insured) return false;
      patchMe(() => ({ insured: true }));
      detail = '次の締め日は、取引先が倒れても安心！';
    } else if (id === 'booster') {
      if (me.boosted) return false;
      patchMe(() => ({ boosted: true }));
      detail = '次の締め日、線の入金が2倍になる！';
    } else {
      // talisman
      if (akajin?.holderId !== me.id || isLucky(akajin)) return false;
      const rival = players
        .filter((p) => p.id !== me.id && !p.bankrupt)
        .sort(
          (a, b) =>
            graphDistance(me.position, a.position) -
            graphDistance(me.position, b.position),
        )[0];
      if (!rival) return false;
      extra.akajin = moveAkajin(akajin, rival.id);
      detail = `${akajinName(akajin)}は${rival.name}のところへ逃げていった！`;
    }

    const message = `${HAND_CARDS[id].icon} ${me.name}は「${HAND_CARDS[id].name}」を使った。${detail}`;
    set({
      players: players2,
      ...extra,
      cardUsed: true,
      log: appendLog(st.log, st.turn, message, 'event', me.id),
      message,
    });
    return true;
  },

  chooseSquare: (choice) => {
    const st = get();
    const { phase, square, players, currentPlayerIndex, turn, log } = st;
    if (phase !== 'square' || !square) return;
    const me = players[currentPlayerIndex];
    const patch = (p: Player) => players.map((q) => (q.id === me.id ? p : q));

    if (square.kind === 'plus' && choice === 1) {
      if (!square.canLink) return;
      set({
        phase: 'link',
        square: null,
        link: { options: st.linkChoices(), next: 'end', square },
        message: `${me.name}は新しい取引先をさがしている`,
      });
      return;
    }

    // 福引は、ひいてから結果を見て終わる
    if (square.kind === 'lottery' && !square.prize) {
      const many = choice === 1;
      if (many && me.cash < square.price) return;
      const prize = drawPrize(turn, many ? 3 : 1, (i) =>
        randOf(st, 'lottery', i),
      );
      set({
        square: { ...square, prize },
        players: many
          ? patch({ ...me, cash: me.cash - square.price })
          : players,
        message: `カランカラン！ ${me.name}は${prize.rank}等「${prize.name}」！`,
      });
      return;
    }
    // カード売り場は、出るまで何度でも買ったり売ったりできる
    if (square.kind === 'shop' && choice >= 0) {
      const sell = me.cards[choice - SELL_FROM];
      const ware = square.stock[choice];
      if (choice >= SELL_FROM ? !sell : !ware) return;
      if (!sell && (me.cash < ware.price || me.cards.length >= HAND_MAX))
        return;
      const text = sell
        ? `${me.name}は「${HAND_CARDS[sell].name}」を${formatMan(sellPriceOf(sell, turn))}で売った`
        : `${me.name}は「${HAND_CARDS[ware.id].name}」を${formatMan(ware.price)}で買った`;
      set({
        square: sell
          ? square
          : { ...square, stock: square.stock.filter((_, i) => i !== choice) },
        players: patch(
          sell
            ? {
                ...me,
                cash: me.cash + sellPriceOf(sell, turn),
                cards: me.cards.filter((_, i) => i !== choice - SELL_FROM),
              }
            : {
                ...me,
                cash: me.cash - ware.price,
                cards: [...me.cards, ware.id],
              },
        ),
        log: appendLog(log, turn, text, 'trade', me.id),
        message: text,
      });
      return;
    }

    let message: string;
    let players2 = players;
    let credits2 = st.credits;
    let akajin2 = st.akajin;
    if (square.kind === 'airport') {
      const f = square.flights[choice];
      if (f && me.cash < f.fare) return;
      if (f)
        players2 = patch({ ...me, cash: me.cash - f.fare, position: f.to });
      message = f
        ? `✈️ ${me.name}は${f.name}へ飛んだ（${formatMan(f.fare)}）`
        : `${me.name}は飛行機を見送った`;
    } else if (square.kind === 'spa') {
      const place = NODE_BY_ID[me.position]?.name ?? '温泉';
      if (choice === 1) {
        players2 = patch(takeCards(me, ['guard']));
        message = `♨️ ${me.name}は${place}で「${HAND_CARDS.guard.name}」をもらった`;
      } else {
        players2 = patch({
          ...me,
          cash: me.cash + square.amount,
          slow: false,
        });
        if (square.akajin) akajin2 = null;
        message = square.akajin
          ? `♨️ ${square.akajin}は${place}の湯にのぼせて、どこかへ消えた！`
          : `♨️ ${me.name}は${place}で商談成立！ +${formatMan(square.amount)}`;
      }
    } else if (square.kind === 'shop') {
      message = `${me.name}はカード売り場を出た`;
    } else if (square.kind === 'lottery') {
      const prize = square.prize!;
      players2 = patch(
        takeCards({ ...me, cash: me.cash + prize.cash }, prize.cards),
      );
      message = `🎉 ${me.name}は福引で${prize.rank}等「${prize.name}」を当てた`;
    } else if (square.kind === 'plus') {
      players2 = patch({ ...me, cash: me.cash + square.amount });
      message = `${me.name}：プラスマス +${formatMan(square.amount)}`;
    } else if (square.kind === 'minus') {
      if (choice === 1) {
        const dueTurn = nextClosing(turn);
        credits2 = addCredit(credits2, {
          supplierId: WHOLESALER,
          buyerId: me.id,
          amount: square.bill,
          dueTurn,
        });
        message = `${me.name}：マイナスマスを手形に。${monthOf(dueTurn)}月の締め日に${formatMan(square.bill)}払う`;
      } else {
        players2 = patch(withCash(me, -square.amount));
        message = `${me.name}：マイナスマス −${formatMan(square.amount)}`;
      }
    } else {
      const cardId = square.cards[choice] ?? square.cards[0];
      const full = me.cards.length >= HAND_MAX;
      players2 = patch(takeCards(me, [cardId]));
      message =
        `${me.name}は「${HAND_CARDS[cardId].name}」をもらった` +
        (full
          ? `が、手札がいっぱいなので${formatMan(OVERFLOW_CASH)}に換金`
          : '');
    }
    set({
      phase: 'action',
      square: null,
      players: players2,
      credits: credits2,
      akajin: akajin2,
      log: appendLog(log, turn, message, 'event', me.id),
      message,
    });
    get().endTurn(); // 駅以外では買い物がないので、そのまま次の番へ
  },

  payBill: (how) => {
    const { phase, bill, players, currentPlayerIndex, credits, turn, log } =
      get();
    if (phase !== 'pay' || !bill) return;
    const me = players[currentPlayerIndex];
    if (how === 'cash' && me.cash < bill.cash) return;
    const owner = nameOf(players, bill.ownerId);
    const cityName = CITY_BY_ID[bill.cityId]?.name ?? bill.cityId;
    const dueTurn = nextClosing(turn);
    const message =
      how === 'cash'
        ? `${me.name}は${cityName}で${owner}と取引、${formatMan(bill.cash)}を現金で支払い`
        : `${me.name}は${cityName}で${owner}と取引、${formatMan(bill.credit)}を掛けに（${monthOf(dueTurn)}月の締め日）`;
    set({
      bill: null,
      phase: 'action',
      players:
        how === 'cash'
          ? players.map((p) => {
              if (p.id === me.id) return { ...p, cash: p.cash - bill.cash };
              if (p.id === bill.ownerId)
                return { ...p, cash: p.cash + bill.cash };
              return p;
            })
          : players,
      credits:
        how === 'cash'
          ? credits
          : addCredit(credits, {
              supplierId: bill.ownerId,
              buyerId: me.id,
              amount: bill.credit,
              dueTurn,
            }),
      log: appendLog(log, turn, message, 'trade', me.id),
      message,
    });
    enterStation(set, get, true);
  },

  openLink: () => {
    const st = get();
    if (st.phase !== 'action' || st.linked) return;
    const me = st.players[st.currentPlayerIndex];
    if (st.branches[me.position]?.ownerId !== me.id) return;
    const options = linkOptions(st, me.id, LINK_CHOICES, me.position);
    if (options.length > 0)
      set({ phase: 'link', link: { options, next: 'action' } });
  },

  chooseLink: (index, credit = false) => {
    const { phase, link, lines, players, currentPlayerIndex, turn, log } =
      get();
    if (phase !== 'link' || !link) return;
    const me = players[currentPlayerIndex];
    const o = index == null ? null : link.options[index];
    if (!o && link.square) {
      set({ phase: 'square', square: link.square, link: null });
      return;
    }
    if (o) {
      const [a, b] = [o.a, o.b].map((c) => CITY_BY_ID[c]?.name ?? c);
      const who = o.partnerId ? `（${nameOf(players, o.partnerId)}）` : '';
      const message = `🔗 ${me.name}は${a}と${b}${who}を${credit ? '掛け' : '現金'}の線で結んだ`;
      set({
        lines: [...lines, { id: lineId(o.a, o.b), a: o.a, b: o.b, credit }],
        linked: true,
        log: appendLog(log, turn, message, 'trade', me.id),
        message,
      });
    }
    set({ phase: 'action', link: null });
    if (link.next === 'end') get().endTurn();
  },

  cutLine: (id) => {
    const { phase, lines, branches, players, currentPlayerIndex, turn, log } =
      get();
    if (phase !== 'action' && phase !== 'roll') return;
    const me = players[currentPlayerIndex];
    const l = lines.find((x) => x.id === id);
    if (!l || !ownersOf(l, branches).includes(me.id)) return;
    const [a, b] = [l.a, l.b].map((c) => CITY_BY_ID[c]?.name ?? c);
    const message = `✂️ ${me.name}は${a}と${b}の線を切った`;
    set({
      lines: lines.filter((x) => x.id !== id),
      log: appendLog(log, turn, message, 'trade', me.id),
      message,
    });
  },

  answerSos: (how) => {
    const st = get();
    const { phase, sos, players, currentPlayerIndex, turn, log } = st;
    if (phase !== 'sos' || !sos) return;
    const me = players[currentPlayerIndex];
    const partner = nameOf(players, sos.partnerId);
    if (how === 'help') {
      if (me.cash < sos.need) return;
      const message = `🤝 ${me.name}は${partner}に${formatMan(sos.need)}を貸した`;
      set({
        players: players.map((p) => {
          if (p.id === me.id) return { ...p, cash: p.cash - sos.need };
          if (p.id === sos.partnerId) return { ...p, cash: p.cash + sos.need };
          return p;
        }),
        credits: addCredit(st.credits, {
          supplierId: me.id,
          buyerId: sos.partnerId,
          amount: sos.back,
          dueTurn: nextClosing(turn + 1),
        }),
        log: appendLog(log, turn, message, 'loan', me.id),
        message,
      });
    } else if (how === 'cut') {
      const message = `✂️ ${me.name}は${partner}との線を切った`;
      set({
        lines: st.lines.filter((l) => {
          const o = ownersOf(l, st.branches);
          return !(o.includes(me.id) && o.includes(sos.partnerId));
        }),
        log: appendLog(log, turn, message, 'trade', me.id),
        message,
      });
    }
    set({ phase: 'roll', sos: null });
  },

  closeClosing: () => {
    const st = get();
    if (st.phase !== 'closing' || !st.closing) return;
    const r = st.closing;
    const pick = (f: (a: ClosingReport['accounts'][number]) => number) =>
      Object.fromEntries(r.accounts.map((a) => [a.playerId, f(a)]));
    let log = st.log;
    for (const f of r.failures) {
      const why = f.by ? `${nameOf(st.players, f.by)}の倒産に巻きこまれて` : '';
      log = appendLog(
        log,
        r.turn,
        `💥 ${nameOf(st.players, f.playerId)}が${why}倒産${f.out ? '、脱落した' : '。再建に入った'}`,
        'bankrupt',
        f.playerId,
      );
    }
    for (const a of r.accounts)
      if (!a.failed && a.income > 0)
        log = appendLog(
          log,
          r.turn,
          `🔗 ${monthOf(r.turn)}月の締め日 ${nameOf(st.players, a.playerId)}：線から +${formatMan(a.income)}`,
          'economy',
          a.playerId,
        );
    const done = applyClosing(st, r);
    set({
      ...done,
      players: (done.players ?? st.players).map((p) =>
        p.bankrupt ? p : takeCards(p, [closingGift(st, p.id)]),
      ),
      closing: null,
      phase: 'action',
      log,
      dominoLog: [
        ...st.dominoLog,
        {
          turn: r.turn,
          income: pick((a) => a.income),
          paid: pick((a) => a.due + a.prepay + a.fixed + a.loss),
          mult: pick((a) =>
            r.nets.reduce(
              (m, n) =>
                n.owners.includes(a.playerId) ? Math.max(m, n.mult) : m,
              0,
            ),
          ),
          failed: r.failures.map((f) => f.playerId),
        },
      ],
    });
    advance(set, get);
  },

  closeArrival: () => {
    if (get().phase !== 'arrival') return;
    set({ phase: 'action', arrival: null });
  },

  closeMischief: () => {
    if (get().phase !== 'mischief') return;
    set({ phase: 'action', mischief: null });
    finishTurn(set, get);
  },

  closeSettlement: () => {
    const { phase, settlement } = get();
    if (phase !== 'settlement' || !settlement) return;
    if (settlement.next === 'gameover')
      set({ phase: 'gameover', settlement: null });
    else set({ settlement: null, ...opening(get()) });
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
      credits,
      log,
      turn,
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
          i === currentPlayerIndex ? withCash(p, effect.amount) : p,
        );
        detail = `${me.name}の現金 ${effect.amount >= 0 ? '+' : '−'}${formatMan(Math.abs(effect.amount))}`;
        break;
      case 'cashPct': {
        // 純資産に比例（最大1,000万。もらうときだけ最低50万を保証）
        const nw = netWorth(me, get());
        const magnitude = Math.min(
          EVENT_CASH_MAX,
          Math.max(
            effect.pct > 0 ? EVENT_CASH_MIN : 0,
            Math.round(nw * Math.abs(effect.pct)),
          ),
        );
        const amount = effect.pct >= 0 ? magnitude : -magnitude;
        players2 = players.map((p, i) =>
          i === currentPlayerIndex ? withCash(p, amount) : p,
        );
        detail = `${me.name}の現金 ${amount >= 0 ? '+' : '−'}${formatMan(Math.abs(amount))}`;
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
            ? `${me.name}の買掛金 ${formatMan(before)} → ${formatMan(after)}`
            : `${me.name}に買掛金はなかった`;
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

    const message = `🃏 ${activeCard.title}：${detail}`;
    set({
      players: players2,
      credits: credits2,
      economy: nextEconomy,
      develop: nextDevelop,
      activeCard: null,
      phase: 'action',
      log: appendLog(log, turn, message, 'event', me.id),
      message,
    });
  },

  buildBranch: () => {
    const { phase, players, currentPlayerIndex, branches, log, turn } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    if (branches[cid]) return; // 既に拠点がある
    const city = CITY_BY_ID[cid];
    if (!city) return; // 駅以外には出店できない
    const cityType = city.type;
    const cost = buildCostFor(cid);
    if (me.cash < cost) return;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    // 過疎地域への出店は地方創生補助金の対象（投資額の一部が戻る）
    const subsidy = cityType === 'rural' ? subsidyFor(cost, me.saas) : 0;
    const message =
      `${me.name}は${cityName}に「${shopName(city.product, 1)}」（${formatMan(cost)}）を出店` +
      (subsidy > 0 ? `（地方創生補助金 +${formatMan(subsidy)}）` : '');
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash - cost + subsidy } : p,
      ),
      branches: { ...branches, [cid]: { ownerId: me.id, level: 1 } },
      log: appendLog(log, turn, message, 'build', me.id),
      message,
    });
  },

  upgradeBranch: () => {
    const { phase, players, currentPlayerIndex, branches, log, turn } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId !== me.id || b.level >= MAX_BRANCH_LEVEL) return;
    const cost = upgradeCostFor(b.level, cid);
    if (me.cash < cost) return;
    const nextLevel = (b.level + 1) as 2 | 3 | 4 | 5;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    const message = `${me.name}は${cityName}を「${shopName(CITY_BY_ID[cid]?.product ?? '', nextLevel)}」（${formatMan(cost)}）に拡大`;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash - cost } : p,
      ),
      branches: { ...branches, [cid]: { ownerId: me.id, level: nextLevel } },
      log: appendLog(log, turn, message, 'build', me.id),
      message,
    });
  },

  sellBranch: (cityId) => {
    const st = get();
    const { phase, players, currentPlayerIndex, branches, economy, log, turn } =
      st;
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const b = branches[cityId];
    if (!b || b.ownerId !== me.id) return;
    const value = st.branchMarketValue(cityId);
    const rest = { ...branches };
    delete rest[cityId];
    // 育てた分も買い手に渡る（残すと、建て直して何度も売れてしまう）
    const develop = { ...st.develop };
    delete develop[cityId];
    const cityName = CITY_BY_ID[cityId]?.name ?? cityId;
    const message = `${me.name}は${cityName}の拠点を売却（+${formatMan(value)}・${economyLabel(economy)}相場）`;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash + value } : p,
      ),
      branches: rest,
      develop,
      lines: liveLines(st.lines, rest),
      log: appendLog(log, turn, message, 'build', me.id),
      message,
    });
  },

  acquireBranch: () => {
    const { phase, players, currentPlayerIndex, branches, economy, log, turn } =
      get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId === me.id) return; // 拠点なし・自社拠点は買収不可
    const owner = players.find((p) => p.id === b.ownerId);
    if (!owner || owner.bankrupt) return; // 倒産企業の拠点は既に消滅しているはず
    const price = acquireCostOf(cid, b.level, economy, get().develop[cid] ?? 0);
    if (me.cash < price) return;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    const message = `🤝 ${me.name}は${cityName}の${owner.name}の拠点を${formatMan(price)}で買収！`;
    set({
      players: players.map((p) => {
        if (p.id === me.id)
          return {
            ...p,
            cash: p.cash - price,
            acquired: (p.acquired ?? 0) + 1,
          };
        if (p.id === owner.id) return { ...p, cash: p.cash + price };
        return p;
      }),
      branches: { ...branches, [cid]: { ownerId: me.id, level: b.level } },
      log: appendLog(log, turn, message, 'trade', me.id),
      message,
    });
  },

  developCity: () => {
    const { phase, players, currentPlayerIndex, branches, develop, log, turn } =
      get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId !== me.id) return; // 自社拠点のある都市のみ育成可
    const cost = developCostOf(b.level);
    if (me.cash < cost) return;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    const message = `${me.name}は${cityName}の産業を育成（${formatMan(cost)}）→ 売上UP`;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash - cost } : p,
      ),
      develop: { ...develop, [cid]: (develop[cid] ?? 0) + 1 },
      log: appendLog(log, turn, message, 'build', me.id),
      message,
    });
  },

  investDX: () => {
    const { phase, players, currentPlayerIndex, log, turn } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    if (me.dx >= DX_MAX) return;
    const cost = dxCostOf(me.dx);
    if (me.cash < cost) return;
    // DX 投資は補助金（ものづくり補助金など）の対象。投資額の一部が戻る。
    const subsidy = subsidyFor(cost, me.saas);
    const nextDx = me.dx + 1;
    const message =
      `${me.name}は DX 化に投資（${formatMan(cost)}）→ Lv${nextDx}・全拠点売上+${Math.round(nextDx * DX_BONUS * 100)}%` +
      (subsidy > 0 ? `（補助金 +${formatMan(subsidy)}）` : '');
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex
          ? { ...p, cash: p.cash - cost + subsidy, dx: nextDx }
          : p,
      ),
      log: appendLog(log, turn, message, 'build', me.id),
      message,
    });
  },

  toggleSaas: () => {
    const { phase, players, currentPlayerIndex, log, turn } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const next = !me.saas;
    if (next && me.cash < SAAS_FEE) return; // 初回の会費はその場で払う
    const message = next
      ? `${me.name}は経営支援SaaS（ビジネスマッチング）に加入（会費${formatMan(SAAS_FEE)}）`
      : `${me.name}は経営支援SaaS を解約`;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex
          ? { ...p, saas: next, cash: p.cash - (next ? SAAS_FEE : 0) }
          : p,
      ),
      log: appendLog(log, turn, message, 'economy', me.id),
      message,
    });
  },

  borrow: (amount) => {
    const { phase, players, currentPlayerIndex } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const limit = borrowLimitOf(me, get());
    // 10万円単位に丸め、限度額でクランプ
    const want = Math.floor(amount / LOAN_ROUND) * LOAN_ROUND;
    const take = Math.min(Math.max(0, want), limit);
    if (take <= 0) return;
    const { log, turn } = get();
    const message = `🏦 ${me.name}は銀行から ${formatMan(take)}を借入（借入残高 ${formatMan(me.debt + take)}）`;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex
          ? {
              ...p,
              cash: p.cash + take,
              debt: p.debt + take,
              borrowed: true,
            }
          : p,
      ),
      log: appendLog(log, turn, message, 'loan', me.id),
      message,
    });
  },

  repayLoan: (amount) => {
    const { phase, players, currentPlayerIndex, log, turn } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    if (me.debt <= 0) return;
    // 現金・借入残高の範囲でクランプ（10万円単位）
    const want =
      amount >= me.debt
        ? me.debt // 完済は端数まで返す（決算の利息で端数が出るため）
        : Math.floor(amount / LOAN_ROUND) * LOAN_ROUND;
    const pay = Math.min(Math.max(0, want), me.debt, me.cash);
    if (pay <= 0) return;
    const message = `🏦 ${me.name}は借入を${formatMan(pay)} 返済（借入残高 ${formatMan(me.debt - pay)}）`;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex
          ? { ...p, cash: p.cash - pay, debt: p.debt - pay }
          : p,
      ),
      log: appendLog(log, turn, message, 'loan', me.id),
      message,
    });
  },

  prepayCredits: () => {
    const { phase, players, currentPlayerIndex, credits, log, turn } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    let left = me.cash;
    const paidTo: Record<string, number> = {};
    const credits2 = [...credits]
      .sort((x, y) => x.dueTurn - y.dueTurn)
      .map((c) => {
        if (c.buyerId !== me.id) return c;
        const pay = Math.min(c.amount, left);
        left -= pay;
        paidTo[c.supplierId] = (paidTo[c.supplierId] ?? 0) + pay;
        return { ...c, amount: c.amount - pay };
      })
      .filter((c) => c.amount > 0);
    const paid = me.cash - left;
    if (paid <= 0) return;
    const message = `🧾 ${me.name}は買掛金 ${formatMan(paid)}を先に払った`;
    set({
      players: players.map((p) =>
        p.id === me.id
          ? { ...p, cash: left }
          : { ...p, cash: p.cash + (paidTo[p.id] ?? 0) },
      ),
      credits: credits2,
      log: appendLog(log, turn, message, 'loan', me.id),
      message,
    });
  },

  endTurn: () => {
    const st = get();
    if (st.phase !== 'action') return;
    const { players, currentPlayerIndex, branches, akajin, economy, log } = st;
    const me = players[currentPlayerIndex];
    if (akajin?.holderId !== me.id) {
      finishTurn(set, get);
      return;
    }

    // アカジンの悪さ。演出を閉じたら finishTurn へ進む
    const cheapest = Object.keys(branches)
      .filter((cid) => branches[cid].ownerId === me.id)
      .map((cid) => ({
        cityId: cid,
        name: CITY_BY_ID[cid]?.name ?? cid,
        price: Math.round(
          marketValueOf(
            cid,
            branches[cid].level,
            economy,
            st.develop[cid] ?? 0,
          ) * 0.5,
        ),
      }))
      .sort((x, y) => x.price - y.price)[0];
    // 線で直接つながっている会社
    const owner = (c: string) => branches[c]?.ownerId;
    const linked = new Set(
      st.lines
        .map((l) => [owner(l.a), owner(l.b)])
        .filter((o) => o.includes(me.id))
        .flat(),
    );
    const far = CITIES.filter(
      (c) =>
        c.id !== st.destination &&
        graphDistance(me.position, c.id) >= FLY_DISTANCE,
    );
    let draws = 0;
    const m = rollMischief(
      akajin,
      {
        cash: me.cash,
        netWorth: netWorth(me, st),
        handSize: me.cards.length,
        borrowRoom: borrowLimitOf(me, st),
        cheapest: cheapest ?? null,
        partners: players.filter(
          (p) => p.id !== me.id && !p.bankrupt && linked.has(p.id),
        ),
        far,
      },
      () => randOf(st, 'mischief', draws++),
    );
    const branches2 = { ...branches };
    if (m.soldCity) delete branches2[m.soldCity];
    const message = `👺 ${m.act === 'morph' ? '' : `${akajinName(akajin)}：`}${m.text}`;
    set({
      phase: 'mischief',
      mischief: m,
      akajin: afterMischief(akajin, m),
      branches: branches2,
      lines: liveLines(st.lines, branches2),
      players: players.map((p) =>
        p.id === me.id
          ? {
              ...p,
              cash: p.cash + m.cash,
              debt: p.debt + m.debt,
              position: m.to ?? p.position,
              cards: p.cards.filter((_, i) => i !== m.dropCard),
            }
          : {
              ...p,
              cash: p.cash - (m.hits.find((h) => h.id === p.id)?.amount ?? 0),
            },
      ),
      log: appendLog(log, st.turn, message, 'event', me.id),
      message,
    });
  },

  // 直近の設定で、タイトルを経由せずにやり直す
  reset: () => get().startGame(get().config),

  saveGame: () => {
    // 番の途中なら、番のはじめの状態を残す（同じ月に二度動けないように）
    const st = get();
    const fresh = st.phase === 'sos' || (st.phase === 'roll' && !st.cardUsed);
    storage.setJSON(
      saveKeyOf(st.config),
      fresh ? snapshotOf(st) : (st.turnStart ?? snapshotOf(st)),
    );
    set({ message: '💾 セーブしました' });
  },

  loadGame: (daily) => {
    const saved = storage.getJSON<SavedGame>(daily ? DAILY_KEY : SAVE_KEY);
    if (!saved || saved.config.daily !== daily) return false;
    // 移動・選択・カードなどの一時状態はクリアし、手番のはじめから再開
    set({
      ...snapshotOf(saved),
      ...FRESH_TURN,
      duel: null,
      turnStart: saved,
      winnerId: null,
      started: true,
      message: '📂 セーブデータから再開',
    });
    set(opening(get()));
    return true;
  },

  hasSavedGame: (daily) =>
    daily
      ? storage.getJSON<SavedGame>(DAILY_KEY)?.config.daily === daily
      : storage.get(SAVE_KEY) != null,

  clearSavedGame: () => storage.remove(SAVE_KEY),

  currentPlayer: () => {
    const { players, currentPlayerIndex } = get();
    return players[currentPlayerIndex];
  },

  totalAssets: (playerId) => {
    const p = get().players.find((x) => x.id === playerId);
    return p ? netWorth(p, get()) : 0;
  },

  linkChoices: () => linkOptions(get(), get().currentPlayer().id, LINK_CHOICES),

  forecast: () => closeBooks(get(), nextClosing(get().turn)),

  payableOf: (playerId) => payablesOf(get().credits, playerId),

  debtOf: (playerId) => get().players.find((p) => p.id === playerId)?.debt ?? 0,

  branchMarketValue: (cityId) => {
    const { branches, economy, develop } = get();
    const b = branches[cityId];
    return b ? marketValueOf(cityId, b.level, economy, develop[cityId]) : 0;
  },

  capital: (playerId) => {
    const p = get().players.find((x) => x.id === playerId);
    if (!p) return { ratio: 1, rating: 'AAA' };
    const ratio = capitalRatioOf(p, get());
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
    const { players, branches, economy, develop, lines, linked } = get();
    const p = players.find((x) => x.id === playerId);
    if (!p) {
      return {
        canBuild: false,
        canUpgrade: false,
        canDevelop: false,
        canInvestDX: false,
        canLink: false,
        buildCost: 0,
        upgradeCost: 0,
        developCost: 0,
        dxLevel: 0,
        dxCost: 0,
        saas: false,
        saasFee: SAAS_FEE,
        canAcquire: false,
        acquireCost: 0,
        borrowLimit: 0,
        canBorrow: false,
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
      ? acquireCostOf(p.position, b!.level, economy, develop[p.position] ?? 0)
      : 0;
    const borrowLimit = borrowLimitOf(p, get());
    return {
      canBuild: !!CITY_BY_ID[p.position] && !b && p.cash >= buildCost,
      canUpgrade: ownsHere && b!.level < MAX_BRANCH_LEVEL && p.cash >= upCost,
      canDevelop: ownsHere && p.cash >= devCost,
      canInvestDX: p.dx < DX_MAX && p.cash >= dxCost,
      canLink:
        ownsHere &&
        !linked &&
        linesAt(lines, p.position).length < portsOf(b!.level) &&
        linkOptions(get(), p.id, 1, p.position).length > 0,
      buildCost,
      upgradeCost: upCost,
      developCost: devCost,
      dxLevel: p.dx,
      dxCost,
      saas: p.saas,
      saasFee: SAAS_FEE,
      canAcquire: isRivalBranch && p.cash >= acquireCost,
      acquireCost,
      borrowLimit,
      canBorrow: borrowLimit > 0,
    };
  },
}));

type SetState = (partial: Partial<GameStore>) => void;
type GetState = () => GameStore;

/** 線を張る相手の候補の数。 */
const LINK_CHOICES = 3;

/** いまの手番の乱数。key は用途、i は同じ用途で何回目か。 */
export const randOf = (
  s: Pick<GameStore, 'seed' | 'turn' | 'currentPlayerIndex'>,
  key: string,
  i = 0,
): number => rng.at(s.seed, s.turn, s.currentPlayerIndex, key, i);

/** カードを受け取る。あふれた分は換金する。 */
const takeCards = (p: Player, ids: HandCardId[]): Player => {
  const room = HAND_MAX - p.cards.length;
  return {
    ...p,
    cards: [...p.cards, ...ids.slice(0, room)],
    cash: p.cash + Math.max(0, ids.length - room) * OVERFLOW_CASH,
  };
};

/** 締め日のごほうび。全社に 1 枚ずつ、ちがうカードがとどく。 */
export const closingGift = (
  s: Pick<GameStore, 'seed' | 'turn' | 'players'>,
  playerId: string,
): HandCardId =>
  drawHandCards(s.players.length, (i) => rng.at(s.seed, s.turn, 0, 'gift', i))[
    s.players.findIndex((p) => p.id === playerId)
  ];

const nameOf = (players: Player[], id: string): string =>
  players.find((p) => p.id === id)?.name ?? id;

/**
 * すれ違いによるアカジンの受け渡し。今回通ったマス（出発点を除く）に
 * ほかの社長がいれば、持ち主はその相手になすりつけ、持ち主を追い越した
 * 社長は逆にとりつかれる。
 */
function passAkajin(
  akajin: Akajin | null,
  me: Player,
  players: Player[],
  passed: string[],
): Akajin | null {
  if (!akajin) return null;
  const met = passed.flatMap((nid) =>
    players.filter((p) => p.id !== me.id && !p.bankrupt && p.position === nid),
  );
  if (akajin.holderId === me.id) {
    return met.length > 0 ? moveAkajin(akajin, met[0].id) : akajin;
  }
  return met.some((p) => p.id === akajin.holderId)
    ? moveAkajin(akajin, me.id)
    : akajin;
}

/**
 * 到着処理（残り歩数 0 になった直後に commitStep から呼ぶ）。
 *   駅以外 → マスの効果（square フェーズ）
 *   駅     → 他社の店があれば支払い（pay フェーズ）→ enterStation
 */
function arrive(set: SetState, get: GetState): void {
  const st = get();
  const { players, currentPlayerIndex, branches, turn, log, movePath, akajin } =
    st;
  const me = players[currentPlayerIndex];
  const dest = me.position;

  let log2 = log;
  const akajin2 = passAkajin(akajin, me, players, movePath.slice(1));
  let passMsg = '';
  if (akajin && akajin2 && akajin2.holderId !== akajin.holderId) {
    passMsg = `👺 ${akajinName(akajin2)}が ${nameOf(players, akajin2.holderId)}にとりついた！ `;
    log2 = appendLog(log2, turn, passMsg.trim(), 'event', akajin2.holderId);
  }

  // --- 駅以外のマス
  const node = NODE_BY_ID[dest];
  if (node && node.kind !== 'station') {
    let square: SquareChoice;
    let news = '';
    if (node.kind === 'card') {
      // いま最下位の会社は 1 枚多く見られる
      const worth = players
        .filter((p) => !p.bankrupt)
        .map((p) => st.totalAssets(p.id));
      const last = st.totalAssets(me.id) <= Math.min(...worth);
      square = {
        kind: 'card',
        cards: drawHandCards(last ? 4 : 3, (i) => randOf(st, 'card', i)),
      };
    } else if (node.kind === 'airport') {
      square = {
        kind: 'airport',
        flights: flightsFrom(dest, st.destination, turn),
      };
    } else if (node.kind === 'spa') {
      square = {
        kind: 'spa',
        amount: spaBonus(turn),
        akajin:
          akajin2?.holderId === me.id && !isLucky(akajin2)
            ? akajinName(akajin2)
            : null,
      };
    } else if (node.kind === 'shop') {
      square = {
        kind: 'shop',
        stock: stockOf(turn, (i) => randOf(st, 'stock', i)),
      };
    } else if (node.kind === 'lottery') {
      square = { kind: 'lottery', price: lotteryPrice(turn), prize: null };
    } else {
      news = newsOf(dest, node.kind, turn);
      const amount = squareAmount(node.kind, turn, randOf(st, 'square'));
      square =
        node.kind === 'plus'
          ? {
              kind: 'plus',
              amount,
              canLink: linkOptions(st, me.id, 1).length > 0,
            }
          : { kind: 'minus', amount, bill: Math.round(amount * BILL_MARKUP) };
    }
    const label =
      node.name ??
      { plus: 'プラスマス', minus: 'マイナスマス' }[node.kind as string] ??
      'カードマス';
    set({
      akajin: akajin2,
      log: log2,
      pendingSteps: [],
      fastForward: false,
      phase: 'square',
      square,
      message: `${passMsg}${news || `${me.name}は${label}に止まった`}`,
    });
    return;
  }

  // --- 駅
  const cityName = CITY_BY_ID[dest]?.name ?? dest;
  set({
    akajin: akajin2,
    log: log2,
    pendingSteps: [],
    fastForward: false,
    message: `${passMsg}${me.name}は${cityName}に到着`,
  });
  // 他社の店に止まったら、代金をどう払うかを選ぶ
  const branch = branches[dest];
  if (branch && branch.ownerId !== me.id) {
    const owner = players.find((p) => p.id === branch.ownerId);
    const cash = tollOf(branch.level, !!owner?.saas);
    set({
      phase: 'pay',
      bill: {
        ownerId: branch.ownerId,
        cityId: dest,
        cash,
        credit: Math.round(cash * CREDIT_MARKUP),
      },
    });
    return;
  }
  enterStation(set, get, false);
}

/** 駅に入る：目的地に一番乗り（arrival）→ イベント抽選（event）→ action。 */
function enterStation(set: SetState, get: GetState, paid: boolean): void {
  const st = get();
  const { players, currentPlayerIndex, turn, akajin, message } = st;
  const me = players[currentPlayerIndex];
  const dest = me.position;
  const cityName = CITY_BY_ID[dest]?.name ?? dest;
  let log2 = st.log;

  // 🎯 目的地に一番乗り：ボーナスを獲得し、次の目的地を抽選。
  // 目的地から一番遠い社長にアカジンがとりつく
  if (dest === st.destination) {
    const bonus = arrivalBonus(turn);
    const arrivals = st.arrivals + 1;
    // 目的地の順番は種だけで決まる（だれが着いても同じ列になる）
    const nextDestination = pickDestination(
      dest,
      rng.at(st.seed, 0, arrivals, 'goal'),
      destRangeOf(st.config),
    );
    const farthest = players
      .filter((p) => p.id !== me.id && !p.bankrupt)
      .map((p) => ({ id: p.id, d: graphDistance(dest, p.position) }))
      .sort((a, b) => b.d - a.d)[0];
    const akajinTo = farthest?.id ?? null;
    log2 = appendLog(
      log2,
      turn,
      `🎯 ${me.name}が${cityName}に一番乗り！到着ボーナス ${formatMan(bonus)}`,
      'move',
      me.id,
    );
    if (akajinTo) {
      log2 = appendLog(
        log2,
        turn,
        `👺 ${akajin?.holderId === akajinTo ? akajinName(akajin) : akajinName(sendAkajin(akajin, akajinTo))}が ${nameOf(players, akajinTo)}にとりついた！`,
        'event',
        akajinTo,
      );
    }
    set({
      arrivals,
      players: players.map((p) =>
        p.id === me.id ? { ...p, cash: p.cash + bonus } : p,
      ),
      akajin: akajinTo
        ? akajin?.holderId === akajinTo
          ? akajin // 同じ相手なら居座り続ける
          : sendAkajin(akajin, akajinTo)
        : akajin,
      destination: nextDestination,
      log: log2,
      phase: 'arrival',
      arrival: {
        playerId: me.id,
        cityId: dest,
        bonus,
        nextDestination,
        akajinTo,
      },
      message: `${message} 🎯 目的地に一番乗り！到着ボーナス ${formatMan(bonus)}。次の目的地は${CITY_BY_ID[nextDestination]?.name}`,
    });
    return;
  }

  // 取引のなかった駅では一定確率でイベントカードを引く
  if (!paid && randOf(st, 'event') < EVENT_CHANCE) {
    set({
      phase: 'event',
      activeCard: drawEventCard(randOf(st, 'eventCard')),
      message: `${me.name}は${cityName}でカードを引いた`,
    });
    return;
  }

  set({ phase: 'action' });
}

/** 決算：全社の 1 年分の売上を計上する。 */
function settleYear(s: GameStore): Record<string, number> {
  const revenue: Record<string, number> = {};
  for (const p of s.players) {
    if (p.bankrupt) continue;
    let monthly = 0;
    for (const cid in s.branches)
      if (s.branches[cid].ownerId === p.id)
        monthly += branchRevenue(
          s.branches[cid].level,
          s.economy,
          s.develop[cid] ?? 0,
          CITY_BY_ID[cid]?.type ?? 'urban',
        );
    revenue[p.id] = Math.round(
      monthly * SETTLEMENT_MONTHS * dxMultiplier(p.dx),
    );
  }
  return revenue;
}

/** 次の手番の席。脱落した会社は飛ばし、運休中の会社は 1 回分消化して飛ばす。 */
function nextSeat(players: Player[], from: number) {
  let index = from;
  let wrapped = false;
  const skipped: string[] = [];
  let ps = players;
  for (let guard = 0; guard < players.length * 8; guard++) {
    index += 1;
    if (index >= ps.length) {
      index = 0;
      wrapped = true;
    }
    const p = ps[index];
    if (p.bankrupt) continue;
    if (p.skip <= 0) break;
    skipped.push(p.name);
    ps = ps.map((q) => (q.id === p.id ? { ...q, skip: q.skip - 1 } : q));
  }
  return { index, wrapped, players: ps, skipped };
}

/** 手番の締め。月の最後の手番で、締め月なら決済ドミノへ、そうでなければ次へ。 */
function finishTurn(set: SetState, get: GetState): void {
  const st = get();
  const { wrapped } = nextSeat(st.players, st.currentPlayerIndex);
  if (!wrapped || !isClosingMonth(st.turn)) {
    advance(set, get);
    return;
  }
  set({
    ...FRESH_TURN,
    phase: 'closing',
    closing: closeBooks(st, st.turn),
    message: `${monthOf(st.turn)}月の締め日！`,
  });
}

/** 次の手番の決定 → 月替わり・決算 → 勝敗判定。 */
function advance(set: SetState, get: GetState): void {
  const st = get();
  const { turn, economy, config, branches, credits, lines } = st;
  const seat = nextSeat(st.players, st.currentPlayerIndex);
  const { wrapped } = seat;
  let { players } = seat;
  let { log } = st;
  for (const name of seat.skipped)
    log = appendLog(log, turn, `🚧 ${name}は運休でお休み`, 'system');

  const nextTurn = wrapped ? turn + 1 : turn;
  // 最後の月のあとは景気を動かさない（来ない月の景気で順位が変わらないように）
  const nextEconomy =
    wrapped && nextTurn <= config.maxTurn
      ? clampEconomy(
          economy + Math.floor(rng.at(st.seed, turn, 9, 'economy') * 3) - 1,
        )
      : economy;

  // 決算の発表も勝敗も、同じ景気で数えた総資産を使う
  const books = {
    branches,
    credits,
    economy: nextEconomy,
    develop: st.develop,
  };
  const worth = (p: Player) => netWorth(p, books);

  // 3 月が終わったら決算
  let settlement: Settlement | null = null;
  if (wrapped && isSettlementMonth(turn)) {
    const revenue = settleYear({ ...st, players });
    players = players.map((p) => ({
      ...p,
      cash: p.cash + (revenue[p.id] ?? 0),
    }));
    const year = yearOf(turn);
    const ofYear = st.dominoLog.filter((d) => yearOf(d.turn) === year);
    const total = (key: 'income' | 'paid', id: string) =>
      ofYear.reduce((t, d) => t + (d[key][id] ?? 0), 0);
    settlement = {
      year,
      next: 'roll',
      rows: players.map((p) => {
        const hist = st.assetHistory[p.id] ?? [];
        return {
          playerId: p.id,
          revenue: revenue[p.id] ?? 0,
          domino: total('income', p.id),
          costs: total('paid', p.id),
          assets: worth(p),
          prevAssets: hist[Math.max(0, turn - 12)] ?? 0,
          bankrupt: p.bankrupt,
        };
      }),
    };
    for (const row of settlement.rows)
      if (!row.bankrupt)
        log = appendLog(
          log,
          turn,
          `📒 ${year}年目決算 ${nameOf(players, row.playerId)}：売上 ${formatMan(row.revenue)}`,
          'economy',
          row.playerId,
        );
  }

  const alive = players.filter((p) => !p.bankrupt);
  // とりつく相手が脱落したら、アカジンも姿を消す
  const akajin = alive.some((p) => p.id === st.akajin?.holderId)
    ? st.akajin
    : null;

  const assetHistory = wrapped
    ? Object.fromEntries(
        players.map((p) => [
          p.id,
          [...(st.assetHistory[p.id] ?? []), worth(p)],
        ]),
      )
    : st.assetHistory;

  // --- 勝敗判定
  const contenders = alive.length > 0 ? alive : players;
  const top = contenders.reduce((a, b) => (worth(b) > worth(a) ? b : a));
  const goal = victoryAssetsOf(config.maxTurn);
  let over: { winner: Player; message: string } | null = null;
  if (alive.length <= 1) {
    over = {
      winner: top,
      message: `ライバルが全社倒産！ 生き残った ${top.name}の勝利`,
    };
  } else if (nextTurn > config.maxTurn) {
    over = { winner: top, message: `ゲーム終了！ 勝者は${top.name}` };
  } else if (worth(top) >= goal) {
    over = {
      winner: top,
      message: `${top.name}が総資産${formatMan(goal)}を達成！`,
    };
  }
  if (over) {
    storage.remove(saveKeyOf(config));
    set({
      ...FRESH_TURN,
      players,
      akajin,
      economy: nextEconomy,
      assetHistory,
      log: appendLog(log, turn, over.message, 'system'),
      phase: settlement ? 'settlement' : 'gameover',
      settlement: settlement && { ...settlement, next: 'gameover' },
      winnerId: over.winner.id,
      message: over.message,
    });
    return;
  }

  if (nextEconomy !== economy) {
    log = appendLog(
      log,
      nextTurn,
      `景気が${nextEconomy > economy ? '上昇' : '悪化'} → ${economyLabel(nextEconomy)}`,
      'economy',
    );
  }

  const next: GameStore = {
    ...st,
    ...FRESH_TURN,
    turn: nextTurn,
    players,
    currentPlayerIndex: seat.index,
    economy: nextEconomy,
    lines,
    log,
    assetHistory,
    akajin,
    message: `${monthOf(nextTurn)}月、${players[seat.index].name}の番`,
  };
  // 安定点（次の手番のはじめ）で自動セーブ
  const turnStart = snapshotOf(next);
  storage.setJSON(saveKeyOf(config), turnStart);
  set({
    ...next,
    turnStart,
    ...(settlement ? { phase: 'settlement', settlement } : opening(next)),
  });
}

/**
 * 手番のはじめ方。締め月に、線や貸しのある取引先が倒れそうで自分も損を
 * かぶるなら、サイコロの前に知らせる（人間だけ）。
 */
function opening(s: GameStore): Pick<GameStore, 'phase' | 'sos'> {
  const roll = { phase: 'roll' as const, sos: null };
  const me = s.players[s.currentPlayerIndex];
  if (me.isCpu || !isClosingMonth(s.turn)) return roll;
  const r = closeBooks(s, s.turn);
  const mine = r.accounts.find((a) => a.playerId === me.id);
  // 倒れる会社のうち、自分がいちばん大きな損をかぶる相手
  const worst = r.failures
    .filter((f) => f.playerId !== me.id)
    .map((f) => {
      const without = closeBooks(
        {
          ...s,
          players: s.players.map((p) =>
            p.id === f.playerId ? { ...p, cash: p.cash + 1e9 } : p,
          ),
        },
        s.turn,
      ).accounts.find((a) => a.playerId === me.id);
      const hurt =
        (mine?.loss ?? 0) -
        (without?.loss ?? 0) +
        ((without?.collected ?? 0) - (mine?.collected ?? 0));
      return { id: f.playerId, hurt };
    })
    .sort((a, b) => b.hurt - a.hurt)[0];
  if (!worst || worst.hurt <= 0) return roll;
  const short = r.accounts.find((a) => a.playerId === worst.id)?.short ?? 0;
  // ぎりぎりでは足りなくなりやすいので、少し多めに貸す
  const need = Math.ceil((short * 1.2) / LOAN_ROUND) * LOAN_ROUND;
  return {
    phase: 'sos',
    sos: {
      partnerId: worst.id,
      need,
      back: Math.round(need * HELP_RETURN),
      loss: worst.hurt,
    },
  };
}

export { formatMan };
export { MAX_TURN, START_CASH, DEFAULT_CONFIG };
