import { describe, expect, it } from 'vitest';
import {
  digestOf,
  linesFrom,
  readTime,
  shorten,
  useNarrator,
} from './narrator';
import type { GameStore } from './gameStore';

const state = (cash: number, texts: [string, string][]) =>
  ({
    started: true,
    duel: null,
    players: [
      { id: 'p1', name: 'あなた', isCpu: false, cash },
      { id: 'p2', name: 'イケイケ商事', isCpu: true, cash: 0 },
    ],
    log: texts.map(([text, category], i) => ({
      id: i + 1,
      turn: 1,
      text,
      category,
      playerId: 'p2',
    })),
  }) as unknown as GameStore;

describe('ライバルの実況', () => {
  const before = state(100, []);
  it('大事な出来事だけを、短くして伝える', () => {
    const l = linesFrom(
      state(100, [
        ['イケイケ商事は大阪に「屋台」（50万円）を出した', 'build'],
        ['イケイケ商事は全店パワーアップ（80万円）', 'build'],
        ['🏦 イケイケ商事は銀行から 100万円を借金', 'trade'],
      ]),
      before,
    );
    expect(l.map((x) => x.text)).toEqual([
      'イケイケ商事は大阪に「屋台」を出した',
    ]);
    expect(l[0].mine).toBe(false);
  });
  it('自分に関わることは、細かい数字も動いた額も残す', () => {
    const [l] = linesFrom(
      state(180, [['イケイケ商事はあなたとの線を切った（大阪）', 'trade']]),
      before,
    );
    expect(l).toMatchObject({ mine: true, cash: 80 });
    expect(l.text).toContain('（大阪）');
  });
  it('長い文ほど長く出すが、短すぎも長すぎもしない', () => {
    expect(readTime('短い')).toBe(1800);
    expect(readTime('あ'.repeat(20))).toBe(2800);
    expect(readTime('あ'.repeat(200))).toBe(4800);
    expect(shorten('✈️ 飛んだ')).toBe('飛んだ');
  });
  it('続けて打った手は、同じ店をまとめて 2 行までにする', () => {
    const l = linesFrom(
      state(100, [
        ['イケイケ商事は大阪に「屋台」（50万円）を出した', 'build'],
        ['イケイケ商事は大阪を「本店」（90万円）に拡大', 'build'],
        ['イケイケ商事は奈良と大阪を安心の線で結んだ', 'trade'],
        ['イケイケ商事はあなたの神戸の店を買い取った！', 'trade'],
      ]),
      before,
    );
    expect(digestOf(l).map((x) => x.text)).toEqual([
      'イケイケ商事は大阪を「本店」に拡大',
      'イケイケ商事はあなたの神戸の店を買い取った！',
    ]);
  });
  it('1 行ずつ、順番に出す', () => {
    const line = (id: number) => ({
      id,
      playerId: 'p2',
      text: `${id}`,
      mine: false,
      cash: 0,
    });
    const { say, next, clear } = useNarrator.getState();
    clear();
    say([line(1), line(2)]);
    say([line(3)]);
    const seen: (number | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(useNarrator.getState().line?.id);
      next();
    }
    expect(seen).toEqual([1, 2, 3, undefined]);
  });
});
