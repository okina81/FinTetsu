import { useEffect } from 'react';
import { formatMan, SETTLEMENT_MONTHS, useGameStore } from '@/store/gameStore';
import { useViewStore } from '@/store/viewStore';
import { sendMapCommand } from '@/game/mapControl';
import { NODE_BY_ID, CITY_BY_ID } from '@/game/mapData';
import { BRANCH_SPECS } from '@/game/branchSpec';
import { linesAt, portsOf } from '@/game/domino';
import { CITY_TYPE_INFO } from '@/game/cityType';
import { CITY_TYPE_CSS, CITY_TYPE_LABEL } from '@/game/theme';
import { shopName } from '@/game/shopName';
import { nodeAt } from '@/game3d/coords';
import { stepOrBack } from '@/game/moveInput';
import { nextBeat } from '@/hooks/useCpuController';
import type { LessonStep } from '@/game/lesson';
import { useForecast } from '@/hooks/useForecast';
import { useAdvice } from '@/hooks/useAdvice';
import { useLesson } from '@/hooks/useLesson';
import { useInputLayer, type Button } from '@/input/input';
import { Icon } from './Art';
import { Key } from './Glyphs';
import { Star } from './Guide';
import { Cmd, Win, Z } from './Window';

const DIR: Partial<Record<Button, [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};
/** マップモードで 1 回押したときに動く量（ワールド長）。 */
const PAN = 3;

/** 盤面そのものの操作（どのウィンドウも開いていないとき）。 */
export function BoardInput() {
  useInputLayer(Z.board, {
    press: (b, repeat) => {
      const view = useViewStore.getState();
      const s = useGameStore.getState();
      const me = s.players[s.currentPlayerIndex];
      const auto = view.auto !== 'off' && !!me && !me.isCpu;
      const moving = s.phase === 'move' && me && !me.isCpu && !auto;
      const d = DIR[b];

      if (b === 'map') {
        if (s.config.lesson) return;
        if (view.mode === 'map') sendMapCommand({ type: 'centerPlayer' });
        else view.setMode('map');
        return;
      }
      if (view.mode === 'map') {
        if (d) sendMapCommand({ type: 'pan', dx: d[0] * PAN, dy: d[1] * PAN });
        else if (b === 'a' && !repeat)
          sendMapCommand({ type: 'inspectCenter' });
        else if (b === 'b' && !repeat) {
          if (s.inspectCityId) s.inspectCity(null);
          else sendMapCommand({ type: 'centerPlayer' });
        }
        return;
      }
      if (moving) {
        if (d) {
          const n = NODE_BY_ID[me.position];
          const to = nodeAt(n.col + d[0], n.row + d[1]);
          if (to) stepOrBack(to);
        } else if (b === 'a') {
          // 押しっぱなしで目的地へ走り続ける
          if (repeat) s.setFastForward(true);
          if (s.pendingSteps.length === 0) s.autoStep();
        } else if (b === 'b' && !repeat) s.stepBack();
        return;
      }
      // ライバルの番は、決定ボタンで次へ、押しっぱなしで早送り
      if (b === 'a' && (me?.isCpu || auto)) {
        const out = s.players.some((p) => !p.isCpu && p.bankrupt);
        if (!out && !view.cinema) nextBeat();
        return;
      }
      if (b === 'b' && !repeat) {
        if (s.inspectCityId) s.inspectCity(null);
        else view.setPanel('more');
      }
    },
    release: (b) => {
      if (b === 'a') useGameStore.getState().setFastForward(false);
    },
  });
  return null;
}

/** サイコロ前のコマンド。 */
export function RollMenu() {
  const me = useGameStore((s) => s.players[s.currentPlayerIndex]);
  const cardUsed = useGameStore((s) => s.cardUsed);
  const diceCount = useGameStore((s) => s.diceCount);
  const fixedRoll = useGameStore((s) => s.fixedRoll);
  const { setPanel, setRolling, setAuto } = useViewStore.getState();
  const { card } = useAdvice();
  const lesson = useLesson();
  return (
    <Win
      // おすすめが変わったら、カーソルもそこへ置きなおす
      key={`${!!card}${cardUsed}`}
      z={Z.menu}
      className="w-[210px] animate-slide-up sm:w-[250px]"
      bodyClass="p-1.5"
    >
      {/* れんしゅうでは、いま使うものだけを出す */}
      {(!lesson || lesson === 'roll') && (
        <Cmd
          first={!card}
          icon="dice"
          label="サイコロ"
          note={
            fixedRoll != null
              ? `${fixedRoll}の目`
              : diceCount > 1
                ? `${diceCount}個`
                : undefined
          }
          onSelect={() => setRolling(true)}
        />
      )}
      {(!lesson || lesson === 'card') && (
        <Cmd
          icon="card"
          label="カード"
          note={cardUsed ? '使用ずみ' : `${me.cards.length}枚`}
          off={cardUsed || me.cards.length === 0}
          star={!!card}
          onSelect={() => setPanel('cards')}
        />
      )}
      {!lesson && (
        <Cmd
          icon="train"
          label="おまかせ"
          note={<Key>O</Key>}
          onSelect={() => setAuto('turn')}
        />
      )}
      <Cmd
        icon={lesson ? 'book' : 'gear'}
        label={lesson ? 'やめる' : 'メニュー'}
        onSelect={() => setPanel('more')}
      />
    </Win>
  );
}

