import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useViewStore } from '@/store/viewStore';
import { useInputLayer } from '@/input/input';
import { CITIES, CITY_BY_ID } from '@/game/mapData';
import { graphDistance } from '@/game/pathfind';
import { sfx } from '@/audio/sfx';
import { Icon, Navi } from './Art';
import { Z } from './Window';

/** 次の目的地の発表。ルーレットが止まると、カメラがその駅へ飛ぶ。 */
export function Cinema() {
  const cinema = useViewStore((s) => s.cinema);
  const setCinema = useViewStore((s) => s.setCinema);
  const dest = useGameStore((s) => s.destination);
  const pos = useGameStore((s) => s.players[s.currentPlayerIndex]?.position);
  const first = useGameStore((s) => s.turn === 1);
  const names = useMemo(
    () => [...CITIES].sort(() => Math.random() - 0.5).map((c) => c.name),
    // 抽選のたびに並べ替える
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dest],
  );
  const [i, setI] = useState(0);

  useEffect(() => {
    if (cinema !== 'spin') return;
    const t = setInterval(() => {
      setI((n) => n + 1);
      sfx.tick();
    }, 75);
    return () => clearInterval(t);
  }, [cinema]);
  useEffect(() => {
    if (cinema === 'show') sfx.reveal();
  }, [cinema]);

  const skip = () => setCinema(cinema === 'spin' ? 'show' : null);
  useInputLayer(
    Z.overlay + 1,
    { press: (b, repeat) => !repeat && (b === 'a' || b === 'b') && skip() },
    cinema != null,
  );
  if (!cinema || !dest) return null;

  const at = (k: number) => names[(i + k) % names.length];
  const left = pos ? graphDistance(pos, dest) : 0;
  return (
    <div
      className="absolute inset-0 z-40 cursor-pointer overflow-hidden"
      onClick={skip}
    >
      <div className="absolute inset-x-0 top-0 h-[9%] animate-bar-down bg-[#0b1c4a]" />
      <div className="absolute inset-x-0 bottom-0 h-[9%] animate-bar-up bg-[#0b1c4a]" />
      {cinema === 'spin' ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#0b1c4a]/35 p-3">
          <p className="outlined-ink font-display text-2xl text-white sm:text-4xl">
            {first ? '最初の目的地は…' : '次の目的地は…'}
          </p>
          <div className="relative h-44 w-72 overflow-hidden rounded-2xl border-[5px] border-gold bg-gradient-to-b from-[#b9aa80] via-white to-[#b9aa80] shadow-[0_0_0_4px_#fff,0_12px_30px_rgba(0,0,0,.45)] sm:h-56 sm:w-[26rem]">
            <div
              key={i}
              className="absolute inset-x-0 top-1/2 -translate-y-1/2 animate-reel text-center font-display text-5xl leading-[1.5] sm:text-7xl sm:leading-[1.5]"
            >
              {[-1, 0, 1].map((k) => (
                <div key={k} className={k ? 'opacity-30' : ''}>
                  {at(k + 1)}
                </div>
              ))}
            </div>
            <span className="absolute left-1 top-1/2 -translate-y-1/2 text-2xl text-minus">
              ▶
            </span>
            <span className="absolute right-1 top-1/2 -translate-y-1/2 text-2xl text-minus">
              ◀
            </span>
          </div>
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-[12%] flex animate-stamp items-end justify-center px-3">
          <Navi mood="happy" className="-mr-4 h-32 w-32 sm:h-48 sm:w-48" />
          <div className="win win-gold px-6 py-2 text-center sm:px-10 sm:py-3">
            <p className="flex items-center justify-center gap-1 text-xs sm:text-base">
              <Icon name="goal" />
              {first ? '最初の目的地' : '次の目的地'}
            </p>
            <p className="font-display text-5xl text-minus sm:text-7xl">
              {CITY_BY_ID[dest]?.name}
            </p>
            <p className="text-xs sm:text-sm">
              ここから <b className="font-display text-minus">{left}</b> マス
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
