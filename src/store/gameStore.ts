import { create } from 'zustand';
import type { Branch, GamePhase, Player } from '@/game/types';
import { reachableDestinations, type MoveOption } from '@/game/pathfind';
import { CITY_BY_ID, CITIES } from '@/game/mapData';
import { PLAYER_COLORS, CITY_TYPE_LABEL } from '@/game/theme';
import {
  BRANCH_SPECS,
  MAX_BRANCH_LEVEL,
  branchValue,
  upgradeCost,
} from '@/game/branchSpec';
import { drawEventCard, type EventCard } from '@/game/eventCards';
import { storage } from '@/lib/persist';

/** 到着時にイベントカードを引く確率（手数料を払うマスを除く）。 */
const EVENT_CHANCE = 0.4;

/** 目的地に到着したときのボーナス（1000万）。 */
const DESTINATION_BONUS = 10_000_000;

/** セーブデータの localStorage キーと、保存する状態のスナップショット型。 */
const SAVE_KEY = 'fintetsu:save';
type SavedGame = {
  turn: number;
  players: Player[];
  currentPlayerIndex: number;
  branches: Record<string, Branch>;
  economy: EconomyLevel;
  develop: Record<string, number>;
  destination: string | null;
  destinationBonus: number;
};

/**
 * 実装設計書 5 / Step 5–7。
 * ゲーム状態（Zustand）と、サイコロ→移動→支店経済→勝敗のループ。
 *
 * Phaser（PieceLayer）と React（HUD・ボタン・結果表示）は同一のこのストアを
 * 購読する。CPU の自動操作は useCpuController（React 側）が駆動する。
 */

const MAX_TURN = 100;
const START_CASH = 3_000_000; // 地方銀行スタート（300万）
const VICTORY_ASSETS = 100_000_000; // 特殊勝利：総資産1億円

/** 地域育成「産業育成」1 回の費用（100万）。 */
const DEVELOP_COST = 1_000_000;
/** 産業育成 1 段ごとの収益ブースト（+15%）。 */
const DEVELOP_BONUS = 0.15;

/** 借入（借金）の利率。新ラウンドの頭ごとに残高が +10% 増える。 */
const DEBT_INTEREST_RATE = 0.1;
/** 支店買収のプレミアム倍率（評価額 × 2 で敵対的買収）。 */
const ACQUISITION_MULTIPLIER = 2;

export type EconomyLevel = 1 | 2 | 3 | 4 | 5;

/** 景気レベルごとの収益倍率（設計書 6-2：不況 -20% / 普通 / 好況 +20%）。 */
export function economyMultiplier(economy: EconomyLevel): number {
  if (economy <= 2) return 0.8;
  if (economy >= 4) return 1.2;
  return 1.0;
}

export function economyLabel(economy: EconomyLevel): string {
  if (economy <= 2) return '不況';
  if (economy >= 4) return '好況';
  return '普通';
}

const clampEconomy = (n: number): EconomyLevel =>
  Math.max(1, Math.min(5, n)) as EconomyLevel;

/** プレイヤー初期配置（人間1 + CPU3）。開始都市は散らす。 */
const PLAYER_SEED: Array<Pick<Player, 'id' | 'name' | 'isCpu' | 'position'>> = [
  { id: 'p1', name: 'あなた', isCpu: false, position: 'tokyo' },
  { id: 'p2', name: 'CPU銀行A', isCpu: true, position: 'osaka' },
  { id: 'p3', name: 'CPU銀行B', isCpu: true, position: 'fukuoka' },
  { id: 'p4', name: 'CPU銀行C', isCpu: true, position: 'sapporo' },
];

function makePlayers(): Player[] {
  return PLAYER_SEED.map((seed, i) => ({
    ...seed,
    color: PLAYER_COLORS[i],
    cash: START_CASH,
    debt: 0,
  }));
}

/**
 * 目的地としてふさわしい都市をランダムに1つ選ぶ。
 * `exclude` に渡した都市 id（現在の目的地・到着したプレイヤーの位置など）は除外する。
 */
