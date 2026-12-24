import { useEffect } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useViewStore } from '@/store/viewStore';

/**
 * 目的地が決まったときの抽選演出を始める。
 * 結果はもうストアで決まっているので、ここでは見せ方だけを扱う。
 * CPU の操作より先に購読させるため、useCpuController の前に呼ぶこと。
 */
export function useCinema(): void {
  useEffect(() => {
    const { setCinema } = useViewStore.getState();
    const offGame = useGameStore.subscribe((s, p) => {
      const opening =
        s.started &&
        s.turn === 1 &&
        s.phase === 'roll' &&
        s.currentPlayerIndex === 0 &&
        (!p.started || p.phase === 'gameover');
      const next =
        s.started &&
        !s.config.lesson &&
        p.phase === 'arrival' &&
        s.phase !== 'arrival';
      // ライバルが着いたときは、抽選をはぶいて結果だけ見せる
      if (s.destination && (opening || next))
        setCinema(
          next && s.players[s.currentPlayerIndex].isCpu ? 'show' : 'spin',
        );
      if ((!s.started && p.started) || s.phase === 'gameover') setCinema(null);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offView = useViewStore.subscribe((v, p) => {
      if (v.cinema === p.cinema) return;
      clearTimeout(timer);
      if (!v.cinema) return;
      const speed = useSettingsStore.getState().gameSpeed || 1;
      timer =
        v.cinema === 'spin'
          ? setTimeout(() => setCinema('show'), 1900 / speed)
          : setTimeout(() => setCinema(null), 3000 / speed);
    });
    return () => {
      offGame();
      offView();
      clearTimeout(timer);
    };
  }, []);
}
