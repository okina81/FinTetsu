import type { Branch, GameConfig, LogEntry, Player } from '@/game/types';

/**
 * 実績システム（ゲーム設計 実装タスク：実績・戦績）。
 *
 * gameStore 本体は変更しない方針のため、ゲーム終了（phase: 'gameover'）時点の
 * 状態を「スナップショット」として受け取り、純粋関数で実績を判定する。
 * useRecords フックが gameStore を購読してスナップショットを組み立て、
 * recordsStore に記録を委ねる。
 */

/** 実績判定・戦績集計に必要な、ゲーム終了時点のスナップショット。 */
export type GameSnapshot = {
  /** 自分（人間プレイヤー）の id。既定は 'p1'。 */
  selfId: string;
  players: Player[];
  branches: Record<string, Branch>;
  log: LogEntry[];
  config: GameConfig;
  /** 勝者 id（gameStore の winnerId）。 */
  winnerId: string | null;
  /** 総資産（gameStore.totalAssets 相当・全プレイヤー分）。 */
  totalAssets: Record<string, number>;
};

/** 実績 1 件の定義。判定は snapshot のみを見る純粋関数。 */
export type Achievement = {
  id: string;
  icon: string;
  title: string;
  description: string;
  /** 累計戦績（RecordsState）も合わせて見たい判定のため、cumulative も渡す。 */
  isUnlocked: (
    snapshot: GameSnapshot,
    cumulative: CumulativeForCheck,
  ) => boolean;
};

/** 実績判定に使う、集計後の累計戦績（一部）。recordsStore と循環しないよう最小限だけ渡す。 */
export type CumulativeForCheck = {
  /** このゲームより前の通算勝利数。 */
  winsBefore: number;
  /** このゲームより前に自分が倒産したことがあるか。 */
  hasBankruptedBefore: boolean;
};

const VICTORY_ASSETS = 100_000_000;

/** 自分（selfId）の Player を取得する。 */
function selfOf(s: GameSnapshot): Player | undefined {
  return s.players.find((p) => p.id === s.selfId);
}

/** 自分が勝者かどうか。 */
function didWin(s: GameSnapshot): boolean {
  return !!s.winnerId && s.winnerId === s.selfId;
}

/** 自分が保有する拠点数。 */
function myBranchCount(s: GameSnapshot): number {
  return Object.values(s.branches).filter((b) => b.ownerId === s.selfId).length;
}

/** 自分が保有する拠点の最高レベル。 */
function myMaxBranchLevel(s: GameSnapshot): number {
  return Object.values(s.branches).reduce(
    (max, b) => (b.ownerId === s.selfId ? Math.max(max, b.level) : max),
    0,
  );
}

/** 自分の log エントリのみ抽出。 */
function myLogs(s: GameSnapshot): LogEntry[] {
  return s.log.filter((e) => e.playerId === s.selfId);
}

/** 自分が一度でも借入した（'loan' カテゴリで借入を行った）ログがあるか。 */
function hasBorrowed(s: GameSnapshot): boolean {
  return myLogs(s).some(
    (e) => e.category === 'loan' && e.text.includes('借入'),
  );
}

/** 自分が行った買収（M&A）の回数。log の text に「買収」を含む自分の trade エントリ数。 */
function acquisitionCount(s: GameSnapshot): number {
  return myLogs(s).filter((e) => e.text.includes('買収')).length;
}

/** 総資産1億円到達での勝利か（システムログに「総資産1億円」を含む）。 */
function wonByAssets(s: GameSnapshot): boolean {
  if (!didWin(s)) return false;
  return s.log.some(
    (e) => e.category === 'system' && e.text.includes('総資産1億円'),
  );
}

/** 全社倒産（ライバル全滅）による勝利か。 */
function wonByLastStanding(s: GameSnapshot): boolean {
  if (!didWin(s)) return false;
  return s.log.some(
    (e) => e.category === 'system' && e.text.includes('全社倒産'),
  );
}

/** 実績定義一覧（12 個）。 */
export const ACHIEVEMENTS: Achievement[] = [
  {
    id: 'first-win',
    icon: '🥇',
    title: '初勝利',
    description: '初めてゲームに勝利する',
    isUnlocked: (s, c) => didWin(s) && c.winsBefore + 1 >= 1,
  },
  {
    id: 'win-3',
    icon: '🏅',
    title: '3勝達成',
    description: '通算3勝を達成する',
    isUnlocked: (s, c) => didWin(s) && c.winsBefore + 1 >= 3,
  },
  {
    id: 'win-10',
    icon: '👑',
    title: '10勝達成',
    description: '通算10勝を達成する',
    isUnlocked: (s, c) => didWin(s) && c.winsBefore + 1 >= 10,
  },
  {
    id: 'rich-tycoon',
    icon: '💰',
    title: '大富豪',
    description: '総資産1億円を達成して勝利する',
    isUnlocked: (s) => wonByAssets(s),
  },
  {
    id: 'last-standing',
    icon: '🛡️',
    title: '最後の生き残り',
    description: 'ライバル企業を全社倒産させて勝利する',
    isUnlocked: (s) => wonByLastStanding(s),
  },
  {
    id: 'rail-tycoon',
    icon: '🚄',
    title: '鉄道王',
    description: '1ゲームで拠点を10ヶ所以上出店する',
    isUnlocked: (s) => myBranchCount(s) >= 10,
  },
  {
    id: 'headquarters',
    icon: '🏢',
    title: '本社ビル',
    description: 'Lv5の拠点（本社ビル級）を建てる',
    isUnlocked: (s) => myMaxBranchLevel(s) >= 5,
  },
  {
    id: 'leverage-management',
    icon: '📈',
    title: 'レバレッジ経営',
    description: '借入をした状態で勝利する',
    isUnlocked: (s) => {
      const me = selfOf(s);
      return didWin(s) && !!me && me.debt > 0;
    },
  },
  {
    id: 'debt-free',
    icon: '🧾',
    title: '無借金経営',
    description: '一度も借入せずに勝利する',
    isUnlocked: (s) => didWin(s) && !hasBorrowed(s),
  },
  {
    id: 'from-the-bottom',
    icon: '🔥',
    title: 'どん底から',
    description: '倒産を経験したのち、通算で勝利を収める',
    isUnlocked: (s, c) => didWin(s) && c.hasBankruptedBefore,
  },
  {
    id: 'ma-king',
    icon: '🤝',
    title: 'M&A王',
    description: '1ゲームで2回以上の買収（M&A）を行う',
    isUnlocked: (s) => acquisitionCount(s) >= 2,
  },
  {
    id: 'hard-conqueror',
    icon: '🎖️',
    title: 'むずかしい制覇',
    description: '難易度「むずかしい」で勝利する',
    isUnlocked: (s) => didWin(s) && s.config.difficulty === 'hard',
  },
];

/**
 * スナップショットと累計戦績（判定用の一部）から、今回新たに解除された実績 id 一覧を返す。
 * alreadyUnlocked にすでに含まれる id は対象外（純粋関数・副作用なし）。
 */
export function evaluateAchievements(
  snapshot: GameSnapshot,
  cumulative: CumulativeForCheck,
  alreadyUnlocked: ReadonlySet<string>,
): string[] {
  const newly: string[] = [];
  for (const ach of ACHIEVEMENTS) {
    if (alreadyUnlocked.has(ach.id)) continue;
    if (ach.isUnlocked(snapshot, cumulative)) newly.push(ach.id);
  }
  return newly;
}

export { VICTORY_ASSETS as ACHIEVEMENT_VICTORY_ASSETS };
