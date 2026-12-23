import { useState } from 'react';
import { formatMan, useGameStore } from '@/store/gameStore';
import { LOAN_RATE, LOAN_RATE_RISKY } from '@/game/finance';
import { Backdrop, Win, Z } from './Window';

const STEP = 100_000;
const pct = (r: number) => `${Math.round(r * 100)}%`;

/** 銀行：借りる / 返す。 */
export function BankModal({ onClose }: { onClose: () => void }) {
  const me = useGameStore((s) => s.players[s.currentPlayerIndex]);
  const st = useGameStore();
  const { ratio, rating } = st.capital(me.id);
  const payable = st.payableOf(me.id);
  const limit = st.actionAt(me.id).borrowLimit;
  const [mode, setMode] = useState<'borrow' | 'repay'>('borrow');
  const [amount, setAmount] = useState(0);

  const max = mode === 'borrow' ? limit : Math.min(me.debt, me.cash);
  const value = Math.min(amount, max);
  const go = () => {
    if (value <= 0) return;
    if (mode === 'borrow') st.borrow(value);
    else st.repayLoan(value);
    setAmount(0);
  };

  return (
    <Backdrop>
      <Win
        z={Z.panel}
        onCancel={onClose}
        title={<span className="text-lg">🏦 銀行</span>}
        className="max-h-full w-full max-w-[440px] animate-pop-in"
        bodyClass="p-4"
      >
        <dl className="grid grid-cols-2 gap-y-0.5 rounded-xl bg-white p-3 text-sm">
          <dt className="text-ink-soft">持ち金</dt>
          <dd className="text-right tabular-nums">{formatMan(me.cash)}</dd>
          <dt className="text-ink-soft">借入</dt>
          <dd className="text-right tabular-nums">{formatMan(me.debt)}</dd>
          <dt className="text-ink-soft">買掛金</dt>
          <dd className="text-right tabular-nums">{formatMan(payable)}</dd>
          <dt className="text-ink-soft">格付け</dt>
          <dd className="text-right">
            {rating}（自己資本 {Math.round(ratio * 100)}%）
          </dd>
        </dl>
        <div className="my-3 flex gap-2">
          {(['borrow', 'repay'] as const).map((m) => (
            <button
              key={m}
              type="button"
              data-first={m === mode || undefined}
              aria-pressed={m === mode}
              onClick={() => {
                setMode(m);
                setAmount(0);
              }}
              className={`btn flex-1 ${m === mode ? 'btn-on' : ''}`}
            >
              {m === 'borrow' ? '借りる' : '返す'}
            </button>
          ))}
        </div>
        {max <= 0 ? (
          <p className="rounded-xl bg-white p-3 text-center text-sm text-ink-soft">
            {mode === 'borrow'
              ? 'これ以上は借りられません（格付けBBB以上が条件）'
              : me.debt <= 0
                ? '借入はありません'
                : '返すお金がありません'}
          </p>
        ) : (
          <>
            <p className="text-center font-display text-3xl tabular-nums">
              {formatMan(value)}
            </p>
            <input
              type="range"
              aria-label={mode === 'borrow' ? '借りる金額' : '返す金額'}
              min={0}
              max={max}
              step={STEP}
              value={value}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="my-2 w-full accent-frame-dark"
            />
            <div className="flex gap-2">
              {[0.25, 0.5, 1].map((r) => (
                <button
                  key={r}
                  type="button"
                  className="btn flex-1 px-2"
                  onClick={() =>
                    setAmount(
                      r === 1 ? max : Math.floor((max * r) / STEP) * STEP,
                    )
                  }
                >
                  {r === 1 ? '全部' : r === 0.5 ? '半分' : '1/4'}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-gold mt-3 w-full text-base"
              aria-disabled={value <= 0}
              onClick={go}
            >
              {mode === 'borrow' ? 'この額を借りる' : 'この額を返す'}
            </button>
          </>
        )}
        {payable > 0 && (
          <button
            type="button"
            className="btn mt-3 w-full"
            aria-disabled={me.cash <= 0}
            onClick={st.prepayCredits}
          >
            買掛金を先に払う（{formatMan(Math.min(payable, me.cash))}）
          </button>
        )}
        <p className="mt-3 text-xs leading-relaxed text-ink-soft">
          利息は締め日ごとに{pct(LOAN_RATE)}。格付けがBB以下だと
          {pct(LOAN_RATE_RISKY)}になります。
        </p>
      </Win>
    </Backdrop>
  );
}
