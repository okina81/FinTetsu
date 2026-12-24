import { useEffect, useRef } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useRecordsStore } from '@/store/recordsStore';
import type { GameSnapshot } from '@/game/achievements';

/** 人間プレイヤーの id（gameStore.makePlayers と同じ規約）。 */
const SELF_ID = 'p1';

/**
 * gameStore の phase が 'gameover' になった瞬間を検知し、戦績・実績を
 * recordsStore に 1 回だけ記録する（gameStore 本体は読み取り専用で購読するのみ、
 * ロジック変更は一切行わない）。
 *
 * 二重集計防止：同一ゲーム（gameover に至った 1 回）につき 1 度だけ記録する。
 * reset / startGame で phase が 'gameover' 以外に戻ったら、次の gameover を
 * 新しいゲームとして扱えるようフラグを解除する。
 */
export function useRecords(): void {
  const recordedRef = useRef(false);

  useEffect(() => {
    const handle = () => {
      const s = useGameStore.getState();
      if (s.phase === 'gameover' && !s.config.lesson) {
        if (recordedRef.current) return; // 同一ゲームでの二重集計を防止
        recordedRef.current = true;
        const snapshot: GameSnapshot = {
          selfId: SELF_ID,
          players: s.players,
          branches: s.branches,
          log: s.log,
          dominoLog: s.dominoLog,
          config: s.config,
          winnerId: s.winnerId,
          totalAssets: Object.fromEntries(
            s.players.map((p) => [p.id, s.totalAssets(p.id)]),
          ),
        };
        useRecordsStore.getState().recordGameEnd(snapshot);
      } else {
        recordedRef.current = false; // reset / startGame で解除
      }
    };

    handle();
    const unsub = useGameStore.subscribe(handle);
    return unsub;
  }, []);
}
