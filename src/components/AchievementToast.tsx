import { useEffect } from 'react';
import { useRecordsStore } from '@/store/recordsStore';
import { ACHIEVEMENTS } from '@/game/achievements';

/** トースト 1 件の表示時間（ms）。 */
const TOAST_DURATION_MS = 4000;

/** 実績解除のお知らせ。複数同時なら縦に積む。 */
export function AchievementToast() {
  const toasts = useRecordsStore((s) => s.toasts);
  const dismissToast = useRecordsStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) =>
      setTimeout(() => dismissToast(t.toastId), TOAST_DURATION_MS),
    );
    return () => timers.forEach(clearTimeout);
  }, [toasts, dismissToast]);

  return (
    <div className="pointer-events-none fixed right-3 top-3 z-[80] flex max-w-[88vw] flex-col gap-2 sm:max-w-xs">
      {toasts.map((t) => {
        const a = ACHIEVEMENTS.find((x) => x.id === t.achievementId);
        return (
          a && (
            <div
              key={t.toastId}
              className="win win-gold flex animate-pop-in items-center gap-2.5 px-3 py-2"
            >
              <span className="text-2xl">{a.icon}</span>
              <span className="min-w-0">
                <span className="block text-xs text-ink-soft">実績解除</span>
                <span className="block truncate text-sm">{a.title}</span>
              </span>
            </div>
          )
        );
      })}
    </div>
  );
}
