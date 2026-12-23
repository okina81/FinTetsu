import { create } from 'zustand';
import { storage } from '@/lib/persist';
import type { Difficulty } from '@/game/types';
import {
  ACHIEVEMENTS,
  evaluateAchievements,
  wonByAssets,
  wonByLastStanding,
  type GameSnapshot,
} from '@/game/achievements';

/**
 * 戦績記録（実装タスク：実績・戦績）。localStorage に永続化する。
 *
 * gameStore 本体は変更禁止のため、このストアへの記録は useRecords フック
 * （gameStore を購読するだけの薄い層）からのみ行う。recordsStore 自身は
 * gameStore に依存しない（GameSnapshot という素の値だけを受け取る）。
 */

const RECORDS_KEY = 'fintetsu:records:v1';

/** 難易度別の勝利数。 */
export type WinsByDifficulty = Record<Difficulty, number>;

/** 「きょうの決戦」の成績。 */
export type DailyResult = { rank: number; assets: number };

/** 永続化される累計戦績。 */
export type RecordsData = {
  /** 総プレイ回数（ゲーム終了を迎えた回数）。 */
  playCount: number;
  /** 通算勝利数。 */
  winCount: number;
  /** 難易度別の勝利数。 */
  winsByDifficulty: WinsByDifficulty;
  /** 過去最高の総資産（円）。 */
  maxAssets: number;
  /** 1ゲームでの最多拠点数。 */
  maxBranches: number;
  /** 自分が倒産した通算回数。 */
  bankruptCount: number;
  /** 「きょうの決戦」の、日付ごとの最高の成績。 */
  daily: Record<string, DailyResult>;
  /** 総資産1億円以上での勝利の回数。 */
  richWinCount: number;
  /** 全社倒産（ライバル全滅）による勝利の回数。 */
  lastStandingWinCount: number;
  /** 解除済み実績 id 一覧。 */
  unlockedAchievements: string[];
  /** 自分が一度でも倒産したことがあるか（「どん底から」判定用）。 */
  hasBankrupted: boolean;
};

const DEFAULT_RECORDS: RecordsData = {
  playCount: 0,
  winCount: 0,
  winsByDifficulty: { easy: 0, normal: 0, hard: 0 },
  maxAssets: 0,
  maxBranches: 0,
  bankruptCount: 0,
  richWinCount: 0,
  lastStandingWinCount: 0,
  unlockedAchievements: [],
  hasBankrupted: false,
  daily: {},
};

function loadRecords(): RecordsData {
  const saved = storage.getJSON<Partial<RecordsData>>(RECORDS_KEY);
  if (!saved) return { ...DEFAULT_RECORDS };
  return {
    ...DEFAULT_RECORDS,
    ...saved,
    winsByDifficulty: {
      ...DEFAULT_RECORDS.winsByDifficulty,
      ...(saved.winsByDifficulty ?? {}),
    },
    unlockedAchievements: saved.unlockedAchievements ?? [],
  };
}

/** 実績解除トースト 1 件（表示用の一時状態。永続化しない）。 */
export type AchievementToastItem = {
  /** トースト自体の一意 id（同じ実績が理論上複数回積まれても区別できるように）。 */
  toastId: number;
  achievementId: string;
};

let toastSeq = 0;

export type RecordsStore = {
  records: RecordsData;
  /** 表示待ちの実績解除トースト。 */
  toasts: AchievementToastItem[];
  /** 直近の recordGameEnd で新規解除された実績 id（ResultOverlay のバッジ表示用）。 */
  lastGameUnlocks: string[];
  /**
   * ゲーム終了（gameover）を 1 回だけ記録する。
   * 累計戦績を更新し、新規解除された実績があればトーストに積んで id を返す。
   */
  recordGameEnd: (snapshot: GameSnapshot) => string[];
  /** トーストを 1 件消す（表示終了時に呼ぶ）。 */
  dismissToast: (toastId: number) => void;
  /** 開発・デバッグ用：戦績を初期化する。 */
  resetRecords: () => void;
};

export const useRecordsStore = create<RecordsStore>((set, get) => ({
  records: loadRecords(),
  toasts: [],
  lastGameUnlocks: [],

  recordGameEnd: (snapshot) => {
    const prev = get().records;
    const won = !!snapshot.winnerId && snapshot.winnerId === snapshot.selfId;
    const myBranchCount = Object.values(snapshot.branches).filter(
      (b) => b.ownerId === snapshot.selfId,
    ).length;
    const myAssets = snapshot.totalAssets[snapshot.selfId] ?? 0;

    // 倒産は、再建できた 1 回目も数える
    const failures = snapshot.dominoLog.filter((d) =>
      d.failed.includes(snapshot.selfId),
    ).length;
    const { daily } = snapshot.config;
    const rank =
      1 +
      Object.values(snapshot.totalAssets).filter((v) => v > myAssets).length;
    const best = daily ? prev.daily[daily] : undefined;

    // 実績判定は「このゲームより前」の累計を見るため、カウント前の prev を使う。
    const newlyUnlocked = evaluateAchievements(
      snapshot,
      {
        winsBefore: prev.winCount,
        hasBankruptedBefore: prev.hasBankrupted,
      },
      new Set(prev.unlockedAchievements),
    );

    const next: RecordsData = {
      playCount: prev.playCount + 1,
      winCount: prev.winCount + (won ? 1 : 0),
      winsByDifficulty: {
        ...prev.winsByDifficulty,
        [snapshot.config.difficulty]:
          prev.winsByDifficulty[snapshot.config.difficulty] + (won ? 1 : 0),
      },
      maxAssets: Math.max(prev.maxAssets, myAssets),
      maxBranches: Math.max(prev.maxBranches, myBranchCount),
      bankruptCount: prev.bankruptCount + failures,
      richWinCount: prev.richWinCount + (wonByAssets(snapshot) ? 1 : 0),
      lastStandingWinCount:
        prev.lastStandingWinCount + (wonByLastStanding(snapshot) ? 1 : 0),
      unlockedAchievements: [...prev.unlockedAchievements, ...newlyUnlocked],
      hasBankrupted: prev.hasBankrupted || failures > 0,
      daily:
        daily && (!best || myAssets > best.assets)
          ? { ...prev.daily, [daily]: { rank, assets: myAssets } }
          : prev.daily,
    };

    storage.setJSON(RECORDS_KEY, next);
    const newToasts: AchievementToastItem[] = newlyUnlocked.map((id) => ({
      toastId: ++toastSeq,
      achievementId: id,
    }));
    set({
      records: next,
      toasts: [...get().toasts, ...newToasts],
      lastGameUnlocks: newlyUnlocked,
    });
    return newlyUnlocked;
  },

  dismissToast: (toastId) => {
    set({ toasts: get().toasts.filter((t) => t.toastId !== toastId) });
  },

  resetRecords: () => {
    storage.remove(RECORDS_KEY);
    set({ records: { ...DEFAULT_RECORDS }, toasts: [], lastGameUnlocks: [] });
  },
}));

export { RECORDS_KEY };
export { ACHIEVEMENTS };
