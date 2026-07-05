import { describe, it, expect } from 'vitest';
import { useGameStore } from './gameStore';
import { pickMove, decideAction } from '@/hooks/useCpuController';

// バランス検証シミュレーション（スモークテスト兼用）。
// 全プレイヤーを CPU ロジック（useCpuController の pickMove / decideAction を
// そのまま共有）で動かし、フル対戦を N 回回して終局資産・倒産件数・
// 取引/買掛の発生頻度・目的地到着回数を観測する。
// 数値をいじったら `npx vitest run src/store/balanceSim.test.ts` を実行し、
// stdout の JSON でバランスの変化を確認する。

const s = () => useGameStore.getState();

describe('balance simulation', () => {
  it('20 games', () => {
    const N = 20;
    let totalBankrupt = 0;
    let totalCreditsSeen = 0;
    let feePayments = 0;
    let arrivals = 0;
    let sumWinnerAssets = 0;
    let sumTopCash = 0;
    let richWins = 0;
    let lastStanding = 0;
    let sumMaxDebt = 0;
    const finalAssets: number[] = [];

    for (let g = 0; g < N; g++) {
      s().reset();
      let guard = 0;
      let prevCredits = 0;
      let maxDebt = 0;
      while (s().phase !== 'gameover' && guard++ < 5000) {
        const st = s();
        if (st.phase === 'roll') st.rollDice();
        else if (st.phase === 'move' && st.pendingSteps.length === 0) {
          const opt = pickMove(st);
          if (opt) st.moveAlongPath(opt.path.slice(1));
          else st.commitStep(); // 進めない詰みは commit で強制消化（保険）
        } else if (st.phase === 'move' && st.pendingSteps.length > 0) {
          const before = s().destination;
          st.commitStep();
          if (s().destination !== before) arrivals++;
          if (s().credits.length > prevCredits) totalCreditsSeen++;
          prevCredits = s().credits.length;
          if (s().message.includes('取引')) feePayments++;
        } else if (st.phase === 'event') st.applyEventCard();
        else if (st.phase === 'action') {
          decideAction(st);
          for (const p of s().players) maxDebt = Math.max(maxDebt, p.debt);
          s().endTurn();
        }
      }
      const st = s();
      totalBankrupt += st.players.filter((p) => p.bankrupt).length;
      const assets = st.players.map((p) => st.totalAssets(p.id));
      finalAssets.push(...assets);
      const winner = st.players.find((p) => p.id === st.winnerId);
      if (winner) sumWinnerAssets += st.totalAssets(winner.id);
      sumTopCash += Math.max(...st.players.map((p) => p.cash));
      if (st.message.includes('1億円')) richWins++;
      if (st.message.includes('全社倒産')) lastStanding++;
      sumMaxDebt += maxDebt;
    }

    const avg = (xs: number[]) =>
      Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
    const result = {
      games: N,
      avgWinnerAssets: Math.round(sumWinnerAssets / N),
      avgFinalAssets: avg(finalAssets),
      avgTopCash: Math.round(sumTopCash / N),
      bankruptPerGame: totalBankrupt / N,
      feePaymentsPerGame: feePayments / N,
      creditEventsPerGame: totalCreditsSeen / N,
      arrivalsPerGame: arrivals / N,
      avgMaxDebt: Math.round(sumMaxDebt / N),
      richWins,
      lastStanding,
    };
    console.log(JSON.stringify(result, null, 2));

    // バランス目標（緩めの範囲チェック）。連鎖倒産が売りなので発火を担保し、
    // かつ理不尽にならない帯に収める。乱数依存で 20 ゲームでは分散が大きいため、
    // 下限は控えめに取り CI で flaky にならないようにする（狙いの中心値は
    // 0.3 前後・実測は概ね 0.15〜0.35 のレンジで安定）。
    expect(result.bankruptPerGame).toBeGreaterThanOrEqual(0.15);
    expect(result.bankruptPerGame).toBeLessThanOrEqual(2.0);
    expect(result.creditEventsPerGame).toBeGreaterThanOrEqual(25);
    expect(result.avgWinnerAssets).toBeGreaterThanOrEqual(35_000_000);
    expect(result.avgWinnerAssets).toBeLessThanOrEqual(130_000_000);
  }, 120_000);
});
