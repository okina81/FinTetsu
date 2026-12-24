import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  closingGift,
  formatMan,
  useGameStore,
  type GameStore,
} from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useViewStore, type Flow } from '@/store/viewStore';
import { useAdvice } from '@/hooks/useAdvice';
import { useLesson } from '@/hooks/useLesson';
import { useAutoNext } from '@/hooks/useAutoNext';
import { useCountUp } from '@/hooks/useCountUp';
import { monthOf, nextClosing } from '@/game/calendar';
import {
  closeBooks,
  multOf,
  ownersOf,
  REVIVE_CASH,
  type Account,
  type ClosingReport,
} from '@/game/domino';
import { HAND_CARDS } from '@/game/handCards';
import { CITY_BY_ID } from '@/game/mapData';
import { WHOLESALER, type Player } from '@/game/types';
import { sfx } from '@/audio/sfx';
import { useInputLayer } from '@/input/input';
import { Boss, Face, Icon } from './Art';
import { Key, PayWhen } from './Glyphs';
import { Star } from './Guide';
import { Sheet, useActor } from './Sheet';
import { Tip } from './Tip';
import { Win, Z } from './Window';

const cityName = (id: string) => CITY_BY_ID[id]?.name ?? id;
const seatIn = (players: Player[], id: string) =>
  Math.max(
    0,
    players.findIndex((p) => p.id === id),
  );

/** 選ぶと結果が決まる、大きな二択ボタン。 */
export function Pick({
  title,
  amount,
  plus = false,
  children,
  off = false,
  first = false,
  star = false,
  onSelect,
}: {
  title: ReactNode;
  amount?: ReactNode;
  plus?: boolean;
  children?: ReactNode;
  off?: boolean;
  first?: boolean;
  /** おすすめの印。はじめのカーソルもここに置く。 */
  star?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      data-first={first || star || undefined}
      aria-disabled={off}
      onClick={() => !off && onSelect()}
      className="btn flex min-h-24 flex-1 flex-col gap-0.5 px-2 py-2 text-base"
    >
      {star && <Star />}
      <span>{title}</span>
      {amount != null && (
        <span
          className={`font-display text-xl tabular-nums sm:text-2xl ${plus ? 'text-plus' : 'text-minus'}`}
        >
          {amount}
        </span>
      )}
      <span className="text-xs leading-snug text-ink-soft">{children}</span>
    </button>
  );
}

/** その選択をしたら、次の集金日に足りるか。 */
export function Outlook({ patch }: { patch: Partial<GameStore> }) {
  const s = useGameStore.getState();
  const me = s.players[s.currentPlayerIndex];
  const a = closeBooks({ ...s, ...patch }, nextClosing(s.turn)).accounts.find(
    (x) => x.playerId === me.id,
  );
  if (!a) return null;
  return a.failed ? (
    <b
      aria-label={`集金日に${formatMan(a.short)}足りない`}
      className="rounded-full bg-minus px-2 py-0.5 text-sm text-white"
    >
      ⚠ −{formatMan(a.short)}
    </b>
  ) : (
    <b
      aria-label="集金日の支払いは足りる"
      className="rounded-full bg-good px-2.5 py-0.5 text-sm text-white"
    >
      ✓
    </b>
  );
}

/** 他社の駅：お代を払う。足りなければ、集金日にあとで払う。 */
export function PayOverlay() {
  const bill = useGameStore((s) => s.bill);
  const st = useGameStore.getState();
  const me = useActor();
  if (!bill || !me) return null;
  const owner = st.players.find((p) => p.id === bill.ownerId);
  const left = nextClosing(st.turn) - st.turn;
  const poor = me.cash < bill.cash;
  return (
    <Sheet low tone="red" title={`${cityName(bill.cityId)}駅でお買い物`}>
      <p className="mb-2 flex items-center justify-center gap-2 text-sm">
        <Face
          seat={seatIn(st.players, bill.ownerId)}
          mood="smug"
          color={owner?.color}
          className="h-9 w-9"
        />
        <span>
          <span style={{ color: owner?.color }}>{owner?.name}</span>
          の店だ。お代を払おう
        </span>
      </p>
      <div className="flex gap-2">
        {/* 払えるなら払う。足りないときだけ、あとで払う */}
        {!poor && (
          <Pick
            first={!poor}
            title="払う"
            amount={formatMan(bill.cash)}
            onSelect={() => st.payBill('cash')}
          >
            <Outlook
              patch={{
                players: st.players.map((p) =>
                  p.id === me.id ? { ...p, cash: p.cash - bill.cash } : p,
                ),
              }}
            />
          </Pick>
        )}
        {poor && (
          <Pick
            first={poor}
            title={
              <>
                あとで払う
                <PayWhen left={left} at="closing" />
              </>
            }
            amount={formatMan(bill.credit)}
            onSelect={() => st.payBill('credit')}
          >
            <Outlook
              patch={{
                credits: [
                  ...st.credits,
                  {
                    id: 'C0',
                    supplierId: bill.ownerId,
                    buyerId: me.id,
                    amount: bill.credit,
                    dueTurn: nextClosing(st.turn),
                  },
                ],
              }}
            />
          </Pick>
        )}
      </div>
    </Sheet>
  );
}

