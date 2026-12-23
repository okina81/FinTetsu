import { describe, it, expect } from 'vitest';
import {
  ACHIEVEMENTS,
  evaluateAchievements,
  type GameSnapshot,
} from './achievements';
import type { Branch, GameConfig, LogEntry, Player } from './types';

/** テスト用の最小プレイヤーを組み立てるヘルパー。 */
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

const baseConfig: GameConfig = {
  playerName: 'あなた',
  cpuCount: 3,
  difficulty: 'normal',
  maxTurn: 36,
};

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  const players: Player[] = overrides.players ?? [
    makePlayer({ id: 'p1' }),
    makePlayer({ id: 'p2', isCpu: true }),
  ];
  return {
    selfId: 'p1',
    players,
    branches: {},
    log: [],
    dominoLog: [],
    config: baseConfig,
    winnerId: null,
    totalAssets: {},
    ...overrides,
  };
}

function log(
  text: string,
  category: LogEntry['category'],
  playerId?: string,
): LogEntry {
  return { id: Math.random(), turn: 1, text, category, playerId };
}

describe('achievements: evaluateAchievements', () => {
  it('未勝利では勝利系実績は解除されない', () => {
    const snap = makeSnapshot({ winnerId: null });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).not.toContain('first-win');
    expect(unlocked).not.toContain('debt-free');
  });

  it('初勝利で first-win が解除される（3勝・10勝はまだ）', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('first-win');
    expect(unlocked).not.toContain('win-3');
    expect(unlocked).not.toContain('win-10');
  });

  it('通算3勝目で win-3 が解除される', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 2, hasBankruptedBefore: false },
      new Set(['first-win']),
    );
    expect(unlocked).toContain('win-3');
    expect(unlocked).not.toContain('win-10');
  });

  it('通算10勝目で win-10 が解除される', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 9, hasBankruptedBefore: false },
      new Set(['first-win', 'win-3']),
    );
    expect(unlocked).toContain('win-10');
  });

  it('総資産1億円以上での勝利で rich-tycoon が解除される', () => {
    const snap = makeSnapshot({
      winnerId: 'p1',
      totalAssets: { p1: 100_000_000 },
    });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('rich-tycoon');
  });

  it('総資産が1億円に届かない勝利では rich-tycoon は解除されない', () => {
    const snap = makeSnapshot({
      winnerId: 'p1',
      totalAssets: { p1: 99_999_999 },
    });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).not.toContain('rich-tycoon');
  });

  it('全社倒産ログで last-standing が解除される', () => {
    const snap = makeSnapshot({
      winnerId: 'p1',
      log: [log('ライバルが全社倒産！ あなた の勝利', 'system')],
    });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('last-standing');
  });

  it('拠点10ヶ所以上で rail-tycoon が解除される', () => {
    const branches: Record<string, Branch> = {};
    for (let i = 0; i < 10; i++) {
      branches[`city${i}`] = { ownerId: 'p1', level: 1 };
    }
    const snap = makeSnapshot({ branches });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('rail-tycoon');
  });

  it('拠点が9ヶ所以下では rail-tycoon は解除されない', () => {
    const branches: Record<string, Branch> = {};
    for (let i = 0; i < 9; i++) {
      branches[`city${i}`] = { ownerId: 'p1', level: 1 };
    }
    const snap = makeSnapshot({ branches });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).not.toContain('rail-tycoon');
  });

  it('Lv5拠点保有で headquarters が解除される', () => {
    const snap = makeSnapshot({
      branches: { tokyo: { ownerId: 'p1', level: 5 } },
    });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('headquarters');
  });

  it('借入ありで勝利すると leverage-management が解除される', () => {
    const snap = makeSnapshot({
      winnerId: 'p1',
      players: [
        makePlayer({ id: 'p1', debt: 1_000_000 }),
        makePlayer({ id: 'p2', isCpu: true }),
      ],
    });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('leverage-management');
  });

  it('借入なしで勝利すると debt-free が解除される（loan ログなし）', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('debt-free');
  });

  it('一度でも借りると debt-free は解除されない（勝利時に完済していても）', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    snap.players = snap.players.map((p) => ({ ...p, borrowed: true }));
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).not.toContain('debt-free');
  });

  it('倒産経験後の勝利で from-the-bottom が解除される', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: true },
      new Set(),
    );
    expect(unlocked).toContain('from-the-bottom');
  });

  it('倒産経験がなければ from-the-bottom は解除されない', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).not.toContain('from-the-bottom');
  });

  it('買収が2回以上で ma-king が解除される', () => {
    const snap = makeSnapshot({});
    snap.players = snap.players.map((p) => ({ ...p, acquired: 2 }));
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('ma-king');
  });

  it('買収が1回だけでは ma-king は解除されない', () => {
    const snap = makeSnapshot({});
    snap.players = snap.players.map((p) => ({ ...p, acquired: 1 }));
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).not.toContain('ma-king');
  });

  it('他人の買収ログはカウントしない（自分の playerId のみ集計）', () => {
    const snap = makeSnapshot({
      log: [
        log(
          '🤝 イケイケ商事 は 大阪 の あなた の拠点を ¥500万 で買収！',
          'trade',
          'p2',
        ),
        log(
          '🤝 イケイケ商事 は 名古屋 の 堅実物産 の拠点を ¥300万 で買収！',
          'trade',
          'p2',
        ),
      ],
    });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).not.toContain('ma-king');
  });

  it('難易度 hard での勝利で hard-conqueror が解除される', () => {
    const snap = makeSnapshot({
      winnerId: 'p1',
      config: { ...baseConfig, difficulty: 'hard' },
    });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).toContain('hard-conqueror');
  });

  it('難易度 normal での勝利では hard-conqueror は解除されない', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(),
    );
    expect(unlocked).not.toContain('hard-conqueror');
  });

  it('既に解除済みの実績は再度返さない', () => {
    const snap = makeSnapshot({ winnerId: 'p1' });
    const unlocked = evaluateAchievements(
      snap,
      { winsBefore: 0, hasBankruptedBefore: false },
      new Set(['first-win', 'debt-free']),
    );
    expect(unlocked).not.toContain('first-win');
    expect(unlocked).not.toContain('debt-free');
  });

  it('全実績定義が一意な id を持つ', () => {
    const ids = ACHIEVEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(12);
  });

  it('倍率・再建・日替わりの実績は、条件を満たした勝負だけで解除される', () => {
    const run = (over: Partial<GameSnapshot>) =>
      evaluateAchievements(
        makeSnapshot({ winnerId: 'p1', ...over }),
        { winsBefore: 0, hasBankruptedBefore: false },
        new Set(),
      );
    const entry = (mult: number) => ({
      turn: 3,
      income: { p1: 1 },
      paid: { p1: 0 },
      mult: { p1: mult },
      failed: [],
    });
    expect(run({ dominoLog: [entry(2.2)] })).toContain('domino-master');
    expect(run({ dominoLog: [entry(2.1)] })).not.toContain('domino-master');
    const revived = [makePlayer({ id: 'p1', revived: true })];
    expect(run({ players: revived })).toContain('phoenix');
    expect(run({})).not.toContain('phoenix');
    expect(run({ config: { ...baseConfig, daily: '2026-12-24' } })).toContain(
      'daily-winner',
    );
  });
});
