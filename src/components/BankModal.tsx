import { useState } from 'react';
import { useGameStore, formatMan } from '@/store/gameStore';

/** プリセットの借入・返済額（円）。 */
const PRESET_AMOUNTS = [1_000_000, 5_000_000];

/** 格付けが BBB 以上かどうか（新規借入の可否表示に使う）。 */
function isInvestmentGrade(rating: string): boolean {
  return (
    rating.startsWith('AAA') ||
    rating.startsWith('AA') ||
    rating.startsWith('A') ||
    rating.startsWith('BBB')
  );
}

/**
 * 銀行借入モーダル（実装タスク 3）。
 * ActionBar の「🏦 銀行」から開き、借入・返済をスライダー／プリセットで行う。
 * 格付けにより金利・借入可否が変わることを明示する。
 */
export function BankModal({ onClose }: { onClose: () => void }) {
  const players = useGameStore((s) => s.players);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const capital = useGameStore((s) => s.capital);
  const debtOf = useGameStore((s) => s.debtOf);
  const payableOf = useGameStore((s) => s.payableOf);
  const actionAt = useGameStore((s) => s.actionAt);
  const borrow = useGameStore((s) => s.borrow);
  const repayLoan = useGameStore((s) => s.repayLoan);

  const me = players[currentPlayerIndex];
  const { ratio, rating } = capital(me.id);
  const debt = debtOf(me.id);
  const payable = payableOf(me.id);
  const a = actionAt(me.id);
  const grade = isInvestmentGrade(rating);
  const loanRate = grade ? 4 : 9;

  const [borrowAmount, setBorrowAmount] = useState(0);
  const [repayAmount, setRepayAmount] = useState(0);

  const borrowMax = a.borrowLimit;
  const repayMax = Math.min(debt, me.cash);

  const doBorrow = (amount: number) => {
    const take = Math.min(amount, borrowMax);
    if (take > 0) borrow(take);
    setBorrowAmount(0);
  };
  const doRepay = (amount: number) => {
    const pay = Math.min(amount, repayMax);
    if (pay > 0) repayLoan(pay);
    setRepayAmount(0);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-midnight-navy/80 backdrop-blur-sm">
      <div className="w-[420px] max-w-[92vw] animate-pop-in rounded-pop border-4 border-telegraph-blue bg-blueberry-700 p-6 shadow-pop-lg">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl text-finance-gold">🏦 銀行</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-blueberry-600 px-2.5 py-1 text-smoke-gray transition hover:text-off-white active:translate-y-0.5"
          >
            ✕
          </button>
        </div>

        {/* 現況サマリー */}
        <div className="grid grid-cols-2 gap-2 rounded-pop bg-blueberry-600 px-3 py-2.5 text-xs">
          <span className="text-smoke-gray">借入残高</span>
          <span className="text-right font-data font-bold text-off-white">
            {formatMan(debt)}
          </span>
          <span className="text-smoke-gray">買掛金</span>
          <span className="text-right font-data font-bold text-off-white">
            {formatMan(payable)}
          </span>
          <span className="text-smoke-gray">格付け</span>
          <span className="text-right font-data font-bold text-finance-gold">
            {rating}（自己資本 {Math.round(ratio * 100)}%）
          </span>
          <span className="text-smoke-gray">追加借入可能額</span>
          <span className="text-right font-data font-bold text-off-white">
            {formatMan(borrowMax)}
          </span>
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-smoke-gray">
          金利は格付け BBB 以上で毎ターン 4%、BB 以下は 9%。 新規借入は格付け
          BBB 以上の会社のみ利用できます。
          {!grade && (
            <span className="text-market-red">
              現在の格付け（{rating}）では新規借入はできません。
            </span>
          )}
        </p>
        <p className="mt-1 text-[11px] text-smoke-gray">
          今の金利適用：
          <span className="font-data text-off-white">{loanRate}%/ターン</span>
        </p>

        {/* 借入 */}
        <div className="mt-4 rounded-pop bg-blueberry-600/60 p-3">
          <h3 className="mb-2 text-sm font-bold text-candy-teal">借入する</h3>
          {borrowMax <= 0 ? (
            <p className="text-xs text-smoke-gray">
              追加で借りられる余力がありません。
            </p>
          ) : (
            <>
              <input
                type="range"
                min={0}
                max={borrowMax}
                step={100_000}
                value={borrowAmount}
                onChange={(e) => setBorrowAmount(Number(e.target.value))}
                className="w-full accent-telegraph-blue"
              />
              <div className="mt-1 flex items-center justify-between text-xs text-smoke-gray">
                <span>{formatMan(borrowAmount)}</span>
                <span>上限 {formatMan(borrowMax)}</span>
              </div>
              <div className="mt-2 flex gap-2">
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={borrowMax <= 0}
                    onClick={() => doBorrow(amt)}
                    className="flex-1 rounded-pop bg-blueberry-600 px-2 py-1.5 text-xs font-bold text-off-white shadow-pop transition hover:brightness-110 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {formatMan(amt)}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={borrowMax <= 0}
                  onClick={() => doBorrow(borrowMax)}
                  className="flex-1 rounded-pop bg-blueberry-600 px-2 py-1.5 text-xs font-bold text-off-white shadow-pop transition hover:brightness-110 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  限度いっぱい
                </button>
              </div>
              <button
                type="button"
                disabled={borrowAmount <= 0}
                onClick={() => doBorrow(borrowAmount)}
                className="mt-2 w-full rounded-pop bg-telegraph-blue px-3 py-2 text-sm font-bold text-midnight-navy shadow-pop transition hover:brightness-110 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
              >
                この額を借りる
              </button>
            </>
          )}
        </div>

        {/* 返済 */}
        <div className="mt-3 rounded-pop bg-blueberry-600/60 p-3">
          <h3 className="mb-2 text-sm font-bold text-candy-teal">返済する</h3>
          {repayMax <= 0 ? (
            <p className="text-xs text-smoke-gray">
              {debt <= 0 ? '借入はありません。' : '現金が不足しています。'}
            </p>
          ) : (
            <>
              <input
                type="range"
                min={0}
                max={repayMax}
                step={100_000}
                value={repayAmount}
                onChange={(e) => setRepayAmount(Number(e.target.value))}
                className="w-full accent-finance-gold"
              />
              <div className="mt-1 flex items-center justify-between text-xs text-smoke-gray">
                <span>{formatMan(repayAmount)}</span>
                <span>返済可能 {formatMan(repayMax)}</span>
              </div>
              <div className="mt-2 flex gap-2">
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => doRepay(amt)}
                    className="flex-1 rounded-pop bg-blueberry-600 px-2 py-1.5 text-xs font-bold text-off-white shadow-pop transition hover:brightness-110 active:translate-y-0.5"
                  >
                    {formatMan(amt)}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => doRepay(repayMax)}
                  className="flex-1 rounded-pop bg-blueberry-600 px-2 py-1.5 text-xs font-bold text-off-white shadow-pop transition hover:brightness-110 active:translate-y-0.5"
                >
                  全額返済
                </button>
              </div>
              <button
                type="button"
                disabled={repayAmount <= 0}
                onClick={() => doRepay(repayAmount)}
                className="mt-2 w-full rounded-pop bg-finance-gold px-3 py-2 text-sm font-bold text-midnight-navy shadow-pop transition hover:brightness-110 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
              >
                この額を返済する
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
