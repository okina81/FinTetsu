import type { ReactNode } from 'react';

/** 文章のかわりに、形で伝える小さな図。読み上げには label を渡す。 */

/** 集金日まで、あと何か月か。めくっていない月だけ色がつく。 */
export function MonthPips({ left }: { left: number }) {
  return (
    <span
      role="img"
      aria-label={left === 0 ? '今月末' : `あと${left}か月`}
      className="inline-flex items-center gap-0.5"
    >
      {[2, 1, 0].map((i) => (
        <span
          key={i}
          className={`h-4 w-3 rounded-[3px] border-t-4 sm:h-5 sm:w-4 ${
            i <= left
              ? left === 0
                ? 'animate-pulse border-[#a3161f] bg-minus'
                : 'border-frame-dark bg-white shadow-[inset_0_0_0_1.5px_#1f4fb0]'
              : 'border-slate-300 bg-slate-200'
          }`}
        />
      ))}
    </span>
  );
}

/** いつ払うか。左はしが今、右はしが集金日。 */
export function PayWhen({ left, at }: { left: number; at: 'now' | 'closing' }) {
  const n = left + 2;
  const hit = at === 'now' ? 0 : n - 1;
  return (
    <span
      role="img"
      aria-label={at === 'now' ? 'いま払う' : `${left + 1}か月後に払う`}
      className="my-1 flex items-center justify-center"
    >
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="flex items-center">
          {i > 0 && <span className="h-1 w-4 bg-slate-300 sm:w-6" />}
          {i === hit ? (
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-minus font-display text-sm text-white shadow-[0_0_0_3px_#ffd0cc]">
              ￥
            </span>
          ) : (
            <span className="h-3 w-3 rounded-full bg-slate-300" />
          )}
        </span>
      ))}
    </span>
  );
}

/** 景気。右上がりの棒が、好況ほど多くともる。 */
export function EconomyBars({ level }: { level: number }) {
  const color = level <= 2 ? 'bg-minus' : level >= 4 ? 'bg-good' : 'bg-frame';
  return (
    <span className="flex items-end gap-0.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          style={{ height: 4 + i * 3 }}
          className={`w-2 rounded-sm ${i <= level ? color : 'bg-slate-300'}`}
        />
      ))}
      <span
        className={`ml-0.5 font-display text-base leading-none ${level <= 2 ? 'text-minus' : level >= 4 ? 'text-good' : 'text-frame'}`}
      >
        {level <= 2 ? '↘' : level >= 4 ? '↗' : '→'}
      </span>
    </span>
  );
}

/** ボタンのすみに付ける、対応するキー。マウスとキーボードのときだけ出す。 */
export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd
      aria-hidden="true"
      className="hidden rounded border border-b-[3px] border-slate-400 bg-white px-1.5 font-sans text-[11px] leading-4 text-ink-soft [@media(pointer:fine)]:inline-block"
    >
      {children}
    </kbd>
  );
}
