import { describe, it, expect, beforeEach } from 'vitest';
import { useRecordsStore } from './recordsStore';
import type { GameSnapshot } from '@/game/achievements';
import type { GameConfig, Player } from '@/game/types';

const s = () => useRecordsStore.getState();

const config: GameConfig = {
  playerName: 'あなた',
  cpuCount: 3,
  difficulty: 'normal',
  maxTurn: 36,
};

function makePlayer(overrides: Partial<Player> & { id: string }): Player {
  return {
    name: overrides.id,
    color: '#3dc6ff',
    isCpu: false,
    position: 'tokyo',
    cash: 0,
    debt: 0,
    bankrupt: false,
    revived: false,
    insured: false,
    boosted: false,
    dx: 0,
    saas: false,
    cards: [],
    skip: 0,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    selfId: 'p1',
    players: [makePlayer({ id: 'p1' }), makePlayer({ id: 'p2', isCpu: true })],
    branches: {},
    log: [],
    dominoLog: [],
    config,
    winnerId: null,
    totalAssets: { p1: 0, p2: 0 },
    ...overrides,
  };
}

describe('recordsStore', () => {
  beforeEach(() => {
    s().resetRecords();
  });

  it('勝利すると playCount と winCount が増える', () => {
    s().recordGameEnd(makeSnapshot({ winnerId: 'p1' }));
    expect(s().records.playCount).toBe(1);
    expect(s().records.winCount).toBe(1);
  });

  it('敗北時は playCount のみ増える', () => {
    s().recordGameEnd(makeSnapshot({ winnerId: 'p2' }));
    expect(s().records.playCount).toBe(1);
    expect(s().records.winCount).toBe(0);
  });

  it('難易度別勝利数が正しく積み上がる', () => {
    s().recordGameEnd(
      makeSnapshot({
        winnerId: 'p1',
        config: { ...config, difficulty: 'hard' },
      }),
    );
    expect(s().records.winsByDifficulty.hard).toBe(1);
    expect(s().records.winsByDifficulty.normal).toBe(0);
  });

  it('最高総資産・最多拠点数は最大値で更新される', () => {
    s().recordGameEnd(
      makeSnapshot({
        totalAssets: { p1: 5_000_000, p2: 0 },
        branches: { a: { ownerId: 'p1', level: 1 } },
      }),
    );
    s().recordGameEnd(
      makeSnapshot({
        totalAssets: { p1: 3_000_000, p2: 0 },
        branches: {},
      }),
    );
    expect(s().records.maxAssets).toBe(5_000_000);
    expect(s().records.maxBranches).toBe(1);
  });

  it('自分が倒産した回数が加算され、以後の hasBankrupted が true になる', () => {
    s().recordGameEnd(
      makeSnapshot({
        dominoLog: [
          { turn: 3, income: {}, paid: {}, mult: {}, failed: ['p1'] },
          { turn: 6, income: {}, paid: {}, mult: {}, failed: ['p2'] },
        ],
        players: [
          makePlayer({ id: 'p1', revived: true }),
          makePlayer({ id: 'p2', isCpu: true }),
        ],
        winnerId: 'p2',
      }),
    );
    expect(s().records.bankruptCount).toBe(1);
    expect(s().records.hasBankrupted).toBe(true);
  });

  it('新規解除された実績 id が返り、unlockedAchievements に積まれる', () => {
    const unlocked = s().recordGameEnd(makeSnapshot({ winnerId: 'p1' }));
    expect(unlocked).toContain('first-win');
    expect(s().records.unlockedAchievements).toContain('first-win');
  });

  it('同じ実績は2回目以降トーストに積まれない', () => {
    s().recordGameEnd(makeSnapshot({ winnerId: 'p1' }));
    const secondUnlocked = s().recordGameEnd(makeSnapshot({ winnerId: 'p1' }));
    expect(secondUnlocked).not.toContain('first-win');
  });

  it('resetRecords で戦績・トーストが初期化される', () => {
    s().recordGameEnd(makeSnapshot({ winnerId: 'p1' }));
    s().resetRecords();
    expect(s().records.playCount).toBe(0);
    expect(s().records.winCount).toBe(0);
    expect(s().records.unlockedAchievements).toEqual([]);
    expect(s().toasts).toEqual([]);
  });

  it('「きょうの決戦」は、日付ごとに一番よい成績が残る', () => {
    const play = (p1: number) =>
      s().recordGameEnd(
        makeSnapshot({
          config: { ...config, daily: '2026-12-24' },
          totalAssets: { p1, p2: 500 },
        }),
      );
    play(400);
    play(900);
    play(100);
    expect(s().records.daily).toEqual({
      '2026-12-24': { rank: 1, assets: 900 },
    });
  });
});
