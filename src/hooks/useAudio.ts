import { useEffect } from 'react';
import { skipping } from '@/store/narrator';
import { useGameStore, type GameStore } from '@/store/gameStore';
import { sfx, unlockAudio } from '@/audio/sfx';
import { startBgm, stopBgm } from '@/audio/bgm';

const SQUARE_SOUND = {
  plus: sfx.plus,
  minus: sfx.minus,
  card: sfx.card,
  airport: sfx.whistle,
  spa: sfx.reveal,
  shop: sfx.card,
  lottery: sfx.reveal,
} as const;

/**
 * ゲーム状態の遷移を購読して効果音を鳴らし、初回操作で BGM を開始する。
 * ブラウザの自動再生制限に従い、AudioContext は最初のユーザー操作で起動する。
 */
export function useAudio(): void {
  useEffect(() => {
    // --- 状態遷移 → 効果音 ---
    let prev = useGameStore.getState();
    const levelSig = (s: GameStore) => {
      let v = 0;
      for (const k in s.branches) v += s.branches[k].level;
      for (const k in s.develop) v += s.develop[k];
      return v;
    };

    const unsub = useGameStore.subscribe((next) => {
      if (skipping.on && next.phase !== 'gameover') {
        prev = next;
        return;
      }
      if (prev.dice == null && next.dice != null) sfx.dice();

      if (prev.phase !== next.phase) {
        if (next.phase === 'event' && next.activeCard) {
          sfx.event(next.activeCard.category);
        } else if (next.phase === 'square' && next.square) {
          SQUARE_SOUND[next.square.kind]();
        } else if (next.phase === 'arrival') {
          sfx.goal();
        } else if (next.phase === 'settlement') {
          sfx.paper();
        } else if (next.phase === 'sos') {
          sfx.alarm();
        } else if (prev.phase === 'pay') {
          sfx.fee();
        } else if (prev.phase === 'move' && next.phase === 'action') {
          sfx.arrive();
        } else if (next.phase === 'gameover') {
          sfx.win();
        }
      }

      if (next.duel && next.duel !== prev.duel) sfx.duel(next.duel.outcome);
      if (
        next.square?.kind === 'lottery' &&
        next.square.prize &&
        prev.square?.kind === 'lottery' &&
        !prev.square.prize
      )
        sfx[next.square.prize.rank <= 3 ? 'goal' : 'plus']();

      if (next.lines.length > prev.lines.length && prev.phase === 'link')
        sfx.link();

      const me = next.players[next.currentPlayerIndex];
      if (
        next.phase === 'roll' &&
        me &&
        !me.isCpu &&
        (prev.phase !== 'roll' ||
          prev.currentPlayerIndex !== next.currentPlayerIndex)
      )
        sfx.whistle();

      // 支店の設立／強化／育成（レベル和の増加）
      if (levelSig(next) > levelSig(prev)) sfx.build();

      prev = next;
    });

    // --- 初回操作で AudioContext 起動 + BGM 開始 ---
    let unlocked = false;
    const unlock = () => {
      if (unlocked) return;
      unlocked = true;
      unlockAudio();
      startBgm();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);

    // --- ボタンクリックに UI 音 ---
    const onClick = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && el.closest('button')) sfx.click();
    };
    window.addEventListener('click', onClick);

    return () => {
      unsub();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('click', onClick);
      stopBgm();
    };
  }, []);
}
