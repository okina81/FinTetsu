import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '@/store/gameStore';
import { adviceFor, HELPER, helperView } from './advisor';
import { autoStep, personaOf } from './cpu';
import type { Difficulty } from './types';

const s = () => useGameStore.getState();
const mine = () => !s().players[s().currentPlayerIndex].isCpu;

/** 自分の席だけを手伝いの社長に任せて、最後まで遊ぶ。順位を返す。 */
function play(difficulty: Difficulty, n: number): number {
  s().startGame({ maxTurn: 12, difficulty, daily: `help-${n}` });
  // きょうの決戦は強さが固定なので、入れなおす
  useGameStore.setState({ config: { ...s().config, difficulty } });
  for (let i = 0; i < 8000 && s().phase !== 'gameover'; i++) {
    const step = mine()
      ? autoStep(
          () => helperView(s()),
          () => HELPER,
        )
      : autoStep(useGameStore.getState, personaOf);
    if (!step) break;
  }
  expect(s().phase).toBe('gameover');
  const me = s().players[0];
  return (
    1 +
    s().players.filter((p) => s().totalAssets(p.id) > s().totalAssets(me.id))
      .length
  );
}

describe('おまかせ', () => {
  beforeEach(() => s().reset());

  it('損をするかもしれない強気の線は使わない', () => {
    play('easy', 0);
    const text = s()
      .log.filter((e) => e.playerId === 'p1')
      .map((e) => e.text)
      .join('\n');
    expect(text).not.toMatch(/強気の線で結んだ/);
  });

  it('どの強さでも、最後まで進み、ふつうに戦える', () => {
    const N = Number(process.env.SIM_N) || 12;
    for (const d of ['easy', 'normal', 'hard'] as const) {
      const ranks = Array.from({ length: N }, (_, i) => play(d, i));
      const win = ranks.filter((r) => r === 1).length / N;
      const avg = ranks.reduce((a, b) => a + b, 0) / N;
      console.log(JSON.stringify({ d, win, avg }));
      expect(avg).toBeLessThan(3.4);
    }
  }, 60_000);
});

describe('おすすめ', () => {
  beforeEach(() => s().reset());

  it('調べるだけで、ゲームは動かさない', () => {
    s().startGame({ maxTurn: 12, daily: 'look' });
    for (let i = 0; i < 400 && s().phase !== 'gameover'; i++) {
      if (mine()) {
        const before = s();
        const a = adviceFor(before);
        expect(s()).toBe(before);
        if (before.phase === 'action') expect(a.station).toBeDefined();
        if (before.phase === 'pay') expect(a.pay).toBeDefined();
        if (before.phase === 'square') expect(a.square).toBeDefined();
      }
      autoStep(useGameStore.getState);
    }
  });
});
