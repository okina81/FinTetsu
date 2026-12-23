import { useState } from 'react';
import { formatMan, useGameStore } from '@/store/gameStore';
import {
  HAND_CARDS,
  HAND_MAX,
  TARGET_CARDS,
  type HandCardId,
} from '@/game/handCards';
import { strikeWith } from '@/game/duel';
import { sfx } from '@/audio/sfx';
import { Face, Icon } from './Art';
import { Backdrop, Win, Z } from './Window';

/** カードの絵柄。 */
export function HandCardFace({
  id,
  large = false,
}: {
  id: HandCardId;
  large?: boolean;
}) {
  const c = HAND_CARDS[id];
  return (
    <span
      className={`flex flex-col overflow-hidden rounded-xl border-[3px] bg-white text-center shadow-[0_3px_0_rgba(16,34,84,.3)] ${large ? 'w-44 animate-pop-in' : 'h-full w-full'}`}
      style={{ borderColor: c.color }}
    >
      <span
        className="px-1 py-0.5 font-display text-[13px] text-white"
        style={{ backgroundColor: c.color }}
      >
        {c.name}
      </span>
      <span
        className="flex justify-center py-1"
        style={{
          background: `radial-gradient(circle, #fff 10%, ${c.color}55 100%)`,
        }}
      >
        <Icon name={id} className={large ? 'h-28 w-28' : 'h-16 w-16'} />
      </span>
      <span className="flex-1 px-1.5 pb-1.5 text-[11px] leading-tight">
        {c.description}
      </span>
    </span>
  );
}

const GROUP = {
  move: { name: 'すすむ', color: '#1b6fd0' },
  attack: { name: 'こうげき', color: '#c8202c' },
  guard: { name: 'まもり', color: '#2f6f5f' },
  help: { name: 'おたすけ', color: '#b97a00' },
} as const;

/** 手札からカードを使う。目や相手を選ぶカードは、続けて選ぶ。 */
export function CardsPanel({ onClose }: { onClose: () => void }) {
  const me = useGameStore((s) => s.players[s.currentPlayerIndex]);
  const used = useGameStore((s) => s.cardUsed);
  const phase = useGameStore((s) => s.phase);
  const [pick, setPick] = useState<number | null>(null);
  const [fail, setFail] = useState('');

  const use = (i: number, arg?: number) => {
    if (useGameStore.getState().useCard(i, arg)) {
      sfx.card();
      onClose();
    } else setFail(WHY[me.cards[i]] ?? '今は使えません');
  };
  const can = phase === 'roll' && !used && !me.isCpu;
  const picked = pick == null ? null : me.cards[pick];

  return (
    <Backdrop>
      <Win
        z={Z.panel}
        className="max-h-full w-full max-w-[820px] animate-pop-in"
        title={
          <span className="text-lg">
            {picked == null
              ? `手持ちカード ${me.cards.length}/${HAND_MAX}`
              : picked === 'exact'
                ? '出したい目を選ぶ'
                : `${HAND_CARDS[picked].name}：だれに使う？`}
          </span>
        }
        onCancel={() => {
          setFail('');
          if (pick == null) onClose();
          else setPick(null);
        }}
      >
        {pick == null && (
          <div className="grid grid-cols-2 gap-2 p-1 sm:grid-cols-4">
            {me.cards.map((id, i) => {
              const { group } = HAND_CARDS[id];
              const off = !can || group === 'guard';
              return (
                <button
                  key={`${id}-${i}`}
                  type="button"
                  data-first={i === 0 || undefined}
                  aria-disabled={off}
                  onClick={() => {
                    setFail('');
                    if (!can) return;
                    if (group === 'guard')
                      setFail('持っているだけで、攻撃を自動でふせぎます');
                    else if (id === 'exact' || TARGET_CARDS.has(id)) setPick(i);
                    else use(i);
                  }}
                  className="relative rounded-2xl p-1 outline-none transition focus:-translate-y-1 focus:bg-gold"
                >
                  <HandCardFace id={id} />
                  <span
                    className="absolute left-2.5 top-9 rounded-full px-1.5 text-[10px] text-white"
                    style={{ backgroundColor: GROUP[group].color }}
                  >
                    {GROUP[group].name}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {picked === 'exact' && (
          <div className="grid grid-cols-6 gap-2 p-1">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <button
                key={n}
                type="button"
                data-first={n === 1 || undefined}
                onClick={() => use(pick!, n)}
                className="btn h-16 font-display text-3xl"
              >
                {n}
              </button>
            ))}
          </div>
        )}
        {picked != null && picked !== 'exact' && (
          <Targets card={picked} onPick={(seat) => use(pick!, seat)} />
        )}
        <p
          className={`mt-2 text-center text-sm ${fail ? 'text-minus' : 'text-ink-soft'}`}
        >
          {fail ||
            (picked == null
              ? 'カードはサイコロの前に、1回の番で1枚だけ使えます'
              : HAND_CARDS[picked].group === 'attack'
                ? '相手が「まもり」のカードを持っていると、ふせがれます'
                : 'もどる：カードを選びなおす')}
        </p>
      </Win>
    </Backdrop>
  );
}

/** 相手選び。使ったらどうなるかを、選ぶ前に見せる。 */
function Targets({
  card,
  onPick,
}: {
  card: HandCardId;
  onPick: (seat: number) => void;
}) {
  const st = useGameStore();
  const me = st.players[st.currentPlayerIndex];
  const rivals = st.players
    .map((p, seat) => ({ p, seat }))
    .filter(({ p }) => p.id !== me.id && !p.bankrupt);
  return (
    <div className="flex flex-col gap-2 p-1 sm:flex-row">
      <div className="hidden w-40 shrink-0 sm:block">
        <HandCardFace id={card} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {rivals.map(({ p, seat }, i) => {
          const hit = strikeWith(st, card, me.id, p.id, 0);
          return (
            <button
              key={p.id}
              type="button"
              data-first={i === 0 || undefined}
              aria-disabled={!hit}
              onClick={() => hit && onPick(seat)}
              className={`cmd bg-white ${hit ? '' : 'cmd-off'}`}
            >
              <Face seat={seat} color={p.color} className="h-12 w-12" />
              <span className="min-w-0 flex-1 text-left">
                <span className="flex items-baseline justify-between gap-2">
                  <b>{p.name}</b>
                  <span className="text-xs text-ink-soft">
                    総資産 {formatMan(st.totalAssets(p.id))} ／ カード
                    {p.cards.length}枚
                  </span>
                </span>
                <span className="block text-sm">
                  {!hit
                    ? '効き目なし'
                    : card === 'steal'
                      ? `${p.cards.length}枚のうち、どれか1枚をうばう`
                      : `使うと… ${hit.text}`}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 使えなかった理由。 */
const WHY: Partial<Record<HandCardId, string>> = {
  factoring: '売掛金がないので使えません',
  reschedule: '買掛金がないので使えません',
  talisman: 'アカジンがついていないので使えません',
  charter: '今は飛べる場所がありません',
  insurance: 'もう保険に入っています',
  booster: 'もう倍増伝票を使っています',
  gather: '呼びよせられる相手がいません',
  cancel: '帳消しにする買掛金がありません',
};
