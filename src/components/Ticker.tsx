import { useEffect, useRef } from 'react';
import { formatMan, useGameStore } from '@/store/gameStore';
import { useNarrator } from '@/store/narrator';
import { nextBeat } from '@/hooks/useCpuController';
import { Face } from './Art';

/** 押しっぱなしで早送りするまでの時間と、送る間隔（ミリ秒）。 */
const HOLD_AFTER = 350;
const HOLD_EVERY = 130;

/** ライバルの番に画面全体を覆い、クリックで次へ、長押しで早送りする。 */
export function BeatCatcher() {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const run = () => {
    nextBeat();
    timer.current = setTimeout(run, HOLD_EVERY);
  };
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 z-[5] cursor-pointer"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        stop();
        nextBeat();
        timer.current = setTimeout(run, HOLD_AFTER);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
    />
  );
}

/** ライバルの番を飛ばしたあとの、自分に関わることだけのまとめ。 */
export function Digest() {
  const digest = useNarrator((s) => s.digest);
  const players = useGameStore((s) => s.players);
  if (!digest) return null;
  const { lines, cash } = digest;
  return (
    <div className="win w-[72vw] max-w-[420px] animate-slide-up px-3 py-2 text-sm">
      <p className="flex items-baseline justify-between gap-2">
        <span aria-label="ライバルの番のあいだに" className="text-frame">
          ▶▶
        </span>
        <span
          className={`font-display text-lg ${cash > 0 ? 'text-plus' : cash < 0 ? 'text-minus' : 'text-ink-soft'}`}
        >
          {cash === 0
            ? '±0'
            : `${cash > 0 ? '＋' : '−'}${formatMan(Math.abs(cash))}`}
        </span>
      </p>
      {lines.map((l) => {
        const seat = players.findIndex((p) => p.id === l.playerId);
        return (
          <p
            key={l.id}
            className="mt-1 flex items-center gap-1.5 leading-tight"
          >
            <Face
              seat={seat}
              color={players[seat]?.color}
              className="h-7 w-7 shrink-0"
            />
            <span className="line-clamp-2">{l.text}</span>
          </p>
        );
      })}
    </div>
  );
}
