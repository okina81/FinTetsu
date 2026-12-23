import { useEffect, useState } from 'react';
import { formatMan, useGameStore } from '@/store/gameStore';
import { useCountUp } from '@/hooks/useCountUp';
import { useInputLayer } from '@/input/input';
import { useViewStore } from '@/store/viewStore';
import { useSettingsStore } from '@/store/settingsStore';
import { HAND_MAX, OVERFLOW_CASH } from '@/game/handCards';
import { CITY_BY_ID } from '@/game/mapData';
import { monthOf } from '@/game/calendar';
import { Backdrop, Win, Z } from './Window';
import { HandCardFace } from './Cards';
import { Confetti } from './Confetti';
import {
  ClosingShow,
  LinkOverlay,
  MinusPicks,
  PayOverlay,
  Pick,
  SosOverlay,
} from './Domino';
import { Sheet, useActor } from './Sheet';
import { AirportSheet, LotterySheet, ShopSheet, SpaSheet } from './Squares';
import { newsOf } from '@/game/squares';
import { Tip } from './Tip';
import { Boss, Face, Icon, useSeat, type IconName } from './Art';

/** 人間の番だけ「次へ」を出す。CPU の番は useCpuController が閉じる。 */
function Next({
  onNext,
  label = '次へ',
  show,
}: {
  onNext: () => void;
  label?: string;
  show: boolean;
}) {
  if (!show)
    return <p className="mt-3 text-center text-sm text-ink-soft">・・・</p>;
  return (
    <div className="mt-3 text-center">
      <button
        type="button"
        data-first
        onClick={onNext}
        className="btn btn-gold min-w-40 text-base"
      >
        {label} ▶
      </button>
    </div>
  );
}

/** 0 から数え上げる金額。 */
function Amount({ value, className }: { value: number; className?: string }) {
  const [target, setTarget] = useState(0);
  useEffect(() => setTarget(value), [value]);
  const v = useCountUp(target);
  return (
    <p
      className={`outlined whitespace-nowrap text-center font-display text-3xl tabular-nums sm:text-5xl ${value >= 0 ? 'text-plus' : 'text-minus'} ${className ?? ''}`}
    >
      {value >= 0 ? '＋' : '−'}
      {formatMan(Math.abs(v))}
    </p>
  );
}

/** そのマスで起きた出来事。 */
const News = ({ text }: { text: string }) => (
  <p className="mb-2 text-center text-base">{text}</p>
);

function SquareOverlay() {
  const sq = useGameStore((s) => s.square);
  const choose = useGameStore((s) => s.chooseSquare);
  const turn = useGameStore((s) => s.turn);
  const me = useActor();
  if (!sq || !me) return null;
  if (sq.kind === 'airport') return <AirportSheet sq={sq} />;
  if (sq.kind === 'spa') return <SpaSheet sq={sq} />;
  if (sq.kind === 'shop') return <ShopSheet sq={sq} />;
  if (sq.kind === 'lottery') return <LotterySheet sq={sq} />;
  if (sq.kind === 'card') {
    const full = me.cards.length >= HAND_MAX;
    return (
      <Sheet low wide tone="gold" title="カードマス：1枚えらぶ">
        <Tip id="card">カードは、サイコロの前に1枚使えます。</Tip>
        <div className="flex justify-center gap-2 sm:gap-4">
          {sq.cards.map((id, i) => (
            <button
              key={id}
              type="button"
              data-first={i === 0 || undefined}
              onClick={() => choose(i)}
              className="w-36 rounded-2xl p-1.5 outline-none transition focus:-translate-y-1 focus:bg-gold sm:w-44"
            >
              <HandCardFace id={id} />
            </button>
          ))}
        </div>
        {full && (
          <p className="mt-2 text-center text-sm text-minus">
            手札がいっぱい。{formatMan(OVERFLOW_CASH)}に換金されます
          </p>
        )}
      </Sheet>
    );
  }
  if (sq.kind === 'minus')
    return (
      <Sheet low tone="red" title="マイナスマス">
        <Tip id="minus">手形は、あとで高く払う約束です。</Tip>
        <News text={newsOf(me.position, 'minus', turn)} />
        <MinusPicks amount={sq.amount} bill={sq.bill} />
      </Sheet>
    );
  return (
    <Sheet low tone="blue" title="プラスマス">
      {sq.canLink && <Tip id="plus">いまの現金か、締め日ごとに入る線か。</Tip>}
      <News text={newsOf(me.position, 'plus', turn)} />
      <div className="flex gap-2">
        <Pick
          first
          plus
          title="現金をもらう"
          amount={`＋${formatMan(sq.amount)}`}
          onSelect={() => choose(0)}
        >
          すぐ使える
        </Pick>
        {sq.canLink && (
          <Pick
            title={
              <>
                <Icon name="link" className="-my-1 h-8 w-8" />
                線をのばす
              </>
            }
            onSelect={() => choose(1)}
          >
            好きな店から取引線を1本。締め日のたびに入金
          </Pick>
        )}
      </div>
    </Sheet>
  );
}