/** 赤マス：お金を払う。足りなければ、集金日にあとで払う。 */
export function MinusPicks({ amount, bill }: { amount: number; bill: number }) {
  const st = useGameStore.getState();
  const me = useActor();
  if (!me) return null;
  const short = amount - me.cash;
  const left = nextClosing(st.turn) - st.turn;
  return (
    <div className="flex gap-2">
      {/* 払えるなら払う。足りないときだけ、あとで払う */}
      {short <= 0 && (
        <Pick
          first
          title="払う"
          amount={formatMan(amount)}
          onSelect={() => st.chooseSquare(0)}
        >
          <Outlook
            patch={{
              players: st.players.map((p) =>
                p.id === me.id ? { ...p, cash: p.cash - amount } : p,
              ),
            }}
          />
        </Pick>
      )}
      {short > 0 && (
        <Pick
          first
          title={
            <>
              あとで払う
              <PayWhen left={left} at="closing" />
            </>
          }
          amount={formatMan(bill)}
          onSelect={() => st.chooseSquare(1)}
        >
          <Outlook
            patch={{
              credits: [
                ...st.credits,
                {
                  id: 'C0',
                  supplierId: WHOLESALER,
                  buyerId: me.id,
                  amount: bill,
                  dueTurn: nextClosing(st.turn),
                },
              ],
            }}
          />
        </Pick>
      )}
    </div>
  );
}

