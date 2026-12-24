import { formatMan, SELL_FROM, useGameStore } from '@/store/gameStore';
import type { SquareChoice } from '@/store/gameStore';
import { HAND_CARDS, HAND_MAX } from '@/game/handCards';
import { CITY_BY_ID, NODE_BY_ID } from '@/game/mapData';
import { graphDistance } from '@/game/pathfind';
import { sellPriceOf } from '@/game/squares';
import { useAdvice } from '@/hooks/useAdvice';
import { Icon } from './Art';
import { HandCardFace } from './Cards';
import { Confetti } from './Confetti';
import { Pick } from './Domino';
import { Star } from './Guide';
import { Sheet, useActor } from './Sheet';
import { Tip } from './Tip';
import { Cmd } from './Window';

/** 特別なマス（空港・温泉・カード売り場・福引）の画面。 */

type Of<K extends SquareChoice['kind']> = {
  sq: Extract<SquareChoice, { kind: K }>;
};
const choose = (i: number) => useGameStore.getState().chooseSquare(i);
const usePlace = () => {
  const pos = useActor()?.position;
  return (pos && NODE_BY_ID[pos]?.name) || '';
};

export function AirportSheet({ sq }: Of<'airport'>) {
  const me = useActor();
  const place = usePlace();
  const dest = useGameStore((s) => s.destination);
  const best = useAdvice().square;
  if (!me) return null;
  const now = dest ? graphDistance(me.position, dest) : 0;
  const goal = dest ? CITY_BY_ID[dest]?.name : '';
  return (
    <Sheet
      low
      title={
        <>
          <Icon name="airport" className="-my-2 mr-1 h-9 w-9" />
          {place}
        </>
      }
      onCancel={() => choose(-1)}
    >
      <p
        aria-label={`目的地の${goal}まで、いま${now}マス`}
        className="mb-1 flex items-center justify-center gap-2"
      >
        <Icon name="train" className="h-8 w-8" />
        <span className="text-ink-soft">┄┄┄</span>
        <b className="font-display text-2xl text-minus">{now}</b>
        <span className="text-ink-soft">┄┄┄</span>
        <Icon name="goal" className="h-8 w-8" />
        {goal}
      </p>
      {sq.flights.map((f, i) => (
        <Cmd
          key={f.to}
          first={best == null && i === 0}
          star={best === i}
          icon="charter"
          label={f.name}
          off={me.cash < f.fare}
          note={
            <>
              <Icon name="goal" className="-my-1 h-6 w-6" />
              <span
                aria-label={`${goal}まで${f.left}マス`}
                className={`px-1 font-display text-lg ${f.left < now ? 'text-good' : 'text-minus'}`}
              >
                {f.left}
                {f.left < now ? '▼' : f.left > now ? '▲' : ''}
              </span>
              <span className="ml-3 inline-block w-20">
                {formatMan(f.fare)}
              </span>
            </>
          }
          onSelect={() => choose(i)}
        />
      ))}
      <Cmd
        icon="train"
        label="乗らない"
        star={best === -1}
        onSelect={() => choose(-1)}
      />
    </Sheet>
  );
}

export function SpaSheet({ sq }: Of<'spa'>) {
  const best = useAdvice().square;
  const me = useActor();
  const place = usePlace();
  if (!me) return null;
  const full = me.cards.length >= HAND_MAX;
  return (
    <Sheet
      low
      tone="gold"
      title={
        <>
          <Icon name="spa" className="-my-2 mr-1 h-9 w-9" />
          {place}
        </>
      }
    >
      <div className="flex gap-2">
        <Pick
          first={!best}
          star={best === 0}
          plus
          title="ゆっくりつかる"
          amount={`＋${formatMan(sq.amount)}`}
          onSelect={() => choose(0)}
        >
          {sq.akajin
            ? `${sq.akajin}がのぼせて消える！`
            : 'さっぱりして、お仕事もうまくいく'}
        </Pick>
        <Pick
          title={
            <>
              <Icon name="guard" className="-my-1 h-8 w-8" />
              用心棒をやとう
            </>
          }
          off={full}
          star={best === 1}
          onSelect={() => choose(1)}
        >
          {full
            ? '手札がいっぱい'
            : `「${HAND_CARDS.guard.name}」をもらう。攻撃を1回ふせぐ`}
        </Pick>
      </div>
    </Sheet>
  );
}