function EventOverlay() {
  const card = useGameStore((s) => s.activeCard);
  const apply = useGameStore((s) => s.applyEventCard);
  const me = useActor();
  if (!card || !me) return null;
  const t = {
    chance: {
      label: 'チャンス！',
      icon: 'chance' as IconName,
      tone: 'gold' as const,
    },
    happening: {
      label: 'ハプニング！',
      icon: 'happening' as IconName,
      tone: 'red' as const,
    },
    regional: {
      label: '地域ニュース',
      icon: 'regional' as IconName,
      tone: 'blue' as const,
    },
  }[card.category];
  return (
    <Sheet low tone={t.tone} title={t.label}>
      <div className="flex items-center gap-4">
        <Icon
          name={t.icon}
          className={`h-28 w-28 ${card.category === 'happening' ? 'animate-shake' : 'animate-bob'}`}
        />
        <div>
          <h3 className="font-display text-xl">{card.title}</h3>
          <p className="mt-1 text-sm">{card.description}</p>
        </div>
      </div>
      <Next show={!me.isCpu} onNext={apply} />
    </Sheet>
  );
}

function ArrivalOverlay() {
  const a = useGameStore((s) => s.arrival);
  const close = useGameStore((s) => s.closeArrival);
  const players = useGameStore((s) => s.players);
  const me = useActor();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const speed = useSettingsStore.getState().gameSpeed || 1;
    const t = setTimeout(() => setOpen(true), 1800 / speed);
    return () => clearTimeout(t);
  }, []);
  if (!a || !me) return null;
  const who = players.find((p) => p.id === a.playerId);
  const victim = players.find((p) => p.id === a.akajinTo);
  const seat = players.findIndex((p) => p.id === a.playerId);
  // はじめは花火と列車を見せ、少しおいて明細を出す
  if (!open)
    return (
      <div
        className="absolute inset-0 z-40 flex flex-col items-center justify-between overflow-hidden pb-2 pt-[22vh] sm:pt-[10vh]"
        onClick={() => setOpen(true)}
      >
        <p className="outlined-ink animate-stamp text-center font-display text-5xl leading-tight text-gold sm:text-8xl">
          {CITY_BY_ID[a.cityId]?.name}
          <span className="block text-3xl text-white sm:text-5xl">
            に一番乗り！
          </span>
        </p>
        <Boss
          seat={seat}
          mood="happy"
          className="h-56 w-48 animate-bob sm:h-72 sm:w-60"
        />
      </div>
    );
  return (
    <>
      <Confetti />
      <Sheet
        tone="gold"
        title={`${CITY_BY_ID[a.cityId]?.name}に一番乗り！`}
        wide
        low
      >
        <div className="flex items-center justify-center gap-3">
          <Boss
            seat={seat}
            mood="happy"
            className="h-24 w-24 animate-bob sm:h-32 sm:w-32"
          />
          <div>
            <p className="text-center">
              <span style={{ color: who?.color }}>{who?.name}</span>
              に到着ボーナス
            </p>
            <Amount value={a.bonus} />
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl bg-white p-3 text-center">
            <p className="text-xs text-ink-soft">次の目的地</p>
            <p className="flex items-center justify-center gap-2 font-display text-xl">
              <Icon name="goal" className="h-9 w-9" />
              このあと抽選！
            </p>
          </div>
          {victim && (
            <div className="flex items-center gap-2 rounded-xl bg-[#ffe3e0] p-2">
              <img
                src="/img/akajin.webp"
                alt=""
                className="h-16 w-16 animate-bob"
              />
              <p className="text-sm">
                目的地から一番遠い
                <span style={{ color: victim.color }}>{victim.name}</span>
                にアカジンがとりついた！
              </p>
            </div>
          )}
        </div>
        <Next show={!me.isCpu} onNext={close} />
      </Sheet>
    </>
  );
}