function pickRandomDestination(exclude: string[] = []): string {
  const excluded = new Set(exclude);
  const pool = CITIES.filter((c) => !excluded.has(c.id));
  const candidates = pool.length > 0 ? pool : CITIES;
  return candidates[Math.floor(Math.random() * candidates.length)].id;
}

/** プレイヤーの総資産 = 現金 − 借入 + 支店評価額。 */
function assetsOf(player: Player, branches: Record<string, Branch>): number {
  let value = player.cash - player.debt;
  for (const cid in branches) {
    const b = branches[cid];
    if (b.ownerId === player.id) value += branchValue(b.level);
  }
  return value;
}

/**
 * 1 支店のターン収益（景気・地域育成を反映）。
 * 収益 = 基本収益 × 景気倍率 × (1 + 育成段数 × ボーナス)。
 */
function branchRevenue(
  level: 1 | 2 | 3 | 4 | 5,
  economy: EconomyLevel,
  developLevel: number,
): number {
  const base = BRANCH_SPECS[level].revenue;
  const mult = economyMultiplier(economy) * (1 + developLevel * DEVELOP_BONUS);
  return Math.round(base * mult);
}

export type GameStore = {
  turn: number;
  phase: GamePhase;
  dice: number | null;
  players: Player[];
  currentPlayerIndex: number;
  options: MoveOption[];
  pendingMove: MoveOption | null;
  /** 都市 id -> 支店。未所有は未登録。 */
  branches: Record<string, Branch>;
  /** 景気レベル（1 不況 〜 5 好況）。収益に影響。 */
  economy: EconomyLevel;
  /** 都市 id -> 地域育成（産業育成）の段数。収益ブースト。 */
  develop: Record<string, number>;
  /** 現在の目的地（都市 id）。到着でボーナスを獲得し、新しい目的地に切り替わる。 */
  destination: string | null;
  /** 目的地到着時のボーナス額（円）。 */
  destinationBonus: number;
  /** 到着時に引いたイベントカード（演出中のみ非 null）。 */
  activeCard: EventCard | null;
  /** 直近の出来事（ステータス表示用）。 */
  message: string;
  /** ゲーム終了時の勝者 id。 */
  winnerId: string | null;
  /** タイトル画面を抜けてゲームを開始したか。 */
  started: boolean;

  // --- アクション ---
  startGame: () => void;
  rollDice: () => void;
  chooseDestination: (dest: string) => void;
  completeMove: () => void;
  buildBranch: () => void;
  upgradeBranch: () => void;
  /** 現在地の他プレイヤーの支店を買収する（評価額 × 2 で敵対的買収）。 */
  acquireBranch: () => void;
  /** 現在地の自支店に地域育成（産業育成）を行う。 */
  developCity: () => void;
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
  /** 現在地で人間が取れる行動（build / upgrade / develop 可否）。 */
  actionAt: (playerId: string) => {
    canBuild: boolean;
    canUpgrade: boolean;
    canDevelop: boolean;
    canAcquire: boolean;
    buildCost: number;
    upgradeCost: number;
    developCost: number;
    acquireCost: number;
  };
};

