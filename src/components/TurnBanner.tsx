import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '@/store/gameStore';

/** バナー表示時間（ms）。tailwind の banner-pop アニメーション尺と合わせる。 */
const SHOW_MS = 1100;

/**
 * 手番開始の明示バナー（実装タスク 5）。
 * CPU → 人間 の手番切り替わりを検知した瞬間だけ、マップ中央に
 * 「あなたの番！」を大きくポップ表示して自動で消える。
 * CPU の連続手番や人間の連続表示（同一手番内の再レンダー）では出さない。
 */
export function TurnBanner() {
  const phase = useGameStore((s) => s.phase);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const players = useGameStore((s) => s.players);
  const [visible, setVisible] = useState(false);
  const prevKeyRef = useRef<string>('');

  useEffect(() => {
    const me = players[currentPlayerIndex];
    const isHumanRollStart = phase === 'roll' && me && !me.isCpu;
    const key = `${currentPlayerIndex}`;

    if (isHumanRollStart && prevKeyRef.current !== key) {
      setVisible(true);
      const t = setTimeout(() => setVisible(false), SHOW_MS);
      prevKeyRef.current = key;
      return () => clearTimeout(t);
    }
    if (!isHumanRollStart) {
      // 手番が人間でなくなったら、次に人間へ戻った時にまた表示できるようキーを解除
      prevKeyRef.current = '';
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, currentPlayerIndex]);

  if (!visible) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
      <p className="animate-banner-pop rounded-pop border-4 border-finance-gold bg-blueberry-700/95 px-10 py-5 text-center font-display text-3xl text-finance-gold shadow-pop-lg">
        🎲 あなたの番！
      </p>
    </div>
  );
}
