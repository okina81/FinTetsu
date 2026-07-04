import { describe, it } from 'vitest';
import { useGameStore } from './gameStore';
import { graphDistance } from '@/game/pathfind';

// バランス検証シミュレーション（スモークテスト兼用）。
// 全プレイヤーを CPU 相当のロジックで動かし、フル対戦を N 回回して
// 終局資産・倒産件数・取引/買掛の発生頻度・目的地到着回数を観測する。
// 数値をいじったら `npx vitest run src/store/balanceSim.test.ts` を実行し、
// stdout の JSON でバランスの変化を確認する。

const s = () => useGameStore.getState();

/** move フェーズ：目的地に近づく経路をまとめてキューする（CPU 相当）。 */
function cpuMove(): void {
  const st = s();
  const me = st.players[st.currentPlayerIndex];
  const dest = st.destination;
  const options = st.reachableNow();
  const direct = dest && options.find((o) => o.dest === dest);
  if (direct) {
    st.moveAlongPath(direct.path.slice(1));
    return;
  }
  let pool = options;
  if (dest) {
    const scored = pool.map((o) => ({ o, dist: graphDistance(o.dest, dest) }));
    const min = Math.min(...scored.map((x) => x.dist));
    pool = scored.filter((x) => x.dist === min).map((x) => x.o);
  }
  const safe = pool.filter((o) => {
    const b = st.branches[o.dest];
    return !b || b.ownerId === me.id;
  });
  if (safe.length > 0) pool = safe;
  const unowned = pool.filter((o) => !st.branches[o.dest]);
  if (unowned.length > 0) pool = unowned;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  st.moveAlongPath(chosen.path.slice(1));
}

function cpuAction(): void {
  const st = s();
  const me = st.players[st.currentPlayerIndex];
  const a = st.actionAt(me.id);
  const myBranches = Object.values(st.branches).filter(
    (b) => b.ownerId === me.id,
  ).length;
  const afford = (cost: number) => me.cash - cost >= 1_000_000;
  if (!a.saas && myBranches >= 3 && me.cash > 3_000_000) {
    st.toggleSaas();
    return;
  }
  if (a.saas && me.cash < 1_000_000) {
    st.toggleSaas();
    return;
  }
  if (a.canBuild && afford(a.buildCost)) st.buildBranch();
  else if (a.canUpgrade && afford(a.upgradeCost) && Math.random() < 0.9)
    st.upgradeBranch();
  else if (
    a.canInvestDX &&
    myBranches >= 3 &&
    afford(a.dxCost) &&
    Math.random() < 0.7
  )
    st.investDX();
  else if (a.canDevelop && afford(a.developCost) && Math.random() < 0.5)
    st.developCity();
}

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
    const finalAssets: number[] = [];

    for (let g = 0; g < N; g++) {
      s().reset();
      let guard = 0;
      let prevCredits = 0;
      while (s().phase !== 'gameover' && guard++ < 5000) {
        const st = s();
        if (st.phase === 'roll') st.rollDice();
        else if (st.phase === 'move' && st.pendingSteps.length === 0)
          cpuMove();
        else if (st.phase === 'move' && st.pendingSteps.length > 0) {
          const before = s().destination;
          st.commitStep();
          if (s().destination !== before) arrivals++;
          if (s().credits.length > prevCredits) totalCreditsSeen++;
          prevCredits = s().credits.length;
          if (s().message.includes('取引')) feePayments++;
        } else if (st.phase === 'event') st.applyEventCard();
        else if (st.phase === 'action') {
          cpuAction();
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
    }

    const avg = (xs: number[]) =>
      Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
    console.log(
      JSON.stringify(
        {
          games: N,
          avgWinnerAssets: Math.round(sumWinnerAssets / N),
          avgFinalAssets: avg(finalAssets),
          avgTopCash: Math.round(sumTopCash / N),
          bankruptPerGame: totalBankrupt / N,
          feePaymentsPerGame: feePayments / N,
          creditEventsPerGame: totalCreditsSeen / N,
          arrivalsPerGame: arrivals / N,
          richWins,
          lastStanding,
        },
        null,
        2,
      ),
    );
  }, 120_000);
});