/** 移動中の操作（キー操作と同じことをボタンでもできるように）。 */
export function MoveBar() {
  const steps = useGameStore((s) => s.stepsRemaining);
  const busy = useGameStore((s) => s.pendingSteps.length > 0);
  const canBack = useGameStore((s) => s.movePath.length >= 2) && !busy;
  const lesson = useLesson();
  const s = useGameStore.getState;

  // ボタンの押しっぱなしで連続移動。手番が変わったら必ず解除する
  useEffect(() => () => useGameStore.getState().setFastForward(false), []);

  return (
    <div className="pointer-events-auto flex animate-slide-up flex-wrap items-end gap-2 short:max-w-[320px]">
      {/* 残りの歩数は、列車の上の数字で見せる */}
      <span className="sr-only" aria-live="polite">
        あと{steps}マス
      </span>
      <button
        type="button"
        aria-label="目的地へ1マス進む"
        title="目的地へ1マス進む（長押しで走る）"
        className="btn btn-gold !px-3"
        disabled={busy}
        onClick={() => s().autoStep()}
      >
        <span className="font-display text-xl text-minus">▶</span>
        <Icon name="goal" className="-my-1 h-9 w-9" />
        <Key>Enter</Key>
      </button>
      {!lesson && (
        <button
          type="button"
          aria-label="1マスもどる"
          title="1マスもどる"
          className="btn !px-3"
          disabled={!canBack}
          onClick={() => s().stepBack()}
        >
          <span className="text-2xl leading-none">↩</span>
          <Key>Esc</Key>
        </button>
      )}
      {!lesson && (
        <button
          type="button"
          className="btn !px-3 sm:hidden"
          onClick={() => useViewStore.getState().setAuto('turn')}
        >
          おまかせ
        </button>
      )}
    </div>
  );
}

/** マップモードの照準と案内。 */
export function MapGuide() {
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white shadow-[0_0_0_2px_#1f4fb0,inset_0_0_0_2px_#1f4fb0]">
        <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-minus" />
      </div>
    </div>
  );
}

