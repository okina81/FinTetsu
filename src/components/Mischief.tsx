import { useEffect, useState } from 'react';
import { formatMan, useGameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { FORMS, type Mischief } from '@/game/akajin';
import { ACT_TIME, MORPH_AT } from '@/game/akajinShow';
import { useInputLayer } from '@/input/input';
import { Face } from './Art';
import { Z } from './Window';

/** 芝居の時計。start から sec 秒（等速）たったら true。 */
function useAfter(sec: number): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const speed = useSettingsStore.getState().gameSpeed || 1;
    const t = setTimeout(() => setOn(true), (sec * 1000) / speed);
    return () => clearTimeout(t);
  }, [sec]);
  return [on, () => setOn(true)];
}

/** アカジンの悪さと変身。盤面の芝居をかくさないよう、下の帯に出す。 */
export function MischiefOverlay() {
  const m = useGameStore((s) => s.mischief);
  return m ? <Scene m={m} /> : null;
}

function Scene({ m }: { m: Mischief }) {
  const close = useGameStore((s) => s.closeMischief);
  const players = useGameStore((s) => s.players);
  const [done, finish] = useAfter(ACT_TIME[m.act]);
  const [changed] = useAfter(MORPH_AT);
  const morph = m.act === 'morph';
  const who = players.find((p) => p.id === m.playerId);
  const human = !!who && !who.isCpu;
  // 1 回めで芝居をとばし、2 回めで次の番へ
  const next = () => {
    if (!human) return;
    if (done) close();
    else finish();
  };
  useInputLayer(Z.overlay, {
    press: (b, repeat) => !repeat && (b === 'a' || b === 'b') && next(),
  });
  if (!who) return null;
  const shown = morph && (changed || done);
  const form = FORMS[morph && !shown ? 'normal' : m.form];
  const face = morph && !shown ? 'normal' : m.form;
  const seat = (id: string) => players.findIndex((p) => p.id === id);
  const costs = [
    ...(m.cash !== 0 ? [{ id: m.playerId, v: m.cash }] : []),
    ...m.hits.map((h) => ({ id: h.id, v: -h.amount })),
  ];
  return (
    <div
      className={`absolute inset-0 z-40 overflow-hidden ${human ? 'cursor-pointer' : ''}`}
      onClick={next}
    >
      {morph && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-700"
          style={{
            background: `radial-gradient(ellipse 46% 52% at 50% 42%, transparent 45%, ${m.form === 'black' && shown ? '#7a5200' : '#14031f'}d0 100%)`,
          }}
        />
      )}
      {shown && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[25%] flex flex-col items-center">
          <span className="animate-slide-up rounded-full bg-[#1d2b57] px-5 py-0.5 text-lg text-gold sm:text-2xl">
            {form.title}
          </span>
          <p
            className="outlined animate-stamp font-display text-6xl leading-tight sm:text-8xl"
            style={{ color: form.color }}
          >
            {form.name}
          </p>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-3 flex justify-center px-3 sm:bottom-6">
        <div
          className="flex w-full max-w-[860px] animate-slide-up items-center gap-3 rounded-3xl border-4 border-white bg-[#fff8ea] py-2 pl-2 pr-5 shadow-[0_10px_30px_rgba(10,20,60,.45)]"
          style={{ outline: `4px solid ${form.color}` }}
        >
          <img
            key={face}
            src={`/img/ak_${face}.webp`}
            alt=""
            className="-mt-12 h-28 w-28 shrink-0 animate-pop-in sm:h-36 sm:w-36"
          />
          <div className="min-w-0 flex-1">
            <span
              className="rounded-full px-3 py-0.5 font-display text-sm text-white sm:text-base"
              style={{ backgroundColor: form.color }}
            >
              {form.name}
            </span>
            <p className="mt-1 text-base leading-snug sm:text-xl">
              {morph && !shown ? 'アカジンの ようすが おかしい…！' : m.text}
            </p>
            {(shown || (done && !morph)) && (
              <p className="mt-0.5 text-xs text-ink-soft sm:text-sm">
                {shown
                  ? form.hint
                  : m.ends && m.form !== 'normal'
                    ? '気がすんで、もとのアカジンに戻った'
                    : m.form === 'black'
                      ? 'すれちがうと、ほかの社長にうばわれてしまう'
                      : 'ほかの社長とすれちがえば、なすりつけられる'}
              </p>
            )}
          </div>
          {done && (costs.length > 0 || m.debt > 0) && (
            <div className="flex shrink-0 animate-pop-in flex-col gap-1">
              {costs.map(({ id, v }) => (
                <span
                  key={id}
                  className="flex items-center justify-end gap-1.5 font-display text-lg sm:text-2xl"
                >
                  <Face
                    seat={seat(id)}
                    mood={v > 0 ? 'happy' : 'sad'}
                    className="h-8 w-8"
                  />
                  <span className={v > 0 ? 'text-plus' : 'text-minus'}>
                    {v > 0 ? '+' : '−'}
                    {formatMan(Math.abs(v))}
                  </span>
                </span>
              ))}
              {m.debt > 0 && (
                <span className="font-display text-lg text-minus sm:text-2xl">
                  借金 +{formatMan(m.debt)}
                </span>
              )}
            </div>
          )}
          {done && human && (
            <button type="button" className="btn btn-gold shrink-0 text-base">
              次へ ▶
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
