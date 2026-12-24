import { useEffect, useMemo, useState } from 'react';
import { FORMS, formOf } from '@/game/akajin';
import { formatMan, useGameStore, type GameStore } from '@/store/gameStore';
import { economyLabel, type EconomyLevel } from '@/game/finance';
import { useForecast, lineIncome } from '@/hooks/useForecast';
import { useViewStore } from '@/store/viewStore';
import { useSettingsStore } from '@/store/settingsStore';
import {
  monthOf,
  nextClosing,
  seasonOf,
  yearOf,
  type Season,
} from '@/game/calendar';
import { graphDistance } from '@/game/pathfind';
import { sendMapCommand } from '@/game/mapControl';
import { COASTLINE, GRID_COLS, GRID_ROWS } from '@/game/boardData';
import { CITY_BY_ID, NODE_BY_ID } from '@/game/mapData';
import { useNarrator } from '@/store/narrator';
import { useCountUp } from '@/hooks/useCountUp';
import type { Player } from '@/game/types';
import { Boss, Face, Icon, type IconName, type Mood } from './Art';
import { EconomyBars, MonthPips } from './Glyphs';
import { pressButton, releaseButton, type Button } from '@/input/input';

const SEASON: Record<Season, { icon: IconName; bg: string }> = {
  spring: { icon: 'spring', bg: 'from-[#ff9cc0] to-[#ec5f93]' },
  summer: { icon: 'summer', bg: 'from-[#5cc9ff] to-[#1583d8]' },
  autumn: { icon: 'autumn', bg: 'from-[#ffac5a] to-[#d8601a]' },
  winter: { icon: 'winter', bg: 'from-[#9fc4e8] to-[#5a80b8]' },
};

/** 左上：年月・目的地までの距離・景気。 */
export function StatusPlates() {
  const turn = useGameStore((s) => s.turn);
  const maxTurn = useGameStore((s) => s.config.maxTurn);
  const economy = useGameStore((s) => s.economy);
  const destination = useGameStore((s) => s.destination);
  const pos = useGameStore((s) => s.players[s.currentPlayerIndex]?.position);
  const season = SEASON[seasonOf(turn)];
  // 抽選の結果が先に見えてしまわないように隠す
  const secret = useViewStore((s) => s.cinema === 'spin');
  const arriving = useGameStore((s) => s.phase === 'arrival');
  const hidden = secret || arriving;
  const left =
    destination && pos && !hidden ? graphDistance(pos, destination) : null;

  return (
    <div className="flex shrink-0 flex-col items-start gap-1.5">
      <div
        className={`flex items-baseline gap-1 rounded-xl border-[3px] border-white bg-gradient-to-b ${season.bg} px-2.5 py-0.5 font-display text-white shadow-[0_3px_0_rgba(16,34,84,.35)]`}
      >
        <Icon
          name={season.icon}
          className="-my-1 h-7 w-7 self-center sm:h-10 sm:w-10"
        />
        <span className="text-lg sm:text-2xl">{yearOf(turn)}</span>
        <span className="text-[11px] sm:text-sm">年目</span>
        <span className="text-xl sm:text-3xl">{monthOf(turn)}</span>
        <span className="text-[11px] sm:text-sm">月</span>
        <span className="ml-1 hidden text-[11px] opacity-90 sm:inline">
          全{maxTurn / 12}年
        </span>
      </div>
      {destination && (
        <button
          type="button"
          onClick={() =>
            sendMapCommand({ type: 'peek', cityId: destination, ms: 2200 })
          }
          title="目的地を見る"
          className="win pointer-events-auto flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 text-left text-xs sm:text-sm"
        >
          <Icon name="goal" className="-my-1 h-7 w-7 sm:h-9 sm:w-9" />
          <span className="font-display text-sm sm:text-lg">
            {hidden ? '？？？' : CITY_BY_ID[destination]?.name}
          </span>
          {left != null && (
            <span
              aria-label={`あと${left}マス`}
              className="flex h-7 min-w-7 items-center justify-center rounded-md bg-minus px-1 font-display text-base text-white shadow-[inset_0_0_0_2px_#fff,0_0_0_2px_#d3222f] sm:h-8 sm:min-w-8 sm:text-xl"
            >
              {left}
            </span>
          )}
        </button>
      )}
      <ClosingPlate />
      <Economy level={economy} />
    </div>
  );
}