/** 駅の物件一覧（レベル 1〜5 を縦に並べる）。 */
export function PropertyTable({
  cityId,
  onBuy,
  canBuy = false,
  star = false,
}: {
  cityId: string;
  /** 渡すと、次の物件の行がそのまま「買う」ボタンになる。 */
  onBuy?: () => void;
  canBuy?: boolean;
  /** 次に買う行に、おすすめの印を付ける。 */
  star?: boolean;
}) {
  const branch = useGameStore((s) => s.branches[cityId]);
  const dev = useGameStore((s) => s.develop[cityId] ?? 0);
  const owner = useGameStore((s) =>
    s.players.find((p) => p.id === branch?.ownerId),
  );
  const lines = useGameStore((s) => s.lines);
  const city = CITY_BY_ID[cityId];
  if (!city) return null;
  const info = CITY_TYPE_INFO[city.type];
  const cols =
    'grid-cols-[1fr_68px_80px_16px] sm:grid-cols-[1fr_76px_90px_84px]';
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span
          className="rounded px-1.5 py-0.5 text-white"
          style={{ backgroundColor: CITY_TYPE_CSS[city.type] }}
        >
          {CITY_TYPE_LABEL[city.type]}
        </span>
        <span className="text-ink-soft">{info.effect}</span>
        {dev > 0 && (
          <span className="text-good">
            街の育ち{' '}
            {Array.from({ length: Math.min(dev, 5) }, (_, i) => (
              <Icon key={i} name="grow" className="h-4 w-4" />
            ))}
          </span>
        )}
      </div>
      <div
        className={`grid ${cols} gap-x-1 px-3 text-[11px] text-ink-soft sm:gap-x-2`}
      >
        <span className="pl-5">店</span>
        <span className="text-right">値段</span>
        <span className="text-right">1年の売上</span>
        <span />
      </div>
      <div className="flex flex-col gap-1">
        {([1, 2, 3, 4, 5] as const).map((lv) => {
          const spec = BRANCH_SPECS[lv];
          const cost = spec.cost * info.buildMult;
          const before = lv > 1 ? BRANCH_SPECS[(lv - 1) as 1].revenue : 0;
          const gain =
            (spec.revenue - before) * info.revenueMult * SETTLEMENT_MONTHS;
          const have = branch && branch.level >= lv;
          const next = lv === (branch?.level ?? 0) + 1;
          const buy = next && onBuy;
          const cells = (
            <>
              <span className="truncate text-left">
                <Icon
                  name="home"
                  className={`mr-1 inline-block ${['h-4 w-4', 'h-5 w-5', 'h-6 w-6', 'h-7 w-7', 'h-8 w-8'][lv - 1]} -my-1 ${have || next ? '' : 'opacity-40 grayscale'}`}
                />
                {shopName(city.product, lv)}
              </span>
              <span
                className={`whitespace-nowrap text-right tabular-nums ${buy && !canBuy ? 'text-minus' : ''}`}
              >
                {formatMan(cost)}
              </span>
              <span
                className={`whitespace-nowrap text-right tabular-nums ${have ? '' : 'text-plus'}`}
              >
                ＋{formatMan(gain)}
              </span>
              <span className="text-right font-display tabular-nums">
                {buy && star && <Star small />}
              </span>
            </>
          );
          const grid = `grid ${cols} items-center gap-x-1 text-sm sm:gap-x-2`;
          return buy ? (
            <button
              key={lv}
              type="button"
              data-first={canBuy || undefined}
              aria-disabled={!canBuy}
              onClick={() => canBuy && onBuy()}
              className={`cmd !grid bg-white !pr-3 ${grid} ${canBuy ? '' : 'cmd-off'} ${star ? 'cmd-star' : ''}`}
            >
              {cells}
            </button>
          ) : (
            <div
              key={lv}
              style={have ? { backgroundColor: owner?.color } : undefined}
              className={`${grid} min-h-9 rounded-lg pl-6 pr-3 ${have ? 'text-white' : 'bg-white/50 text-ink-soft/70'}`}
            >
              {cells}
            </div>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-ink-soft">
        {owner ? (
          <>
            持ち主：<span style={{ color: owner.color }}>{owner.name}</span>
            。ほかの社長が止まると{formatMan(BRANCH_SPECS[branch.level].fee)}
            くれます。線 {linesAt(lines, cityId).length}/{portsOf(branch.level)}
            本
          </>
        ) : (
          'まだだれの店もありません'
        )}
      </p>
    </div>
  );
}

/** 駅に着いたときの画面：左の物件をそのまま買い、右のコマンドで経営する。 */
export function StationMenu() {
  const me = useGameStore((s) => s.players[s.currentPlayerIndex]);
  const st = useGameStore();
  const { station } = useAdvice();
  const lesson = useLesson();
  /** れんしゅうでは、いま教えている操作だけを出す。 */
  const show = (step: LessonStep) => !lesson || lesson === step;
  const { failed } =
    useForecast().accounts.find((x) => x.playerId === me.id) ?? {};
  const a = st.actionAt(me.id);
  const city = CITY_BY_ID[me.position];
  const branch = st.branches[me.position];
  if (!city) return null;
  const mine = branch?.ownerId === me.id;
  const rival = !!branch && !mine;
  const canBuy = branch ? a.canUpgrade : a.canBuild;
  const buy =
    rival || !show('buy')
      ? undefined
      : branch
        ? branch.level < 5
          ? st.upgradeBranch
          : undefined
        : st.buildBranch;

  return (
    <Win
      key={station}
      z={Z.menu}
      onCancel={show('next') ? st.endTurn : undefined}
      className="max-h-full w-full max-w-[900px] animate-slide-up"
      bodyClass="grid gap-3 p-2.5 sm:grid-cols-[1fr_250px]"
      title={
        <span className="flex items-center justify-between gap-x-3">
          <span className="flex items-center gap-1.5 whitespace-nowrap text-xl sm:text-2xl">
            <Icon name="home" className="-my-1 h-9 w-9" />
            {city.name}駅
          </span>
          <span className="whitespace-nowrap text-sm sm:text-base">
            持ち金{' '}
            <span className="text-xl sm:text-2xl tabular-nums text-gold">
              {formatMan(me.cash)}
            </span>
          </span>
        </span>
      }
    >
      <div className="min-w-0">
        <PropertyTable
          cityId={me.position}
          onBuy={buy}
          canBuy={canBuy}
          star={station === 'buy'}
        />
        {rival && (
          <Cmd
            first={a.canAcquire}
            icon="deal"
            star={station === 'acquire'}
            label="この店を買い取る"
            note={formatMan(a.acquireCost)}
            off={!a.canAcquire}
            onSelect={st.acquireBranch}
          />
        )}
      </div>
      <div className="flex flex-col">
        {mine && show('link') && (
          <Cmd
            icon="link"
            label="線をつなぐ"
            star={station === 'link'}
            note={
              st.linked
                ? 'のばした'
                : linesAt(st.lines, me.position).length >= portsOf(branch.level)
                  ? '満員'
                  : a.canLink
                    ? '無料'
                    : '相手なし'
            }
            off={!a.canLink}
            onSelect={st.openLink}
          />
        )}
        {/* ふだんは会社情報から。集金日に足りないときだけ、逃げ道を見せる */}
        {failed && !lesson && (
          <Cmd
            icon="company"
            label="店を売る"
            note="お金がたりない！"
            onSelect={() => useViewStore.getState().setPanel('company')}
          />
        )}
        {lesson && (
          <Cmd
            icon="book"
            label="チュートリアルをやめる"
            onSelect={() => useViewStore.getState().setPanel('more')}
          />
        )}
        <div className="mt-auto pt-2">
          {show('next') && (
            <Cmd
              star={station === 'end'}
              icon="train"
              label="次へ（番をおわる）"
              onSelect={st.endTurn}
            />
          )}
        </div>
      </div>
    </Win>
  );
}
