import { useEffect, useRef } from 'react';
import { useSettingsStore } from '@/store/settingsStore';
import { useViewStore } from '@/store/viewStore';

/** 「ずっとおまかせ」のとき、全員で見る画面を読める長さで閉じる。 */
export function useAutoNext(next: () => void, ms: number): void {
  const on = useViewStore((s) => s.auto === 'on');
  const ref = useRef(next);
  useEffect(() => {
    ref.current = next;
  });
  useEffect(() => {
    if (!on) return;
    const speed = useSettingsStore.getState().gameSpeed || 1;
    const t = setTimeout(() => ref.current(), ms / speed);
    return () => clearTimeout(t);
  }, [on, ms]);
}