/** 線の相手選び。候補ごとに、入るお金の見込みを並べる。 */
export function LinkOverlay() {
  const link = useGameStore((s) => s.link);
  const st = useGameStore.getState();
  const setPreview = useViewStore((s) => s.setLinkPreview);
  const best = useAdvice().link;
  const lesson = useLesson() != null;
  useEffect(() => () => setPreview(null), [setPreview]);
  if (!link) return null;
  return (
    <Sheet
      low
      wide
      title={
        <>
          <Icon name="link" className="-my-2 mr-1 h-9 w-9" />
          どの店とつなぐ？
        </>
      }
      onCancel={lesson ? undefined : () => st.chooseLink(null)}
    >
      <ul className="flex flex-col gap-1.5">
        {link.options.map((o, i) => {
          if (lesson && i !== best) return null;
          const partner = st.players.find((p) => p.id === o.partnerId);
          const show = (credit: boolean) => ({
            onFocus: () => setPreview({ a: o.a, b: o.b, credit }),
          });
          return (
            <li
              key={`${o.a}-${o.b}`}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-white px-2 py-1 sm:py-2"
            >
              <span className="flex w-full items-baseline justify-between gap-2 sm:block sm:w-auto sm:flex-1">
                <span className="block font-display">
                  {cityName(o.a)} ⇄ {cityName(o.b)}
                </span>
                <span className="block text-xs text-ink-soft">
                  {partner ? (
                    <>
                      <span style={{ color: partner.color }}>
                        {partner.name}
                      </span>
                    </>
                  ) : (
                    '自分の店どうし'
                  )}
                  {o.mixed && <b className="ml-1 text-good">産地直送＋40%</b>}
                </span>
              </span>
              {i === best && <Star />}
              <button
                type="button"
                data-first={i === (best ?? 0) || undefined}
                {...show(false)}
                onClick={() => st.chooseLink(i, false)}
                className={`btn flex-[2] flex-col gap-0 px-2 py-1 sm:flex-none sm:px-3 ${i === best ? 'btn-gold' : ''}`}
              >
                <span>
                  つなぐ <b className="text-plus">+{formatMan(o.cashGain)}</b>
                </span>
                <span className="text-[11px] text-ink-soft">
                  3か月ごとに入る
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-xs text-ink-soft">
          {lesson
            ? 'いちばんお金がふえる相手だから、おすすめ！'
            : '金額は、集金日ごとに入るお金のめやす'}
        </p>
        {!lesson && (
          <button
            type="button"
            className="btn"
            onClick={() => st.chooseLink(null)}
          >
            {st.link?.square ? 'もどる' : 'やめておく'}
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** 取引先が倒れそう：助ける / 線を切る / 様子を見る。 */
export function SosOverlay() {
  const sos = useGameStore((s) => s.sos);
  const best = useAdvice().sos;
  const st = useGameStore.getState();
  const me = useActor();
  if (!sos || !me) return null;
  const p = st.players.find((x) => x.id === sos.partnerId);
  const poor = me.cash < sos.need;
  return (
    <Sheet low wide tone="red" title="つながった会社からのSOS！">
      <Tip id="sos">つながった会社が倒産すると、あなたも損をします。</Tip>
      <div className="mb-2 flex items-center gap-3">
        <Boss
          seat={seatIn(st.players, sos.partnerId)}
          mood="sad"
          className="-my-2 h-28 w-24 animate-shiver"
        />
        <p className="rounded-2xl bg-white p-3 text-sm sm:text-base">
          <span style={{ color: p?.color }}>{p?.name}</span>
          は、今月末に払えそうにない。
          <br />
          倒産すると、あなたも
          <b className="text-minus">{formatMan(sos.loss)}</b>の損！
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Pick
          title="助ける"
          star={best === 'help'}
          amount={`${formatMan(sos.need)}貸す`}
          off={poor}
          onSelect={() => st.answerSos('help')}
        >
          {poor
            ? 'お金が足りません'
            : `${monthOf(nextClosing(st.turn + 1))}月末に${formatMan(sos.back)}戻る`}
        </Pick>
        <Pick
          title="線を切る"
          star={best === 'cut'}
          onSelect={() => st.answerSos('cut')}
        >
          巻きこまれない。でも、入るお金はへる
        </Pick>
        {/* うっかり決定しても、お金も線も失わない選択肢から始める */}
        <Pick
          first={!best}
          title="様子を見る"
          onSelect={() => st.answerSos('wait')}
        >
          月末までに、立ち直るかもしれない
        </Pick>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- 集金日
type Step = {
  /** ひとまとまりの場面。クリックで次の場面へ飛ぶ。 */
  scene: number;
  ms: number;
  flow: Flow;
  sound?: () => void;
  view: ReactNode;
};

const paidOf = (a: Account) => a.due + a.prepay + a.fixed + a.loss;

/** 報告書から、見せる順番を組み立てる。自分の網は最後。 */
function stepsOf(r: ClosingReport, s: GameStore, selfId: string): Step[] {
  const steps: Step[] = [];
  const lineOf = new Map(s.lines.map((l) => [l.id, l]));
  const nameOf = (id: string) => (
    <span style={{ color: s.players.find((p) => p.id === id)?.color }}>
      {s.players.find((p) => p.id === id)?.name}
    </span>
  );
  const broken: string[] = [];
  const lit: string[] = [];

  let scene = 0;
  steps.push({
    scene,
    ms: 1900,
    flow: { frame: s.lines.map((l) => l.id), now: null, ms: 0, lit, broken },
    sound: sfx.closing,
    view: (
      <p className="outlined-ink animate-stamp text-center font-display text-5xl text-gold sm:text-7xl">
        {monthOf(r.turn)}月の集金日！
      </p>
    ),
  });

  r.failures.forEach((f, i) => {
    broken.push(...f.cut);
    steps.push({
      scene: ++scene,
      ms: 3400,
      flow: {
        frame: f.cut,
        now: null,
        ms: 0,
        lit: [],
        broken: [...broken],
      },
      sound: sfx.crash,
      view: (
        <div className="win win-red flex animate-pop-in items-center gap-3 px-5 py-2">
          <Boss
            seat={seatIn(s.players, f.playerId)}
            mood="shock"
            className="h-24 w-20 animate-shiver sm:h-32 sm:w-28"
          />
          <div>
            {i > 0 && f.by && (
              <p className="font-display text-sm text-minus">
                連鎖 {i + 1}社め！
              </p>
            )}
            <p className="font-display text-xl text-minus sm:text-3xl">
              {nameOf(f.playerId)}が倒産！
            </p>
            <p className="text-sm">
              {f.by ? (
                <>{nameOf(f.by)}の倒産に巻きこまれた</>
              ) : (
                '支払いのお金が足りなかった'
              )}
            </p>
          </div>
        </div>
      ),
    });
  });

  // ライバルの網は、いちばん大きい 1 つだけ。残りは結果の表で分かる
  const rival = r.nets
    .filter((n) => !n.owners.includes(selfId))
    .sort((a, b) => b.total - a.total)
    .slice(0, 1);
  const own = r.nets
    .filter((n) => n.owners.includes(selfId))
    .sort((a, b) => a.total - b.total);
  const nets = [...rival, ...own];
  for (const n of nets) {
    const mine = n.owners.includes(selfId);
    scene++;
    const owners = new Set<string>();
    n.lineIds.forEach((id, k) => {
      const l = lineOf.get(id);
      if (l) ownersOf(l, s.branches).forEach((o) => owners.add(o));
      // はじめはゆっくり、だんだん速く
      const ms = mine
        ? Math.max(180, 700 - k * 60)
        : Math.max(120, 420 - k * 50);
      const mult = multOf(k + 1, owners.size);
      const share = (k + 1) / n.lineIds.length;
      steps.push({
        scene,
        ms,
        flow: { frame: n.lineIds, now: id, ms, lit: [...lit], broken },
        sound: () => sfx.domino(k),
        view: (
          <Running
            mine={mine}
            count={k + 1}
            mult={mult}
            value={Math.round((mine ? n.income[selfId] : n.total) * share)}
          />
        ),
      });
      lit.push(id);
    });
    steps.push({
      scene,
      ms: mine ? 2800 : 1700,
      flow: { frame: n.lineIds, now: null, ms: 0, lit: [...lit], broken },
      sound: mine ? sfx.plus : undefined,
      view: (
        <Running
          mine={mine}
          done
          count={n.lineIds.length}
          mult={n.mult}
          value={mine ? n.income[selfId] : n.total}
        />
      ),
    });
  }
  return steps;
}

/** ドミノが流れている間の、本数・倍率・金額。 */
function Running({
  mine,
  count,
  mult,
  value,
  done = false,
}: {
  mine: boolean;
  count: number;
  mult: number;
  value: number;
  done?: boolean;
}) {
  const v = useCountUp(value, 160);
  return (
    <div
      className={`text-center font-display ${done ? 'animate-pop-in' : ''} ${mine ? '' : 'opacity-90'}`}
    >
      <p className="outlined-ink text-lg text-white sm:text-2xl">
        {mine ? 'あなたの網' : 'ライバルの網'} {count}本つながった！
      </p>
      <p className="flex items-baseline justify-center gap-3">
        <span
          className={`outlined-ink text-gold ${mine ? 'text-5xl sm:text-7xl' : 'text-3xl sm:text-4xl'}`}
        >
          ×{mult.toFixed(2)}
        </span>
        <span
          className={`outlined whitespace-nowrap tabular-nums text-plus ${mine ? 'text-3xl sm:text-5xl' : 'text-xl sm:text-3xl'}`}
        >
          ＋{formatMan(v)}
        </span>
      </p>
    </div>
  );
}

/** 集金日：倒産 → 入金ドミノ → まとめ。押すと次の場面へ飛ぶ。 */
export function ClosingShow() {
  const report = useGameStore((s) => s.closing);
  const setFlow = useViewStore((s) => s.setFlow);
  const steps = useMemo(() => {
    const s = useGameStore.getState();
    const self = s.players.find((p) => !p.isCpu)?.id ?? '';
    return report ? stepsOf(report, s, self) : [];
  }, [report]);
  const [i, setI] = useState(0);
  const step = steps[i];

  useEffect(() => {
    if (!step) {
      setFlow(null);
      return;
    }
    setFlow(step.flow);
    step.sound?.();
    const speed = useSettingsStore.getState().gameSpeed || 1;
    const t = setTimeout(() => setI((n) => n + 1), step.ms / speed);
    return () => clearTimeout(t);
  }, [step, setFlow]);
  useEffect(() => () => setFlow(null), [setFlow]);

  /** 次の場面の頭へ。最後なら結果へ。 */
  const skip = () =>
    setI((n) => {
      const k = steps.findIndex((x) => x.scene > steps[n].scene);
      return k < 0 ? steps.length : k;
    });
  useInputLayer(
    Z.overlay,
    { press: (b, repeat) => !repeat && (b === 'a' || b === 'b') && skip() },
    !!step,
  );
  if (!report) return null;
  if (!step) return <ClosingSummary report={report} />;
  return (
    <div
      className="absolute inset-0 z-40 flex cursor-pointer flex-col items-center justify-end gap-3 bg-gradient-to-t from-[#0b1c4a]/70 via-transparent to-transparent p-3 pb-10 sm:pb-14"
      onClick={skip}
    >
      {step.view}
      <p className="rounded-full bg-[#0b1c4a]/60 px-3 py-1 text-xs text-white">
        <span aria-label="クリックか決定ボタンで、次へ">▶</span>{' '}
        <Key>Enter</Key>
      </p>
    </div>
  );
}

/** 集金日のごほうびのカード。 */
function Gift({ playerId }: { playerId: string }) {
  const id = useGameStore((s) => closingGift(s, playerId));
  const card = HAND_CARDS[id];
  return (
    <p className="mt-2 flex items-center gap-2 rounded-xl border-2 border-gold bg-[#fff6d2] px-3 py-1 text-sm">
      <Icon name={id} className="h-10 w-10" />
      <span>
        集金日のごほうび：<b style={{ color: card.color }}>{card.name}</b>
        （ほかの社長にも1枚ずつとどきます）
      </span>
    </p>
  );
}

/** 会社ごとの「払った・入った」のまとめ。 */
function ClosingSummary({ report }: { report: ClosingReport }) {
  const players = useGameStore((s) => s.players);
  const close = useGameStore((s) => s.closeClosing);
  useAutoNext(close, 4500);
  const self = players.find((p) => !p.isCpu);
  const lost = report.failures.find((f) => f.playerId === self?.id);
  const rows = [...report.accounts].sort((a, b) => b.income - a.income);
  return (
    <Sheet
      wide
      tone={lost ? 'red' : 'gold'}
      title={`${monthOf(report.turn)}月の集金日の結果`}
      z={Z.overlay}
    >
      <Tip id="closing">
        お店が線でたくさんつながるほど、もらえるお金がふえます。
      </Tip>
      {lost && (
        <div className="mb-2 flex items-center gap-3 rounded-xl bg-[#ffe3e0] p-2 text-sm">
          <Boss seat={0} mood="lose" className="-my-1 h-20 w-16" />
          <p>
            {lost.by
              ? `${players.find((p) => p.id === lost.by)?.name}の倒産に巻きこまれて、`
              : 'お金が足りず、'}
            あなたの会社は倒産…。
            <br />
            {lost.out
              ? '2回目の倒産で、社長の座を降りました。'
              : `店と線を失い、${formatMan(REVIVE_CASH)}で再出発します。次に倒産すると脱落です。`}
          </p>
        </div>
      )}
      <ul className="flex flex-col gap-1.5">
        {rows.map((a) => {
          const seat = seatIn(players, a.playerId);
          const p = players[seat];
          const net = a.income + a.collected - paidOf(a);
          return (
            <li
              key={a.playerId}
              className="flex items-center gap-2 rounded-xl bg-white px-2 py-1"
            >
              <Face
                seat={seat}
                mood={a.failed || net < 0 ? 'sad' : 'happy'}
                color={p.color}
                className="h-10 w-10"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate" style={{ color: p.color }}>
                  {p.name}
                </span>
                <span className="flex flex-wrap gap-x-3 text-[11px] tabular-nums sm:text-xs">
                  <span className="text-plus">
                    入った {formatMan(a.income + a.collected)}
                  </span>
                  <span className="text-minus">
                    払う {formatMan(paidOf(a))}
                  </span>
                  {a.bridge > 0 && !a.failed && (
                    <span className="text-ink-soft">
                      銀行から{formatMan(a.bridge)}借りた
                    </span>
                  )}
                </span>
              </span>
              <span
                className={`whitespace-nowrap font-display tabular-nums sm:text-xl ${a.failed || net < 0 ? 'text-minus' : 'text-plus'}`}
              >
                {a.failed
                  ? '倒産'
                  : `${net >= 0 ? '＋' : '−'}${formatMan(Math.abs(net))}`}
              </span>
            </li>
          );
        })}
      </ul>
      {self && !self.bankrupt && !lost?.out && <Gift playerId={self.id} />}
      <div className="mt-3 text-center">
        <button
          type="button"
          data-first
          onClick={close}
          className="btn btn-gold min-w-40 text-base"
        >
          次へ ▶
        </button>
      </div>
    </Sheet>
  );
}

/** 自分が脱落したあとの案内。見届けるか、結果まで一気に進めるかを選べる。 */
export function OutPanel({ onSkip }: { onSkip: () => void }) {
  return (
    <Win z={Z.menu} className="w-[230px] animate-slide-up" bodyClass="p-2">
      <p className="mb-1.5 text-center text-sm">勝負を見届けています</p>
      <button
        type="button"
        data-first
        onClick={onSkip}
        className="btn btn-gold w-full"
      >
        結果まで早送り ▶▶
      </button>
    </Win>
  );
}
