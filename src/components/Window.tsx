import { useEffect, useRef, type ReactNode } from 'react';
import { sfx } from '@/audio/sfx';
import { useInputLayer, type Button } from '@/input/input';
import { Icon, type IconName } from './Art';

/** 入力レイヤーの重なり順。 */
export const Z = {
  board: 0,
  menu: 10,
  panel: 20,
  overlay: 30,
  modal: 40,
  guide: 50,
} as const;

const FOCUSABLE =
  'button:not([disabled]):not([data-nofocus]), input:not([disabled])';

/**
 * ウィンドウ内を十字キーで移動できるようにする。フォーカス中の要素が
 * そのまま「カーソル」になるので、見た目は :focus で付ける。
 */
export function useCursor(z: number, onCancel?: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const lastRef = useRef<HTMLElement | null>(null);

  const items = () =>
    [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
      (e) => e.offsetParent !== null,
    );
  const current = () => {
    const a = document.activeElement as HTMLElement | null;
    return a && ref.current?.contains(a) ? a : null;
  };
  const focus = (e?: HTMLElement) => {
    if (!e) return;
    e.focus({ preventScroll: true });
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    lastRef.current = e;
  };
  const move = (e?: HTMLElement) => {
    if (e) sfx.cursor();
    focus(e);
  };

  const press = (b: Button) => {
    const cur = current();
    if (b === 'b') return onCancel?.();
    if (b === 'map') return;
    if (!cur) {
      const l = items();
      return focus(l.find((e) => e.hasAttribute('data-first')) ?? l[0]);
    }
    if (b === 'a') return cur.click();
    if (
      cur instanceof HTMLInputElement &&
      cur.type === 'range' &&
      (b === 'left' || b === 'right')
    ) {
      const step = Number(cur.step) || 1;
      setRange(cur, Number(cur.value) + (b === 'right' ? step : -step));
      return;
    }
    move(nearest(cur, items(), b));
  };

  const isTop = useInputLayer(z, { press });

  // 手前に来たとき・中身が変わってカーソルを失ったときに置き直す
  useEffect(() => {
    if (!isTop || current()) return;
    const l = items();
    const last = lastRef.current;
    focus(
      last && l.includes(last)
        ? last
        : (l.find((e) => e.hasAttribute('data-first')) ?? l[0]),
    );
  });

  return {
    ref,
    onPointerMove: (e: React.PointerEvent) => {
      // 置きっぱなしのマウスの下に窓が開いただけなら、カーソルを奪わない
      const still = e.clientX === mouse.x && e.clientY === mouse.y;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      if (still) return;
      const el = (e.target as HTMLElement).closest<HTMLElement>(FOCUSABLE);
      if (el && isTop && e.pointerType === 'mouse' && el !== current()) {
        el.focus({ preventScroll: true });
        lastRef.current = el;
      }
    },
  };
}

/** 最後にマウスがあった場所（全ウィンドウ共通）。 */
const mouse = { x: -1, y: -1 };

/** React の制御コンポーネントにも変更が伝わる方法で値を入れる。 */
function setRange(el: HTMLInputElement, v: number): void {
  const set = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  set?.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** 押した方向にある、いちばん近い要素。なければ上下は反対端へ回り込む。 */
function nearest(
  cur: HTMLElement,
  all: HTMLElement[],
  dir: Button,
): HTMLElement | undefined {
  const c = cur.getBoundingClientRect();
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  let best: HTMLElement | undefined;
  let score = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const r = e.getBoundingClientRect();
    const dx = r.left + r.width / 2 - cx;
    const dy = r.top + r.height / 2 - cy;
    const horiz = dir === 'left' || dir === 'right';
    const main = horiz
      ? dir === 'right'
        ? dx
        : -dx
      : dir === 'down'
        ? dy
        : -dy;
    if (main < 6) continue;
    // 同じ行・列に重なっていれば横ずれは無視する
    const over = horiz
      ? r.top < c.bottom - 2 && r.bottom > c.top + 2
      : r.left < c.right - 2 && r.right > c.left + 2;
    if (horiz && !over) continue;
    const s = main + (over ? 0 : Math.abs(horiz ? dy : dx) * 2);
    if (s < score) {
      score = s;
      best = e;
    }
  }
  if (best) return best;
  if (dir === 'down') return all[0];
  if (dir === 'up') return all[all.length - 1];
  return undefined;
}

/** 青枠・クリーム地の基本ウィンドウ。 */
export function Win({
  z,
  title,
  onCancel,
  className = '',
  bodyClass = 'p-3',
  tone = 'blue',
  children,
  footer,
}: {
  z: number;
  title?: ReactNode;
  onCancel?: () => void;
  className?: string;
  bodyClass?: string;
  tone?: 'blue' | 'red' | 'gold';
  children: ReactNode;
  /** いつも見えている下の欄（決定ボタンなど）。 */
  footer?: ReactNode;
}) {
  const cursor = useCursor(z, onCancel);
  const head = {
    blue: 'from-frame to-frame-dark',
    red: 'from-minus to-[#a3161f]',
    gold: 'from-[#f0a800] to-[#c67c00]',
  }[tone];
  return (
    <div
      {...cursor}
      className={`win pointer-events-auto flex min-h-0 flex-col ${tone === 'red' ? 'win-red' : tone === 'gold' ? 'win-gold' : ''} ${className}`}
    >
      {title != null && (
        <div
          className={`flex shrink-0 items-center justify-between gap-3 rounded-t-[10px] bg-gradient-to-b ${head} px-3 py-1.5 font-display text-white`}
        >
          <div className="min-w-0 flex-1">{title}</div>
          {onCancel && (
            <button
              type="button"
              data-nofocus
              tabIndex={-1}
              onClick={onCancel}
              aria-label="閉じる"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/25 text-base hover:bg-white/40"
            >
              ✕
            </button>
          )}
        </div>
      )}
      <div className={`min-h-0 flex-1 overflow-y-auto ${bodyClass}`}>
        {children}
      </div>
      {footer && (
        <div className="shrink-0 border-t-2 border-paper-2 p-2">{footer}</div>
      )}
    </div>
  );
}

/** カーソルが付くコマンド 1 行。使えないときも選べて、理由を note で見せる。 */
export function Cmd({
  icon,
  label,
  note,
  off = false,
  first = false,
  star = false,
  onSelect,
}: {
  icon?: IconName;
  label: ReactNode;
  note?: ReactNode;
  off?: boolean;
  first?: boolean;
  /** おすすめの印。はじめのカーソルもここに置く。 */
  star?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-disabled={off}
      data-first={first || star || undefined}
      onClick={() => !off && onSelect()}
      className={`cmd ${off ? 'cmd-off' : ''} ${star ? 'cmd-star' : ''}`}
    >
      {icon && <Icon name={icon} className="-my-1 h-8 w-8" />}
      <span className="flex-1 whitespace-nowrap text-left">{label}</span>
      {note != null && (
        <span className="shrink-0 pl-2 text-right text-[0.82em] font-bold text-ink-soft">
          {note}
        </span>
      )}
    </button>
  );
}

/** 暗幕つきで中央に出すモーダルの枠。 */
export function Backdrop({
  children,
  className = 'items-center z-50 bg-[#0b1c4a]/50 backdrop-blur-[3px]',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`pointer-events-auto fixed inset-0 flex justify-center p-3 ${className}`}
    >
      {children}
    </div>
  );
}