/** 次の締め日の見通し（自分の会社）。足りなければ赤くなる。 */
function ClosingPlate() {
  const turn = useGameStore((s) => s.turn);
  const human = useGameStore((s) => s.players.find((p) => !p.isCpu));
  const setPanel = useViewStore((s) => s.setPanel);
  const f = useForecast();
  const a = f.accounts.find((x) => x.playerId === human?.id);
  if (!human || human.bankrupt || !a) return null;
  const left = nextClosing(turn) - turn;
  const pay = a.due + a.prepay + a.fixed + a.loss;
  const income = lineIncome(f, human.id);
  return (
    <button
      type="button"
      onClick={() => setPanel('company')}
      title="締め日に、払うお金と入るお金"
      className={`win pointer-events-auto whitespace-nowrap px-2.5 py-0.5 text-left text-[11px] sm:text-sm ${a.failed ? 'win-red' : ''}`}
    >
      <span className="flex items-center gap-1.5">
        <Icon name="link" className="-my-1 h-6 w-6 sm:h-7 sm:w-7" />
        <span className="sr-only">締め日</span>
        <MonthPips left={left} />
      </span>
      <span className="flex gap-2 tabular-nums">
        <span className="text-minus" aria-label={`払う ${formatMan(pay)}`}>
          −{formatMan(pay)}
        </span>
        <span className="text-plus" aria-label={`入る ${formatMan(income)}`}>
          ＋{formatMan(income)}
        </span>
      </span>
      {a.failed && (
        <span
          aria-label={`あと${formatMan(a.short)}足りない`}
          className="mt-0.5 block animate-pulse rounded bg-minus px-1.5 text-center font-display text-white"
        >
          ⚠ −{formatMan(a.short)}
        </span>
      )}
    </button>
  );
}

function Economy({ level }: { level: EconomyLevel }) {
  return (
    <div
      className="flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px]"
      role="img"
      aria-label={`景気：${economyLabel(level)}`}
      title={`景気：${economyLabel(level)}。好況ほど売上と拠点の時価が上がる`}
    >
      <EconomyBars level={level} />
    </div>
  );
}

/** 右上：社長の資産一覧。クリックで会社情報。 */
export function PlayerList() {
  const players = useGameStore((s) => s.players);
  const cur = useGameStore((s) => s.currentPlayerIndex);
  const setPanel = useViewStore((s) => s.setPanel);
  // 総資産は拠点・掛け・景気にも左右されるので、それらの変化でも数え直す
  useGameStore((s) => s.branches);
  useGameStore((s) => s.credits);
  useGameStore((s) => s.economy);
  const total = useGameStore((s) => s.totalAssets);
  const rows = players.map((p) => ({ p, assets: total(p.id) }));
  const rank = [...rows].sort(
    (a, b) => +a.p.bankrupt - +b.p.bankrupt || b.assets - a.assets,
  );
  return (
    <button
      type="button"
      onClick={() => setPanel('company')}
      title="会社情報を開く"
      className="pointer-events-auto flex min-w-0 flex-col gap-1 text-left"
    >
      {rows.map(({ p, assets }, i) => (
        <PlayerRow
          key={p.id}
          p={p}
          assets={assets}
          rank={rank.findIndex((r) => r.p.id === p.id) + 1}
          active={i === cur}
          seat={i}
        />
      ))}
    </button>
  );
}