export function ShopSheet({ sq }: Of<'shop'>) {
  const best = useAdvice().square;
  const me = useActor();
  const place = usePlace();
  const turn = useGameStore((s) => s.turn);
  if (!me) return null;
  const full = me.cards.length >= HAND_MAX;
  return (
    <Sheet
      xwide
      title={
        <span className="flex items-center justify-between">
          <span>
            <Icon name="shop" className="-my-2 mr-1 h-9 w-9" />
            {place}
          </span>
          <span className="text-base">
            持ち金 <span className="text-gold">{formatMan(me.cash)}</span>
          </span>
        </span>
      }
      onCancel={() => choose(-1)}
    >
      <div className="grid grid-cols-5 gap-2">
        {sq.stock.map((w, i) => {
          const off = me.cash < w.price || full;
          return (
            <button
              key={w.id}
              type="button"
              data-first={i === (best ?? 0) || undefined}
              aria-disabled={off}
              onClick={() => !off && choose(i)}
              className={`relative rounded-2xl p-1.5 text-center outline-none transition focus:-translate-y-1 focus:bg-gold ${off ? 'opacity-50' : ''}`}
            >
              {i === best && (
                <span className="absolute -top-1.5 left-1/2 z-10 -translate-x-1/2">
                  <Star />
                </span>
              )}
              <span className="block h-[168px]">
                <HandCardFace id={w.id} />
              </span>
              <span className="font-display text-lg tabular-nums text-minus">
                {formatMan(w.price)}
              </span>
            </button>
          );
        })}
        {sq.stock.length === 0 && (
          <p className="col-span-5 py-8 text-center">売り切れです！</p>
        )}
      </div>
      <p className="mb-1 mt-2 text-sm">
        手持ち {me.cards.length}/{HAND_MAX}枚{full && '（いっぱいです）'}
        ：えらぶと売れます
      </p>
      <div className="grid min-h-[60px] grid-cols-8 gap-1.5">
        {me.cards.map((id, i) => (
          <button
            key={`${id}-${i}`}
            type="button"
            title={HAND_CARDS[id].name}
            onClick={() => choose(SELL_FROM + i)}
            className="rounded-lg border-2 bg-white px-0.5 py-1 text-center text-[11px] leading-tight outline-none focus:bg-gold"
            style={{ borderColor: HAND_CARDS[id].color }}
          >
            <Icon name={id} className="mx-auto h-8 w-8" />
            <span className="block truncate">{HAND_CARDS[id].name}</span>
            <span className="text-plus">
              ＋{formatMan(sellPriceOf(id, turn))}
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        data-first={sq.stock.length === 0 || best === -1 || undefined}
        className="btn btn-gold mt-3 w-full"
        onClick={() => choose(-1)}
      >
        店を出る {best === -1 && <Star />}
      </button>
    </Sheet>
  );
}

const BALL = ['#ffc62b', '#d3222f', '#1d6fe0', '#2e9e4f', '#ffffff'];

export function LotterySheet({ sq }: Of<'lottery'>) {
  const me = useActor();
  const place = usePlace();
  const best = useAdvice().square;
  if (!me) return null;
  const { prize } = sq;
  const title = (
    <>
      <Icon name="lottery" className="-my-2 mr-1 h-9 w-9" />
      {place}
    </>
  );
  if (prize)
    return (
      <Sheet low tone="gold" title={title}>
        {prize.rank <= 3 && <Confetti />}
        <div className="flex flex-col items-center gap-1">
          <span
            className="h-14 w-14 animate-pop-in rounded-full border-2 border-ink/20 shadow-lg"
            style={{
              background: `radial-gradient(circle at 35% 30%, #fff, ${BALL[prize.rank - 1]} 45%)`,
            }}
          />
          <p className="font-display text-3xl text-minus">{prize.rank}等！</p>
          <p className="text-lg">{prize.name}</p>
          {prize.cash > 0 && (
            <p className="font-display text-2xl text-plus">
              ＋{formatMan(prize.cash)}
            </p>
          )}
          {prize.cards.length > 0 && (
            <div className="flex gap-2">
              {prize.cards.map((id) => (
                <span key={id} className="w-28">
                  <HandCardFace id={id} />
                </span>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          data-first
          className="btn btn-gold mt-3 w-full"
          onClick={() => choose(0)}
        >
          もらう ▶
        </button>
      </Sheet>
    );
  return (
    <Sheet low tone="gold" title={title}>
      <Tip id="lottery">3回ひくと、一番いい賞がもらえます。</Tip>
      <div className="flex gap-2">
        <Pick
          first={!best}
          star={best === 0}
          title="1回ひく"
          amount="無料"
          plus
          onSelect={() => choose(0)}
        >
          運だめし
        </Pick>
        <Pick
          title="3回ひく"
          star={best === 1}
          amount={formatMan(sq.price)}
          off={me.cash < sq.price}
          onSelect={() => choose(1)}
        >
          一番いい賞だけもらえる
        </Pick>
      </div>
      <p className="mt-2 text-center text-xs text-ink-soft">
        1等5%：大金 ／ 2等12%：カード3枚
        <br />
        3等23%：お金 ／ 4等30%：カード1枚
      </p>
    </Sheet>
  );
}
