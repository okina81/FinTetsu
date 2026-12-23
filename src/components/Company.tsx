import { useState } from 'react';
import { formatMan, useGameStore } from '@/store/gameStore';
import { useForecast } from '@/hooks/useForecast';
import { CAPITAL_FLOOR } from '@/game/finance';
import { ownersOf } from '@/game/domino';
import { CITY_BY_ID, NODE_BY_ID } from '@/game/mapData';
import { BRANCH_SPECS } from '@/game/branchSpec';
import { HAND_CARDS } from '@/game/handCards';
import { shopName } from '@/game/shopName';
import { monthOf, nextClosing, yearOf } from '@/game/calendar';
import type { LogEntry, Player } from '@/game/types';
import { Backdrop, Win, Z } from './Window';

const LOG_ICON: Record<LogEntry['category'], string> = {
  trade: '💸',
  build: '🏗️',
  event: '🎫',
  bankrupt: '💥',
  loan: '🏦',
  economy: '📈',
  move: '🚃',
  system: '📣',
};

const SQUARE_NAME = {
  plus: 'プラスマス',
  minus: 'マイナスマス',
  card: 'カードマス',
  airport: '空港',
  spa: '温泉',
  shop: 'カード売り場',
  lottery: '福引',
  station: '',
} as const;