function PlayerRow({
  p,
  assets,
  rank,
  active,
  seat,
}: {
  p: Player;
  assets: number;
  rank: number;
  active: boolean;
  seat: number;
}) {
  const shown = useCountUp(assets);
  const haunt = useGameStore((s) =>
    s.akajin?.holderId === p.id ? formOf(s.akajin) : null,
  );
  const haunted = haunt != null && haunt !== 'black';
  return (
    <span
      className={`flex items-center gap-1.5 rounded-lg border-2 px-1.5 py-0.5 text-[11px] text-white transition-transform sm:text-sm ${active ? 'border-gold sm:-translate-x-2' : 'border-white/80'}`}
      style={{
        backgroundColor: p.bankrupt ? '#7a8192' : p.color,
        boxShadow: active ? '0 0 0 2px #1d2b57' : '0 2px 0 rgba(16,34,84,.3)',
      }}
    >
      <span className="w-4 text-center font-display sm:w-5">{rank}</span>
      <Face
        seat={seat}
        mood={
          p.bankrupt || haunted
            ? 'sad'
            : rank === 1 || haunt
              ? 'happy'
              : 'normal'
        }
        className="-my-0.5 h-6 w-6 sm:-my-1 sm:h-9 sm:w-9"
      />
      <span className="row-name min-w-0 max-w-[5em] truncate sm:w-[7em] sm:max-w-none">
        {p.name}
      </span>
      {haunt && (
        <img
          src={`/img/ak_${haunt}.webp`}
          alt={`${FORMS[haunt].name}がついている`}
          title={`${FORMS[haunt].name}：${FORMS[haunt].hint}`}
          className="-my-1 h-5 w-5 sm:h-6 sm:w-6"
        />
      )}
      {p.slow && <span title="次のサイコロは1〜3">🐢</span>}
      {p.skip > 0 && (
        <span title="次の番は休み">
          <Icon name="strike" className="h-5 w-5" />
        </span>
      )}
      <span
        className={`ml-auto whitespace-nowrap rounded px-1 text-right font-extrabold tabular-nums ${assets < 0 ? 'bg-minus' : 'bg-black/25'} sm:min-w-[7.5em]`}
      >
        {p.bankrupt ? '脱落' : formatMan(shown)}
      </span>
    </span>
  );
}

/** 盤面全体の縮図。タップした場所へカメラを動かす。 */
export function MiniMap() {
  const players = useGameStore((s) => s.players);
  const cur = useGameStore((s) => s.currentPlayerIndex);
  const destination = useGameStore((s) => s.destination);
  const d = useMemo(
    () =>
      COASTLINE.map(
        (r) => `M${r.map(([x, y]) => `${x} ${y}`).join('L')}Z`,
      ).join(''),
    [],
  );
  const dest = destination ? NODE_BY_ID[destination] : null;
  return (
    <svg
      viewBox={`-1 -1 ${GRID_COLS + 2} ${GRID_ROWS + 2}`}
      className="h-36 w-32 rounded-xl border-[3px] border-white bg-[#6cb9f5]/90 shadow-[0_3px_0_rgba(16,34,84,.35)] lg:h-44 lg:w-40"
      role="img"
      aria-label="全体マップ"
    >
      <path d={d} fill="#8fd06a" stroke="#fff" strokeWidth=".5" />
      {dest && (
        <circle
          cx={dest.col}
          cy={dest.row}
          r="2.4"
          fill="none"
          stroke="#d3222f"
          strokeWidth="1.3"
        >
          <animate
            attributeName="r"
            values="1.4;3.2;1.4"
            dur="1.2s"
            repeatCount="indefinite"
          />
        </circle>
      )}
      {players.map((p, i) => {
        const n = NODE_BY_ID[p.position];
        return p.bankrupt || !n ? null : (
          <circle
            key={p.id}
            cx={n.col}
            cy={n.row}
            r={i === cur ? 1.9 : 1.4}
            fill={p.color}
            stroke="#fff"
            strokeWidth=".6"
          />
        );
      })}
    </svg>
  );
}

/** 指で遊ぶときだけ出す（マウスはホイールで拡大できる）。 */
const TOUCH = '!hidden [@media(pointer:coarse)]:!flex';

