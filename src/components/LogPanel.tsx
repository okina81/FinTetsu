import { useEffect, useRef } from 'react';
import { useGameStore } from '@/store/gameStore';
import type { LogEntry } from '@/game/types';

/** カテゴリごとの絵文字と文字色（実装タスク 2）。 */
const CATEGORY_STYLE: Record<
  LogEntry['category'],
  { icon: string; color: string }
> = {
  trade: { icon: '💸', color: '#ffd44d' },
  build: { icon: '🏗️', color: '#36d6c3' },
  event: { icon: '🃏', color: '#9b6dff' },
  bankrupt: { icon: '💥', color: '#ff5d7a' },
  loan: { icon: '🏦', color: '#3dc6ff' },
  economy: { icon: '📈', color: '#5fd97a' },
  move: { icon: '🚶', color: '#9aa0c8' },
  system: { icon: 'ℹ️', color: '#9aa0c8' },
};

/**
 * ゲームログパネル（実装タスク 2）。
 * 右サイドパネルに出来事の履歴を表示し、CPU 手番中の取引・倒産などを
 * 見逃さないようにする。新規エントリ追加時は常に最下部へ自動スクロールする。
 */
export function LogPanel() {
  const log = useGameStore((s) => s.log);
  const scrollRef = useRef<HTMLDivElement>(null);

  // ログが増えるたびに最下部へ追随スクロールする
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log.length]);

  return (
    <section className="flex shrink-0 flex-col">
      <h2 className="mb-2 shrink-0 font-display text-sm text-candy-teal">
        📜 ログ
      </h2>
      <div
        ref={scrollRef}
        className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-pop bg-blueberry-600/60 p-2"
      >
        {log.length === 0 ? (
          <p className="px-1 py-1 text-xs text-smoke-gray">
            まだ出来事はありません
          </p>
        ) : (
          log.map((entry) => {
            const style = CATEGORY_STYLE[entry.category];
            return (
              <div
                key={entry.id}
                className="flex items-start gap-1.5 rounded-pop bg-blueberry-700/50 px-2 py-1 text-[11px] leading-snug"
              >
                <span className="shrink-0">{style.icon}</span>
                <span className="shrink-0 font-data text-smoke-gray">
                  T{entry.turn}
                </span>
                <span
                  style={{ color: style.color }}
                  className="min-w-0 break-words"
                >
                  {entry.text}
                </span>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
