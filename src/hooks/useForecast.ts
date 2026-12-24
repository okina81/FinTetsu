import { useMemo } from 'react';
import { useGameStore } from '@/store/gameStore';
import type { ClosingReport } from '@/game/domino';

/** 「いまのまま次の集金日が来たら」の見通し。盤面が変わったときだけ計算し直す。 */
export function useForecast(): ClosingReport {
  const turn = useGameStore((s) => s.turn);
  const players = useGameStore((s) => s.players);
  const branches = useGameStore((s) => s.branches);
  const lines = useGameStore((s) => s.lines);
  const credits = useGameStore((s) => s.credits);
  const economy = useGameStore((s) => s.economy);
  const develop = useGameStore((s) => s.develop);
  return useMemo(
    () => useGameStore.getState().forecast(),
    // 計算に使う状態だけを並べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [turn, players, branches, lines, credits, economy, develop],
  );
}

/** 見通しのうち、その会社に線から入る額。 */
export const lineIncome = (r: ClosingReport, id: string): number =>
  r.accounts.find((a) => a.playerId === id)?.income ?? 0;
