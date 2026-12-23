import { describe, it, expect } from 'vitest';
import { useGameStore } from './gameStore';
import { autoStep } from '@/game/cpu';

// 全社を CPU の考え方（game/cpu.ts）で動かして最後まで戦わせ、
// ルールの数字をいじったときにゲームがこわれていないかを確かめる。
//   SIM_N=200 npx vitest run src/store/balanceSim.test.ts
// 出力の JSON で、倒産・連鎖・逆転の起きやすさの変化を見る。

const s = () => useGameStore.getState();
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function simulate(games: number, maxTurn: 12 | 36) {
  const winner: number[] = [];
  const failed: number[] = [];
  const chained: number[] = [];
  const kept: number[] = [];
  const mult: number[] = [];
  for (let g = 0; g < games; g++) {
    // 日付を種にして、いつ走らせても同じ結果にする
    s().startGame({ maxTurn, daily: `sim-${g}` });
    let fails = 0;
    let chain = 0;
    for (let i = 0; i < 20_000 && s().phase !== 'gameover'; i++) {
      const before = s();
      if (before.phase === 'closing') {
        fails += before.closing!.failures.length;
        chain += before.closing!.failures.filter((f) => f.by).length;
      }
      if (!autoStep(useGameStore.getState)) break;
      for (const p of s().players)
        if (p.cash < 0 || p.debt < 0 || !Number.isFinite(p.cash))
          throw new Error(`game ${g}: ${p.name} cash=${p.cash}`);
    }
    const st = s();
    expect(st.phase).toBe('gameover');
    const half = (id: string) => st.assetHistory[id][maxTurn / 2] ?? 0;
    const leader = st.players.reduce((a, b) =>
      half(b.id) > half(a.id) ? b : a,
    );
    kept.push(leader.id === st.winnerId ? 1 : 0);
    winner.push(st.totalAssets(st.winnerId!));
    failed.push(fails > 0 ? 1 : 0);
    chained.push(chain > 0 ? 1 : 0);
    mult.push(
      Math.max(...st.dominoLog.flatMap((d) => Object.values(d.mult)), 0),
    );
  }
  const result = {
    games,
    maxTurn,
    winnerAssets: Math.round(mean(winner)),
    gamesWithFailure: mean(failed),
    gamesWithChain: mean(chained),
    halfLeaderWins: mean(kept),
    bestMult: Math.round(mean(mult) * 100) / 100,
  };
  console.log(JSON.stringify(result));
  return result;
}

describe('balance simulation', () => {
  const N = Number(process.env.SIM_N) || 20;

  it('3 年勝負：倒産は起きるが毎回ではなく、途中の首位は安泰ではない', () => {
    const r = simulate(N, 36);
    expect(r.gamesWithFailure).toBeGreaterThan(0.3);
    expect(r.gamesWithChain).toBeGreaterThan(0);
    expect(r.halfLeaderWins).toBeGreaterThan(0.2);
    expect(r.halfLeaderWins).toBeLessThan(0.8);
    expect(r.winnerAssets).toBeGreaterThan(100_000_000);
    expect(r.winnerAssets).toBeLessThan(800_000_000);
  }, 120_000);

  it('1 年決戦：短くても、線の倍率が育つ', () => {
    const r = simulate(N, 12);
    expect(r.gamesWithFailure).toBeGreaterThan(0.1);
    expect(r.bestMult).toBeGreaterThan(1.8);
    expect(r.winnerAssets).toBeGreaterThan(20_000_000);
  }, 120_000);
});