/** 右下：ズームとマップ切替。 */
export function MapButtons() {
  const mode = useViewStore((s) => s.mode);
  const b =
    'pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-frame-dark/90 text-lg text-white shadow-[0_3px_0_rgba(16,34,84,.35)] active:translate-y-0.5';
  return (
    <div className="flex shrink-0 flex-col gap-1.5">
      <button
        type="button"
        aria-label="拡大"
        className={`${b} ${TOUCH}`}
        onClick={() => sendMapCommand({ type: 'zoom', delta: 1 })}
      >
        ＋
      </button>
      <button
        type="button"
        aria-label="縮小"
        className={`${b} ${TOUCH}`}
        onClick={() => sendMapCommand({ type: 'zoom', delta: -1 })}
      >
        −
      </button>
      {mode === 'map' && (
        <button
          type="button"
          aria-label="列車へ戻る"
          className={b}
          onClick={() => sendMapCommand({ type: 'centerPlayer' })}
        >
          <Icon name="train" className="h-8 w-8" />
        </button>
      )}
      <button
        type="button"
        aria-label="メニュー"
        className={b}
        onClick={() => useViewStore.getState().setPanel('more')}
      >
        <Icon name="gear" className="h-7 w-7" />
      </button>
    </div>
  );
}

/** ログ用の先頭の絵文字を、画面では省く。 */
const plain = (m: string) =>
  m.replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '');

/** 1 文字ずつ出す。読み上げには全文を渡す。 */
function Typed({ text }: { text: string }) {
  const [n, setN] = useState(0);
  const chars = [...text];
  useEffect(() => {
    if (useSettingsStore.getState().calm) return setN(Infinity);
    setN(0);
    const t = setInterval(() => setN((k) => k + 1), 22);
    const stop = setTimeout(() => clearInterval(t), 22 * (text.length + 2));
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
  }, [text]);
  const done = n >= chars.length;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {chars.slice(0, n).join('')}
        <span className="opacity-0">{chars.slice(n).join('')}</span>
        {done && (
          <span className="ml-1 inline-block animate-bounce text-xs text-minus">
            ▼
          </span>
        )}
      </span>
    </>
  );
}

/** いまの出来事に合わせた、番の社長の顔。 */
function moodNow(s: GameStore): Mood {
  const me = s.players[s.currentPlayerIndex];
  if (me?.bankrupt) return 'sad';
  switch (s.phase) {
    case 'arrival':
      return 'happy';
    case 'pay':
      return 'shock';
    case 'mischief':
      return s.mischief?.form === 'black' ? 'happy' : 'shock';
    case 'square':
      return s.square?.kind === 'minus' ? 'sad' : 'happy';
    case 'move':
      return 'smug';
    default:
      return 'normal';
  }
}

/** 実況の出来事を、読む前に絵で伝える。 */
function iconOf(text: string): IconName {
  const hit = (
    [
      [/買収/, 'takeover'],
      [/出店/, 'build'],
      [/拡大/, 'upgrade'],
      [/売却/, 'home'],
      [/線/, 'link'],
      [/アカジン|とりつ/, 'talisman'],
      [/飛んだ|空港/, 'airport'],
      [/温泉|商談|湯/, 'spa'],
      [/福引|等「/, 'lottery'],
      [/支払|掛け|手形|貸し/, 'deal'],
      [/カード|「/, 'card'],
      [/倒産/, 'happening'],
    ] as [RegExp, IconName][]
  ).find(([re]) => re.test(text));
  return hit?.[1] ?? 'train';
}