export const useGameStore = create<GameStore>((set, get) => ({
  turn: 1,
  phase: 'roll',
  dice: null,
  players: makePlayers(),
  currentPlayerIndex: 0,
  options: [],
  pendingMove: null,
  branches: {},
  economy: 3,
  develop: {},
  destination: pickRandomDestination(PLAYER_SEED.map((p) => p.position)),
  destinationBonus: DESTINATION_BONUS,
  activeCard: null,
  message: 'サイコロを振って移動しよう',
  winnerId: null,
  started: false,

  startGame: () => set({ started: true }),

  rollDice: () => {
    const { phase, players, currentPlayerIndex } = get();
    if (phase !== 'roll') return;
    const roll = 1 + Math.floor(Math.random() * 6);
    const me = players[currentPlayerIndex];
    const options = reachableDestinations(me.position, roll);
    set({
      dice: roll,
      options,
      phase: 'select',
      message: `${me.name}：${roll} が出た！移動先を選択`,
    });
  },

  chooseDestination: (dest) => {
    const { phase, options } = get();
    if (phase !== 'select') return;
    const move = options.find((o) => o.dest === dest);
    if (!move) return;
    set({ pendingMove: move, phase: 'moving', options: [] });
  },

  completeMove: () => {
    const {
      phase,
      pendingMove,
      players,
      currentPlayerIndex,
      branches,
      destination,
      destinationBonus,
    } = get();
    if (phase !== 'moving' || !pendingMove) return;
    const dest = pendingMove.dest;
    const me = players[currentPlayerIndex];
    const cityName = CITY_BY_ID[dest]?.name ?? dest;

    let message = `${me.name} は ${cityName} に到着`;
    let players2 = players.map((p, i) =>
      i === currentPlayerIndex ? { ...p, position: dest } : p,
    );

    // 他プレイヤーの支店に止まったら利用料を支払う
    const branch = branches[dest];
    const paysFee = !!branch && branch.ownerId !== me.id;
    if (paysFee && branch) {
      const fee = BRANCH_SPECS[branch.level].fee;
      players2 = players2.map((p) => {
        if (p.id === me.id) return { ...p, cash: p.cash - fee };
        if (p.id === branch.ownerId) return { ...p, cash: p.cash + fee };
        return p;
      });
      const owner = players.find((p) => p.id === branch.ownerId);
      message = `${me.name} は ${cityName} で利用料 ${formatMan(fee)} を ${owner?.name ?? ''} に支払った`;
    }

    // 目的地に到着したらボーナスを獲得し、次の目的地を新たに選ぶ（イベントカードは引かない）
    const arrivedAtDestination = dest === destination;
    if (arrivedAtDestination) {
      players2 = players2.map((p) =>
        p.id === me.id ? { ...p, cash: p.cash + destinationBonus } : p,
      );
      const nextDestination = pickRandomDestination([dest]);
      message = `🎯 ${me.name} が目的地 ${cityName} に到着！ボーナス ${formatMan(destinationBonus)}`;
      set({
        players: players2,
        pendingMove: null,
        phase: 'action',
        destination: nextDestination,
        message,
      });
      return;
    }

    // 手数料マス以外では一定確率でイベントカードを引く（イベントマス相当）
    if (!paysFee && Math.random() < EVENT_CHANCE) {
      const card = drawEventCard();
      set({
        players: players2,
        pendingMove: null,
        phase: 'event',
        activeCard: card,
        message: `${me.name} は ${cityName} でカードを引いた`,
      });
      return;
    }

    set({ players: players2, pendingMove: null, phase: 'action', message });
  },

  applyEventCard: () => {
    const { phase, activeCard, players, currentPlayerIndex, economy, develop } =
      get();
    if (phase !== 'event' || !activeCard) return;
    const me = players[currentPlayerIndex];
    const effect = activeCard.effect;

    let players2 = players;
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
    if (branches[cid]) return; // 既に支店がある
    const cost = BRANCH_SPECS[1].cost;
    if (me.cash < cost) return;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash - cost } : p,
      ),
      branches: { ...branches, [cid]: { ownerId: me.id, level: 1 } },
      message: `${me.name} は ${cityName} に ${BRANCH_SPECS[1].name}（${formatMan(cost)}）を設立`,
    });
  },

  upgradeBranch: () => {
    const { phase, players, currentPlayerIndex, branches } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId !== me.id || b.level >= MAX_BRANCH_LEVEL) return;
    const cost = upgradeCost(b.level);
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

  developCity: () => {
    const { phase, players, currentPlayerIndex, branches, develop } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId !== me.id) return; // 自支店のある都市のみ育成可
    if (me.cash < DEVELOP_COST) return;
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    set({
      players: players.map((p, i) =>
        i === currentPlayerIndex ? { ...p, cash: p.cash - DEVELOP_COST } : p,
      ),
      develop: { ...develop, [cid]: (develop[cid] ?? 0) + 1 },
      message: `${me.name} は ${cityName} の産業を育成（${formatMan(DEVELOP_COST)}）→ 収益UP`,
    });
  },

  acquireBranch: () => {
    const { phase, players, currentPlayerIndex, branches } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];
    const cid = me.position;
    const b = branches[cid];
    if (!b || b.ownerId === me.id) return; // 他プレイヤーの支店のみ買収可
    const price = branchValue(b.level) * ACQUISITION_MULTIPLIER;
    if (me.cash < price) return;
    const owner = players.find((p) => p.id === b.ownerId);
    const cityName = CITY_BY_ID[cid]?.name ?? cid;
    set({
      // 買い手は買収額を支払い、旧所有者はその全額を受け取る
      players: players.map((p) => {
        if (p.id === me.id) return { ...p, cash: p.cash - price };
        if (p.id === b.ownerId) return { ...p, cash: p.cash + price };
        return p;
      }),
      // 所有権が同レベルのまま買い手へ移る
      branches: { ...branches, [cid]: { ownerId: me.id, level: b.level } },
      message: `${me.name} は ${cityName} の ${owner?.name ?? ''} の支店を ${formatMan(price)} で買収！`,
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
      destination,
      destinationBonus,
    } = get();
    if (phase !== 'action') return;
    const me = players[currentPlayerIndex];

    // 収益：自分の全支店の収益を回収（景気・地域育成を反映）
    let revenue = 0;
    for (const cid in branches) {
      if (branches[cid].ownerId === me.id) {
        revenue += branchRevenue(
          branches[cid].level,
          economy,
          develop[cid] ?? 0,
        );
      }
    }

    // 借入（借金）処理：手番プレイヤーのみ収益回収・自動返済・不足分の借入を行う
    let borrowed = 0;
    const players2 = players.map((p, i) => {
      if (i !== currentPlayerIndex) return p;
      let cash = p.cash + revenue;
      let debt = p.debt;
      // 借入があり現金があれば自動返済（min(現金, 借入)）
      if (debt > 0 && cash > 0) {
        const repay = Math.min(cash, debt);
        cash -= repay;
        debt -= repay;
      }
      // 現金がマイナスなら不足分を借入に振り替え（現金は 0）
      if (cash < 0) {
        borrowed = -cash;
        debt += borrowed;
        cash = 0;
      }
      return { ...p, cash, debt };
    });

    const nextIndex = (currentPlayerIndex + 1) % players2.length;
    const nextTurn = nextIndex === 0 ? turn + 1 : turn;

    // 新しいラウンドの頭で景気がランダムに変動（不況↔好況）
    let nextEconomy = economy;
    let players3 = players2;
    if (nextIndex === 0) {
      const drift = Math.floor(Math.random() * 3) - 1; // -1 / 0 / +1
      nextEconomy = clampEconomy(economy + drift);
      // 借入残高に利息を付ける（+10%）
      players3 = players2.map((p) =>
        p.debt > 0
          ? { ...p, debt: Math.round(p.debt * (1 + DEBT_INTEREST_RATE)) }
          : p,
      );
    }

    // 勝敗判定
    const argmax = players3.reduce((best, p) =>
      assetsOf(p, branches) > assetsOf(best, branches) ? p : best,
    );
    const richReached = players3.find(
      (p) => assetsOf(p, branches) >= VICTORY_ASSETS,
    );

    if (nextTurn > MAX_TURN) {
      storage.remove(SAVE_KEY);
      set({
        players: players3,
        phase: 'gameover',
        winnerId: argmax.id,
        message: `ゲーム終了！ 勝者は ${argmax.name}`,
      });
      return;
    }
    if (richReached) {
      storage.remove(SAVE_KEY);
      set({
        players: players3,
        phase: 'gameover',
        winnerId: richReached.id,
        message: `${richReached.name} が総資産1億円を達成！`,
      });
      return;
    }

    // 安定点（次プレイヤーの roll 直前）で自動セーブ
    storage.setJSON(SAVE_KEY, {
      turn: nextTurn,
      players: players3,
      currentPlayerIndex: nextIndex,
      branches,
      economy: nextEconomy,
      develop,
      destination,
      destinationBonus,
    } satisfies SavedGame);

    const next = players3[nextIndex];
    const econMsg =
      nextEconomy !== economy
        ? `［景気${nextEconomy > economy ? '上昇' : '悪化'}→${economyLabel(nextEconomy)}］ `
        : '';
    const borrowMsg =
      borrowed > 0
        ? `💸 ${me.name} は不足分 ${formatMan(borrowed)} を借入 `
        : '';
    set({
      players: players3,
      currentPlayerIndex: nextIndex,
      turn: nextTurn,
      economy: nextEconomy,
      dice: null,
      options: [],
      phase: 'roll',
      message:
        borrowMsg +
        ((revenue > 0
          ? `${me.name} は収益 ${formatMan(revenue)} を獲得 → ${next.name} の番`
          : `${next.name} の番`) +
          (econMsg ? ` ${econMsg}` : '')),
    });
  },

  reset: () =>
    set({
      turn: 1,
      phase: 'roll',
      dice: null,
      players: makePlayers(),
      currentPlayerIndex: 0,
      options: [],
      pendingMove: null,
      branches: {},
      economy: 3,
      develop: {},
      destination: pickRandomDestination(PLAYER_SEED.map((p) => p.position)),
      destinationBonus: DESTINATION_BONUS,
      activeCard: null,
      message: 'サイコロを振って移動しよう',
      winnerId: null,
      started: true, // リプレイはタイトルを経由せず即開始
    }),

  saveGame: () => {
    const {
      turn,
      players,
      currentPlayerIndex,
      branches,
      economy,
      develop,
      destination,
      destinationBonus,
    } = get();
    const snapshot: SavedGame = {
      turn,
      players,
      currentPlayerIndex,
      branches,
      economy,
      develop,
      destination,
      destinationBonus,
    };
    storage.setJSON(SAVE_KEY, snapshot);
    set({ message: '💾 セーブしました' });
  },

  loadGame: () => {
    const saved = storage.getJSON<SavedGame>(SAVE_KEY);
    if (!saved) return false;
    // 旧セーブデータ（目的地なし）を読み込んだ場合は新規に目的地を選ぶ
    const destination =
      saved.destination ??
      pickRandomDestination(saved.players.map((p) => p.position));
    // 移動・選択・カードなどの一時状態はクリアし、安定した roll から再開
    set({
      turn: saved.turn,
      players: saved.players,
      currentPlayerIndex: saved.currentPlayerIndex,
      branches: saved.branches,
      economy: saved.economy,
      develop: saved.develop,
      destination,
      destinationBonus: saved.destinationBonus ?? DESTINATION_BONUS,
      phase: 'roll',
      dice: null,
      options: [],
      pendingMove: null,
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
    const { players, branches } = get();
    const p = players.find((x) => x.id === playerId);
    return p ? assetsOf(p, branches) : 0;
  },

  actionAt: (playerId) => {
    const { players, branches } = get();
    const p = players.find((x) => x.id === playerId);
    if (!p) {
      return {
        canBuild: false,
        canUpgrade: false,
        canDevelop: false,
        canAcquire: false,
        buildCost: 0,
        upgradeCost: 0,
        developCost: 0,
        acquireCost: 0,
      };
    }
    const b = branches[p.position];
    const buildCost = BRANCH_SPECS[1].cost;
    const upCost = b ? upgradeCost(b.level) : 0;
    const ownsHere = !!b && b.ownerId === p.id;
    const enemyHere = !!b && b.ownerId !== p.id;
    const acquireCost = enemyHere
      ? branchValue(b!.level) * ACQUISITION_MULTIPLIER
      : 0;
    return {
      canBuild: !b && p.cash >= buildCost,
      canUpgrade: ownsHere && b!.level < MAX_BRANCH_LEVEL && p.cash >= upCost,
      canDevelop: ownsHere && p.cash >= DEVELOP_COST,
      canAcquire: enemyHere && p.cash >= acquireCost,
      buildCost,
      upgradeCost: upCost,
      developCost: DEVELOP_COST,
      acquireCost,
    };
  },
}));

/** 円を「万」単位で表示。 */
export function formatMan(yen: number): string {
  const man = Math.round(yen / 10000);
  return `¥${man.toLocaleString('ja-JP')}万`;
}

export { MAX_TURN, VICTORY_ASSETS };