function MischiefOverlay() {
  const m = useGameStore((s) => s.mischief);
  const close = useGameStore((s) => s.closeMischief);
  const who = useGameStore((s) =>
    s.players.find((p) => p.id === s.mischief?.playerId),
  );
  if (!m || !who) return null;
  return (
    <Sheet
      low
      tone="red"
      title={m.big ? '大アカジンのしわざ' : 'アカジンのしわざ'}
    >
      <div className="flex items-center gap-3">
        <img
          src={m.big ? '/img/akajin_big.webp' : '/img/akajin.webp'}
          alt=""
          className={`shrink-0 ${m.big ? 'h-36 w-36 animate-shake' : 'h-28 w-28 animate-bob'}`}
        />
        <div className="relative rounded-2xl bg-white p-3 text-sm leading-relaxed sm:text-base">
          <span className="absolute -left-2 top-1/2 h-4 w-4 -translate-y-1/2 rotate-45 bg-white" />
          {m.text}
        </div>
      </div>
      {m.cash !== 0 && <Amount value={m.cash} className="mt-3" />}
      {m.grew && (
        <p className="mt-3 text-center text-minus">
          なんと、大アカジンに化けた！ 悪さがひどくなるぞ
        </p>
      )}
      <p className="mt-2 text-center text-xs text-ink-soft">
        ほかの社長とすれちがえば、なすりつけられる
      </p>
      <Next show={!who.isCpu} onNext={close} />
    </Sheet>
  );
}