/** 会社情報：社長ごとの財務・拠点と、これまでの出来事。 */
export function CompanyPanel({ onClose }: { onClose: () => void }) {
  const players = useGameStore((s) => s.players);
  const cur = useGameStore((s) => s.currentPlayerIndex);
  const human = players.find((p) => !p.isCpu);
  const [tab, setTab] = useState<string>(
    (players[cur]?.isCpu ? human?.id : players[cur]?.id) ?? 'p1',
  );
  const p = players.find((x) => x.id === tab);
  return (
    <Backdrop>
      <Win
        z={Z.panel}
        title={<span className="text-lg">会社情報</span>}
        onCancel={onClose}
        className="h-[min(620px,100%)] w-full max-w-[660px] animate-pop-in"
        bodyClass="p-3 flex flex-col"
      >
        <div className="mb-2 flex flex-wrap gap-1.5">
          {players.map((x) => (
            <button
              key={x.id}
              type="button"
              data-first={x.id === tab || undefined}
              aria-pressed={x.id === tab}
              onClick={() => setTab(x.id)}
              className={`btn px-3 text-white ${x.id === tab ? '' : 'opacity-60'}`}
              style={{ background: x.color }}
            >
              {x.name}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={tab === 'log'}
            onClick={() => setTab('log')}
            className={`btn px-3 ${tab === 'log' ? 'btn-on' : ''}`}
          >
            できごと
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === 'log' ? <LogList /> : p && <Finance p={p} />}
        </div>
      </Win>
    </Backdrop>
  );
}

function Finance({ p }: { p: Player }) {
  const st = useGameStore();
  const { ratio, rating } = st.capital(p.id);
  const receivable = st.credits.reduce(
    (s, c) => (c.supplierId === p.id ? s + c.amount : s),
    0,
  );
  const owned = Object.entries(st.branches)
    .filter(([, b]) => b.ownerId === p.id)
    .sort((a, b) => b[1].level - a[1].level);
  const property = owned.reduce((s, [c]) => s + st.branchMarketValue(c), 0);
  const me = st.players[st.currentPlayerIndex];
  const canSell = st.phase === 'action' && !me.isCpu && me.id === p.id;
  const node = NODE_BY_ID[p.position];
  const danger = !p.bankrupt && ratio < CAPITAL_FLOOR;
  const forecast = useForecast();
  const a = forecast.accounts.find((x) => x.playerId === p.id);
  const lines = st.lines.filter((l) => ownersOf(l, st.branches).includes(p.id));
  const canCut =
    (st.phase === 'action' || st.phase === 'roll') &&
    !me.isCpu &&
    me.id === p.id;

  const Row = ({ k, v, bad }: { k: string; v: number; bad?: boolean }) => (
    <div className="flex justify-between border-b border-dashed border-paper-2 py-0.5">
      <span className="text-ink-soft">{k}</span>
      <span className={`tabular-nums ${bad && v > 0 ? 'text-minus' : ''}`}>
        {bad && v > 0 ? '−' : ''}
        {formatMan(v)}
      </span>
    </div>
  );

  return (
    <div className="grid gap-3 text-sm sm:grid-cols-2">
      {a && (
        <section
          className={`rounded-xl p-3 sm:col-span-2 ${a.failed ? 'bg-[#ffe3e0]' : 'bg-white'}`}
        >
          <h3 className="mb-1 flex flex-wrap items-baseline justify-between">
            <span>{monthOf(nextClosing(st.turn))}月の締め日の見通し</span>
            <span className={a.failed ? 'text-minus' : 'text-good'}>
              {a.failed ? `⚠ ${formatMan(a.short)}足りない` : '払える'}
            </span>
          </h3>
          <div className="grid gap-x-5 sm:grid-cols-2">
            <Row k="買掛金の支払い" v={a.due} bad />
            <Row k="掛けの線の先払い" v={a.prepay} bad />
            <Row k="利息・会費" v={a.fixed} bad />
            <Row k="取引先の倒産による損" v={a.loss} bad />
            <Row k="売掛金の受け取り" v={a.collected} />
            <Row k="線からの入金（支払いのあと）" v={a.income} />
          </div>
          {a.failed && !p.isCpu && (
            <p className="mt-1 text-xs text-minus">
              立て直すには：自分の番に、店を売る・危ない線を切る・現金をかせぐ
            </p>
          )}
        </section>
      )}
      <section className="rounded-xl bg-white p-3">
        <Row k="持ち金" v={p.cash} />
        <Row k="拠点の時価" v={property} />
        <Row k="売掛金（もらう約束）" v={receivable} />
        <Row k="買掛金（払う約束）" v={st.payableOf(p.id)} bad />
        <Row k="銀行の借入" v={p.debt} bad />
        <div className="mt-1.5 flex items-baseline justify-between">
          <span>総資産</span>
          <span className="font-display text-xl tabular-nums">
            {formatMan(st.totalAssets(p.id))}
          </span>
        </div>
        <p
          className={`mt-1 text-xs ${danger ? 'text-minus' : 'text-ink-soft'}`}
        >
          {p.revived && !p.bankrupt && '再建中（次に倒産すると脱落）　'}
          格付け {rating}（自己資本 {Math.round(ratio * 100)}%）
          {danger && '：倒産の危険！'}
        </p>
        <p className="mt-1 text-xs text-ink-soft">
          いまの場所：
          {CITY_BY_ID[p.position]?.name ??
            node?.name ??
            SQUARE_NAME[node?.kind ?? 'station']}
          {p.dx > 0 && ` ／ DX Lv${p.dx}`}
          {p.saas && ' ／ SaaS加入中'}
        </p>
        <p className="mt-2 text-xs text-ink-soft">
          カード {p.cards.length}枚
          <span className="ml-1 text-lg">
            {!p.isCpu &&
              p.cards.map((c, i) => (
                <span key={i} title={HAND_CARDS[c].name}>
                  {HAND_CARDS[c].icon}
                </span>
              ))}
            {p.isCpu && p.cards.length > 0 && (
              <span className="text-xs">（中身はひみつ）</span>
            )}
          </span>
        </p>
      </section>
      <section>
        <h3 className="mb-1">拠点 {owned.length}か所</h3>
        {owned.length === 0 && (
          <p className="rounded-xl bg-white p-3 text-ink-soft">
            まだ店がありません
          </p>
        )}
        <ul className="flex flex-col gap-1">
          {owned.map(([cid, b]) => (
            <li
              key={cid}
              className="flex items-center gap-2 rounded-lg bg-white px-2 py-1"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  {CITY_BY_ID[cid]?.name}
                  <span className="ml-1 text-xs text-ink-soft">
                    {shopName(CITY_BY_ID[cid]?.product ?? '', b.level)}
                  </span>
                </span>
                <span className="block text-xs text-ink-soft tabular-nums">
                  時価 {formatMan(st.branchMarketValue(cid))} ／ 取引額{' '}
                  {formatMan(BRANCH_SPECS[b.level].fee)}
                </span>
              </span>
              {canSell && (
                <button
                  type="button"
                  className="btn btn-red min-h-8 px-3 text-xs"
                  onClick={() => st.sellBranch(cid)}
                >
                  売る
                </button>
              )}
            </li>
          ))}
        </ul>
        {lines.length > 0 && (
          <>
            <h3 className="mb-1 mt-3">取引線 {lines.length}本</h3>
            <ul className="flex flex-col gap-1">
              {lines.map((l) => {
                const other = ownersOf(l, st.branches).find((o) => o !== p.id);
                const q = st.players.find((x) => x.id === other);
                return (
                  <li
                    key={l.id}
                    className="flex items-center gap-2 rounded-lg bg-white px-2 py-1"
                  >
                    <span
                      className={`rounded px-1.5 text-xs ${l.credit ? 'bg-gold' : 'border border-dashed border-ink-soft'}`}
                    >
                      {l.credit ? '掛け' : '現金'}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {CITY_BY_ID[l.a]?.name} ⇄ {CITY_BY_ID[l.b]?.name}
                      {q && (
                        <span
                          className="ml-1 text-xs"
                          style={{ color: q.color }}
                        >
                          {q.name}
                        </span>
                      )}
                    </span>
                    {canCut && (
                      <button
                        type="button"
                        className="btn min-h-8 px-3 text-xs"
                        onClick={() => st.cutLine(l.id)}
                      >
                        切る
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {!canSell && !p.isCpu && owned.length > 0 && (
          <p className="mt-1 text-xs text-ink-soft">
            拠点は、駅に止まった番に売れます
          </p>
        )}
      </section>
    </div>
  );
}

function LogList() {
  const log = useGameStore((s) => s.log);
  const players = useGameStore((s) => s.players);
  return (
    <ol className="flex flex-col gap-1 text-[13px]">
      {[...log].reverse().map((e) => (
        <li key={e.id} className="flex gap-2 rounded-lg bg-white px-2 py-1">
          <span>{LOG_ICON[e.category]}</span>
          <span className="shrink-0 text-ink-soft tabular-nums">
            {yearOf(e.turn)}年目{monthOf(e.turn)}月
          </span>
          <span
            className="min-w-0"
            style={{ color: players.find((p) => p.id === e.playerId)?.color }}
          >
            {e.text}
          </span>
        </li>
      ))}
    </ol>
  );
}
