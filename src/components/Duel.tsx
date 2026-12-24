import { useEffect, useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { HAND_CARDS, type Duel } from '@/game/handCards';
import { CITY_BY_ID } from '@/game/mapData';
import { MAX_BRANCH_LEVEL } from '@/game/branchSpec';
import { DUEL_MS } from '@/game/akajinShow';
import { skipping } from '@/store/narrator';
import { useInputLayer } from '@/input/input';
import { nextBeat } from '@/hooks/useCpuController';
import { Boss, Icon } from './Art';
import { Confetti } from './Confetti';
import { Z } from './Window';

const STAMP = {
  hit: { text: '命中！', cls: 'text-minus' },
  guard: { text: '防いだ！', cls: 'text-good' },
  mirror: { text: 'はね返し！', cls: 'text-plus' },
} as const;

/** だれが・だれに・何をしたか。盤面の演出をかくさないよう、下に帯で出す。 */
export function DuelCutIn() {
  const [duel, setDuel] = useState<Duel | null>(null);
  const players = useGameStore((s) => s.players);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = useGameStore.subscribe((s, p) => {
      if (s.duel === p.duel) return;
      clearTimeout(timer);
      setDuel(s.started && !skipping.on ? s.duel : null);
      const speed = useSettingsStore.getState().gameSpeed || 1;
      timer = setTimeout(() => setDuel(null), DUEL_MS / speed);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);
  const close = () => {
    setDuel(null);
    nextBeat();
  };
  // 出ている間に決定・もどるを押したら、すぐ閉じる
  useInputLayer(
    Z.overlay - 2,
    { press: (b) => (b === 'a' || b === 'b') && close() },
    duel != null,
  );
  if (!duel) return null;
  const seat = (id: string) => players.findIndex((p) => p.id === id);
  const from = players[seat(duel.from)];
  if (!from) return null;
  const card = HAND_CARDS[duel.card];
  const stamp = STAMP[duel.outcome];
  const hurt = duel.outcome === 'hit';
  return (
    <div
      key={duel.id}
      className="pointer-events-auto absolute inset-x-0 bottom-[76px] z-30 h-52 cursor-pointer overflow-hidden"
      onClick={close}
    >
      <div
        className="speed-lines absolute inset-x-[-5%] bottom-3 top-12 -skew-y-1 animate-slide-up border-y-[5px] border-white shadow-xl"
        style={{
          background: `linear-gradient(100deg, ${from.color} 0 38%, ${card.color} 50%, ${players[seat(duel.to[0])]?.color ?? card.color} 62%)`,
        }}
      />
      <div className="absolute inset-0 mx-auto flex max-w-[1080px] items-end justify-between px-6">
        <Boss
          seat={seat(duel.from)}
          mood={duel.outcome === 'mirror' ? 'shock' : 'smug'}
          className="h-28 w-20 sm:h-48 sm:w-40 shrink-0 animate-slide-up"
        />
        <div className="mb-6 flex min-w-0 flex-1 flex-col items-center text-center text-white">
          <span className="flex items-center gap-2">
            <Icon name={duel.card} className="h-16 w-16 animate-pop-in" />
            <span className="outlined-ink font-display text-3xl">
              {card.name}
            </span>
            <span
              className={`outlined animate-pop-in font-display text-4xl ${stamp.cls}`}
              style={{
                animationDelay: '0.35s',
                animationFillMode: 'backwards',
              }}
            >
              {stamp.text}
            </span>
          </span>
          <span className="mt-1 rounded-full bg-[#1d2b57]/85 px-4 py-1 text-base">
            {duel.text}
          </span>
        </div>
        <span className="flex shrink-0 -space-x-16">
          {duel.to.map((id) => (
            <Boss
              key={id}
              seat={seat(id)}
              mood={hurt ? 'angry' : 'smug'}
              className="h-28 w-20 sm:h-48 sm:w-40 animate-slide-up"
            />
          ))}
        </span>
      </div>
    </div>
  );
}

/** 駅の物件を 5 つともそろえたときのお祝い。 */
export function MonopolyBanner() {
  const [hit, setHit] = useState<{ city: string; seat: number } | null>(null);
  const players = useGameStore((s) => s.players);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = useGameStore.subscribe((s, p) => {
      if (s.branches === p.branches || !s.started || !p.started) return;
      if (skipping.on) return;
      const id = Object.keys(s.branches).find(
        (c) =>
          s.branches[c].level === MAX_BRANCH_LEVEL &&
          p.branches[c]?.level === MAX_BRANCH_LEVEL - 1,
      );
      if (!id) return;
      clearTimeout(timer);
      setHit({
        city: CITY_BY_ID[id]?.name ?? '',
        seat: s.players.findIndex((q) => q.id === s.branches[id].ownerId),
      });
      timer = setTimeout(() => setHit(null), 3000);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);
  if (!hit) return null;
  const p = players[hit.seat];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-16 z-30 flex flex-col items-center">
      <Confetti />
      <p className="outlined animate-pop-in font-display text-6xl text-minus">
        {hit.city} 独占！
      </p>
      <p
        className="mt-1 rounded-full px-4 py-0.5 text-lg text-white"
        style={{ backgroundColor: p?.color }}
      >
        {p?.name}が、駅の物件をぜんぶ手に入れた！
      </p>
    </div>
  );
}