function SettlementOverlay() {
  const st = useGameStore((s) => s.settlement);
  const close = useGameStore((s) => s.closeSettlement);
  const players = useGameStore((s) => s.players);
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGrown(true), 120);
    return () => clearTimeout(t);
  }, []);
  if (!st) return null;
  const rows = [...st.rows].sort((a, b) => b.assets - a.assets);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.assets)));
  const seatOf = (id: string) => players.findIndex((p) => p.id === id);
  const name = (id: string) => players[seatOf(id)]?.name ?? '';
  const top = rows[0];
  const star = [...rows].sort(
    (a, b) => b.assets - b.prevAssets - (a.assets - a.prevAssets),
  )[0];
  const down = rows.filter((r) => r.bankrupt);
  const head =
    down.length > 0
      ? `${name(down[0].playerId)}、ついに脱落`
      : star.playerId === top.playerId
        ? `${name(top.playerId)}、独走！`
        : `${name(star.playerId)}が猛追！`;
  return (
    <Backdrop className="z-40 items-center bg-[#0b1c4a]/60 backdrop-blur-[3px]">
      <Win
        z={Z.overlay}
        className="paper max-h-full w-full max-w-[760px] animate-paper-spin"
        bodyClass="p-3 sm:p-5"
      >
        <header className="flex items-end justify-between border-b-4 border-double border-ink pb-1">
          <p className="font-display text-xl tracking-widest sm:text-3xl">
            フィン鉄新報
          </p>
          <p className="text-right text-[11px] leading-tight sm:text-sm">
            {st.year}年目 3月31日
            <br />
            決算特集号
          </p>
        </header>
        <div className="mt-2 flex items-center gap-3 border-b-2 border-ink pb-2">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-2xl leading-tight sm:text-5xl">
              {head}
            </h2>
            <p className="mt-1 text-xs leading-relaxed sm:text-sm">
              首位は{name(top.playerId)}、総資産{formatMan(top.assets)}。
              この1年でもっとも伸びたのは{name(star.playerId)}で、
              {star.assets >= star.prevAssets ? '増加' : '減少'}額は
              {formatMan(Math.abs(star.assets - star.prevAssets))}だった。
            </p>
          </div>
          <div className="flex h-24 w-24 shrink-0 items-end justify-center overflow-hidden border-2 border-ink bg-[#d9cda8] sm:h-36 sm:w-36">
            <Boss
              seat={seatOf(down[0]?.playerId ?? star.playerId)}
              mood={down.length > 0 ? 'sad' : 'happy'}
              className="h-full w-full contrast-125 sepia-[.55]"
            />
          </div>
        </div>
        <ul className="mt-2 flex flex-col gap-1.5">
          {rows.map((r, i) => {
            const p = players[seatOf(r.playerId)];
            if (!p) return null;
            const diff = r.assets - r.prevAssets;
            return (
              <li
                key={r.playerId}
                className="flex items-center gap-2 border-b border-ink/25 pb-1.5"
              >
                <span className="w-8 text-center font-display text-lg sm:text-2xl">
                  {i + 1}
                </span>
                <Face
                  seat={seatOf(r.playerId)}
                  mood={r.bankrupt || diff < 0 ? 'sad' : 'happy'}
                  color={p.color}
                  className="h-10 w-10"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate" style={{ color: p.color }}>
                      {p.name}
                    </span>
                    <span className="font-display text-base tabular-nums sm:text-xl">
                      {r.bankrupt ? '脱落' : formatMan(r.assets)}
                    </span>
                  </div>
                  <div className="my-0.5 h-3 overflow-hidden rounded-sm bg-ink/10">
                    <div
                      className="h-full transition-[width] duration-1000 ease-out"
                      style={{
                        width: grown
                          ? `${r.bankrupt ? 0 : (Math.max(0, r.assets) / max) * 100}%`
                          : '0%',
                        backgroundColor: p.color,
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap justify-between gap-x-3 text-[11px] text-ink-soft sm:text-xs">
                    <span className="text-plus">
                      売上 {formatMan(r.revenue)}
                    </span>
                    <span className="text-plus">
                      線から {formatMan(r.domino)}
                    </span>
                    <span className="text-minus">
                      締め日の支払い {formatMan(r.costs)}
                    </span>
                    <span>
                      前年から{diff >= 0 ? '＋' : '−'}
                      {formatMan(Math.abs(diff))}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <Next
          show
          onNext={close}
          label={st.next === 'gameover' ? '最終結果へ' : '新しい年度へ'}
        />
      </Win>
    </Backdrop>
  );
}

/** 手番の切り替わりを知らせるカットイン。 */
export function TurnBanner() {
  const phase = useGameStore((s) => s.phase);
  const turn = useGameStore((s) => s.turn);
  const rolling = useViewStore((s) => s.rolling);
  const cinema = useViewStore((s) => s.cinema);
  const me = useActor();
  const seat = useSeat(me);
  const [shown, setShown] = useState('');
  const key =
    phase === 'roll' && !rolling && !cinema && me && !me.isCpu
      ? `${turn}:${me.id}`
      : '';
  useEffect(() => {
    if (!key) return;
    setShown(key);
    const t = setTimeout(() => setShown(''), 1400);
    return () => clearTimeout(t);
  }, [key]);
  if (!shown || shown !== key || !me) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[24%] z-20 h-40 overflow-hidden sm:h-60">
      <div key={shown} className="h-full animate-banner-run">
        <div
          className="speed-lines absolute inset-x-[-5%] inset-y-5 -skew-y-2 border-y-[5px] border-white shadow-[0_8px_24px_rgba(11,28,74,.45)] sm:inset-y-8"
          style={{ backgroundColor: me.color }}
        />
        <div className="absolute inset-0 flex items-end justify-center gap-2 sm:gap-6">
          <Boss
            seat={seat}
            mood="happy"
            className="h-40 w-32 drop-shadow-[0_6px_6px_rgba(11,28,74,.5)] sm:h-60 sm:w-52"
          />
          <div className="mb-9 text-white sm:mb-16">
            <p className="outlined-ink font-display text-xl sm:text-3xl">
              {monthOf(turn)}月
            </p>
            <p className="outlined-ink font-display text-3xl sm:text-6xl">
              {me.name}の番！
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** フェーズに応じた演出をひとつ出す。 */
export function PhaseOverlay() {
  const phase = useGameStore((s) => s.phase);
  const cpu = useActor()?.isCpu;
  // 締め日・決算・目的地到着は全員で見る。ほかのライバルの番のことは、
  // 手を止めずに Ticker が知らせる
  const all =
    phase === 'closing' || phase === 'settlement' || phase === 'arrival';
  const mine =
    !cpu &&
    (phase === 'square' ||
      phase === 'pay' ||
      phase === 'link' ||
      phase === 'sos' ||
      phase === 'mischief' ||
      phase === 'event');
  // 演出の裏にある盤面へ入力を漏らさない
  useInputLayer(Z.overlay - 1, { press: () => undefined }, all || mine);
  if (!all && !mine) return null;
  if (phase === 'closing') return <ClosingShow />;
  if (phase === 'square') return <SquareOverlay />;
  if (phase === 'pay') return <PayOverlay />;
  if (phase === 'link') return <LinkOverlay />;
  if (phase === 'sos') return <SosOverlay />;
  if (phase === 'event') return <EventOverlay />;
  if (phase === 'arrival') return <ArrivalOverlay />;
  if (phase === 'mischief') return <MischiefOverlay />;
  return <SettlementOverlay />;
}
