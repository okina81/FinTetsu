import { useGameStore } from '@/store/gameStore';
import { sfx } from '@/audio/sfx';
import { neighborsOf } from './pathfind';

/** 隣のマスへ 1 歩。来た方向なら 1 マス戻る（行き止まりでは折り返して進む）。 */
export function stepOrBack(to: string): void {
  const s = useGameStore.getState();
  if (s.phase !== 'move' || s.pendingSteps.length > 0) return;
  const here = s.movePath[s.movePath.length - 1];
  if (
    s.movePath[s.movePath.length - 2] === to &&
    neighborsOf(here).length > 1
  ) {
    s.stepBack();
    sfx.step();
  } else s.moveStep(to);
}