/** 下のメッセージ欄。 */
export function MessageWindow() {
  const message = useGameStore((s) => s.message);
  const me = useGameStore((s) => s.players[s.currentPlayerIndex]);
  const phase = useGameStore((s) => s.phase);
  const seat = useGameStore((s) => s.currentPlayerIndex);
  const spin = useViewStore((s) => s.cinema === 'spin');
  const mood = useGameStore(moodNow);
  const line = useNarrator((s) => s.line);
  const click = useSettingsStore((s) => s.rivalPace === 'click');
  const waiting = me?.isCpu && phase === 'roll';
  return (
    <div className="win relative flex min-h-[52px] items-center gap-2 py-1.5 pl-[72px] pr-3 text-[13px] leading-snug sm:min-h-[60px] sm:pl-[104px] sm:pr-4 sm:text-base">
      <Boss
        key={`${seat}${mood}`}
        seat={seat}
        mood={mood}
        className="pointer-events-none absolute bottom-0 left-1 -mb-1 h-[84px] w-[66px] animate-slide-up object-cover object-bottom sm:h-[124px] sm:w-[96px]"
      />
      <span
        className="shrink-0 rounded-md px-2 py-0.5 text-xs text-white sm:text-sm"
        style={{ backgroundColor: me?.color }}
      >
        {me?.name}
      </span>
      {line && (
        <Icon
          name={iconOf(line.text)}
          className="-my-2 h-10 w-10 animate-pop-in"
        />
      )}
      <p aria-live="polite" className="min-w-0 flex-1">
        <Typed
          text={
            spin
              ? '目的地を抽選中…'
              : line
                ? line.text
                : waiting
                  ? `${me.name}の番です`
                  : plain(message)
          }
        />
      </p>
      {line && line.cash !== 0 && (
        <span
          className={`shrink-0 rounded-lg bg-white px-3 py-0.5 font-display text-lg ${line.cash > 0 ? 'text-plus' : 'text-minus'}`}
        >
          あなた {line.cash > 0 ? '＋' : '−'}
          {formatMan(Math.abs(line.cash))}
        </span>
      )}
      {line && click && (
        <span
          aria-label="クリックで次へ"
          className="flex h-9 w-9 shrink-0 animate-bob items-center justify-center rounded-full bg-gold text-lg text-ink"
        >
          ▶
        </span>
      )}
      {me && !me.bankrupt && !line?.cash && <Cash value={me.cash} />}
    </div>
  );
}

/** 手番の社長の持ち金。 */
function Cash({ value }: { value: number }) {
  const v = useCountUp(value);
  return (
    <span className="ml-auto hidden shrink-0 items-baseline gap-1.5 rounded-lg bg-frame-dark px-3 py-0.5 text-white sm:flex">
      <span className="text-xs">持ち金</span>
      <span
        className={`font-display text-2xl tabular-nums ${v < 0 ? 'text-[#ff9ea4]' : 'text-gold'}`}
      >
        {formatMan(v)}
      </span>
    </span>
  );
}

/** タッチ端末用の十字キーと A/B。 */
export function TouchPad() {
  const hold = (b: Button) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      pressButton(b);
    },
    onPointerUp: () => releaseButton(b),
    onPointerCancel: () => releaseButton(b),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const k =
    'flex items-center justify-center bg-[#1d2b57]/75 text-white active:bg-[#1d2b57] touch-none';
  return (
    <div className="pointer-events-auto hidden shrink-0 items-end justify-between gap-6 [@media(pointer:coarse)]:flex">
      <div className="grid grid-cols-3 grid-rows-3">
        {(
          [
            ['up', '▲', 'col-start-2 row-start-1 rounded-t-lg'],
            ['left', '◀', 'col-start-1 row-start-2 rounded-l-lg'],
            ['right', '▶', 'col-start-3 row-start-2 rounded-r-lg'],
            ['down', '▼', 'col-start-2 row-start-3 rounded-b-lg'],
          ] as const
        ).map(([b, t, pos]) => (
          <button
            key={b}
            type="button"
            aria-label={{ up: '上', left: '左', right: '右', down: '下' }[b]}
            className={`h-11 w-11 ${k} ${pos}`}
            {...hold(b)}
          >
            {t}
          </button>
        ))}
        <span className="col-start-2 row-start-2 bg-[#1d2b57]/75" />
      </div>
    </div>
  );
}
