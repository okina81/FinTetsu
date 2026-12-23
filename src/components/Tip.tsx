import { useEffect, useState, type ReactNode } from 'react';
import { storage } from '@/lib/persist';
import { Navi } from './Art';

const KEY = 'fintetsu:tips:v1';
const seen = () => storage.getJSON<string[]>(KEY) ?? [];

/** ふくろうの駅長のひとこと。同じ場面でははじめの 1 回だけ出る。 */
export function Tip({ id, children }: { id: string; children: ReactNode }) {
  const [show] = useState(() => !seen().includes(id));
  // 場面を閉じたら「読んだ」ことにする
  useEffect(
    () => () => {
      if (show) storage.setJSON(KEY, [...new Set([...seen(), id])]);
    },
    [show, id],
  );
  if (!show) return null;
  return (
    <p className="mb-2 flex animate-slide-up items-center gap-2 rounded-xl border-2 border-gold bg-[#fff6d2] px-2 py-1 text-left text-sm">
      <Navi mood="happy" className="-my-2 h-14 w-14" />
      <span className="flex-1">{children}</span>
    </p>
  );
}

/** ヒントをもう一度最初から出す。 */
// eslint-disable-next-line react-refresh/only-export-components
export const resetTips = (): void => storage.remove(KEY);
