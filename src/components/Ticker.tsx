import { useEffect, useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import type { LogEntry } from '@/game/types';
import { Face } from './Art';

const SHOW_MS = 3200;
const MAX = 3;

/** ライバルの行動を、手を止めずに横で知らせる。 */
export function Ticker() {
  const players = useGameStore((s) => s.players);
  const closing = useGameStore((s) => s.phase === 'closing');
  const [items, setItems] = useState<LogEntry[]>([]);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = useGameStore.subscribe((s, p) => {
      if (s.log === p.log || !s.started) return;
      const last = p.log[p.log.length - 1]?.id ?? 0;
      const fresh = s.log.filter(
        (e) =>
          e.id > last &&
          e.category !== 'economy' &&
          s.players.find((q) => q.id === e.playerId)?.isCpu,
      );
      if (fresh.length === 0 || fresh.length > 8) return; // 再開・早送り
      setItems((x) => [...x, ...fresh].slice(-MAX));
      const t = setTimeout(() => {
        timers.delete(t);
        setItems((x) => x.filter((e) => !fresh.includes(e)));
      }, SHOW_MS);
      timers.add(t);
    });
    return () => {
      off();
      timers.forEach(clearTimeout);
    };
  }, []);
  if (closing) return null; // 締め日は、倍率の表示に場所をゆずる
  return (
    <ul className="pointer-events-none flex w-[72vw] max-w-[420px] flex-col items-start gap-1">
      {items.map((e) => {
        const seat = players.findIndex((p) => p.id === e.playerId);
        return (
          <li
            key={e.id}
            className="flex animate-slide-up items-center gap-1.5 rounded-full bg-white/90 py-0.5 pl-1 pr-3 text-[11px] leading-tight shadow sm:text-sm"
          >
            <Face
              seat={seat}
              color={players[seat]?.color}
              className="h-6 w-6 sm:h-7 sm:w-7"
            />
            <span className="line-clamp-2">{e.text}</span>
          </li>
        );
      })}
    </ul>
  );
}
