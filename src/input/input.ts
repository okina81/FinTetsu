import { useEffect, useId, useRef, useSyncExternalStore } from 'react';

/**
 * 仮想ボタン入力。キーボード・ゲームパッド・画面の十字キーをすべて同じ
 * ボタンに変換し、いちばん手前のレイヤー（ウィンドウ）だけに届ける。
 *
 *   十字     : 矢印 / WASD / パッド十字・左スティック
 *   a 決定   : Enter / Space / Z
 *   b 戻る   : Esc / X / Backspace
 *   map      : M
 */
export type Button = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'map';

export type InputHandler = {
  press: (b: Button, repeat: boolean) => void;
  release?: (b: Button) => void;
};

type Layer = { id: string; z: number; seq: number; handler: InputHandler };

const layers: Layer[] = [];
const listeners = new Set<() => void>();
let seq = 0;
let topId: string | null = null;

function refresh(): void {
  let top: Layer | null = null;
  for (const l of layers)
    if (!top || l.z > top.z || (l.z === top.z && l.seq > top.seq)) top = l;
  const next = top?.id ?? null;
  if (next === topId) return;
  topId = next;
  // 画面が切り替わった瞬間の押しっぱなしを次の画面へ持ち越さない
  releaseAll();
  listeners.forEach((f) => f());
}

const topLayer = () => layers.find((l) => l.id === topId);

// ---------------------------------------------------------------- 押下状態
const REPEAT_DELAY = 280;
const REPEAT_EVERY = 90;
const held = new Map<
  Button,
  { timer: ReturnType<typeof setTimeout>; to: string | null }
>();

export function pressButton(b: Button): void {
  if (held.has(b)) return;
  const to = topId;
  const tick = () => {
    const h = held.get(b);
    if (!h) return;
    h.timer = setTimeout(tick, REPEAT_EVERY);
    topLayer()?.handler.press(b, true);
  };
  held.set(b, { timer: setTimeout(tick, REPEAT_DELAY), to });
  topLayer()?.handler.press(b, false);
}

export function releaseButton(b: Button): void {
  const h = held.get(b);
  if (!h) return;
  clearTimeout(h.timer);
  held.delete(b);
  layers.find((l) => l.id === h.to)?.handler.release?.(b);
}

function releaseAll(): void {
  for (const b of [...held.keys()]) releaseButton(b);
}

// ---------------------------------------------------------------- React
/** レイヤーを登録する。戻り値は「いま入力を受け取っているか」。 */
export function useInputLayer(
  z: number,
  handler: InputHandler,
  enabled = true,
): boolean {
  const id = useId();
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    const layer: Layer = {
      id,
      z,
      seq: ++seq,
      handler: {
        press: (b, r) => ref.current.press(b, r),
        release: (b) => ref.current.release?.(b),
      },
    };
    layers.push(layer);
    refresh();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      refresh();
    };
  }, [id, z, enabled]);
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => topId === id,
  );
}

const KEYS: Record<string, Button> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  Enter: 'a',
  NumpadEnter: 'a',
  Space: 'a',
  KeyZ: 'a',
  Escape: 'b',
  KeyX: 'b',
  Backspace: 'b',
  KeyM: 'map',
};

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLInputElement && t.type === 'text';

/** 標準ゲームパッド配列（決定 = 右または下のボタン配置差は A/B の印字に従う）。 */
const PAD: [number, Button][] = [
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right'],
  [0, 'a'],
  [1, 'b'],
  [3, 'map'],
];

/** 物理デバイスの監視を始める（App で 1 回だけ）。 */
export function useInputDevices(): void {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const b = KEYS[e.code];
      if (!b || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isTyping(e.target)) {
        // 文字入力中は、欄から出る操作だけを拾う
        if (!['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(e.code))
          return;
        if (e.code === 'Enter') {
          (e.target as HTMLElement).blur();
          return;
        }
      }
      e.preventDefault();
      if (!e.repeat) pressButton(b);
    };
    const up = (e: KeyboardEvent) => {
      const b = KEYS[e.code];
      if (b) releaseButton(b);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', releaseAll);

    let raf = 0;
    const padHeld = new Set<Button>();
    const poll = () => {
      raf = requestAnimationFrame(poll);
      const pads = navigator.getGamepads?.() ?? [];
      const now = new Set<Button>();
      for (const p of pads) {
        if (!p) continue;
        for (const [i, b] of PAD) if (p.buttons[i]?.pressed) now.add(b);
        const [x = 0, y = 0] = p.axes;
        // 斜めは強いほうの軸だけにして、線路の上で迷わないようにする
        if (Math.max(Math.abs(x), Math.abs(y)) > 0.55)
          now.add(
            Math.abs(x) > Math.abs(y)
              ? x > 0
                ? 'right'
                : 'left'
              : y > 0
                ? 'down'
                : 'up',
          );
      }
      for (const b of now)
        if (!padHeld.has(b)) {
          padHeld.add(b);
          pressButton(b);
        }
      for (const b of [...padHeld])
        if (!now.has(b)) {
          padHeld.delete(b);
          releaseButton(b);
        }
    };
    raf = requestAnimationFrame(poll);

    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', releaseAll);
      cancelAnimationFrame(raf);
      releaseAll();
    };
  }, []);
}
