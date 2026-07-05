import { useEffect } from 'react';
import { useRecordsStore } from '@/store/recordsStore';
import { ACHIEVEMENTS } from '@/game/achievements';

/** トースト 1 件の表示時間（ms）。この時間が過ぎたら自動で消える。 */
const TOAST_DURATION_MS = 4000;

/**
 * 実績解除トースト（実装タスク：実績システム）。
 * App 直下に常設し、recordsStore.toasts を購読して右上にスタック表示する。
 * 複数同時解除にも対応（縦に積み重なる）。animate-pop-in で登場させ、
 * 一定時間で自動的に消える。
 */
export function AchievementToast() {
  const toasts = useRecordsStore((s) => s.toasts);
  const dismissToast = useRecordsStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) =>
      setTimeout(() => dismissToast(t.toastId), TOAST_DURATION_MS),
    );
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [toasts, dismissToast]);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-3 top-16 z-[80] flex max-w-[88vw] flex-col gap-2 sm:max-w-xs">
      {toasts.map((t) => {
        const ach = ACHIEVEMENTS.find((a) => a.id === t.achievementId);
        if (!ach) return null;
        return (
          <div
            key={t.toastId}
            className="animate-pop-in flex min-w-0 items-center gap-2.5 rounded-pop border-2 border-finance-gold bg-blueberry-700 px-4 py-2.5 shadow-pop-lg"
          >
            <span className="text-2xl">{ach.icon}</span>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-finance-gold">
                🏆 実績解除
              </div>
              <div className="truncate text-sm font-bold text-off-white">
                {ach.title}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
