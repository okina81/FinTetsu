import { useGameStore, formatMan } from '@/store/gameStore';
import { CITY_BY_ID } from '@/game/mapData';
import { BRANCH_SPECS } from '@/game/branchSpec';

/** 指定プレイヤーの拠点一覧。自分の行動フェーズ中は時価で売却できる。 */
export function BranchList({
  ownerId,
  branches,
  develop,
}: {
  ownerId: string;
  branches: Record<string, { ownerId: string; level: 1 | 2 | 3 | 4 | 5 }>;
  develop: Record<string, number>;
}) {
  const phase = useGameStore((s) => s.phase);
  const players = useGameStore((s) => s.players);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const sellBranch = useGameStore((s) => s.sellBranch);
  const branchMarketValue = useGameStore((s) => s.branchMarketValue);

  const me = players[currentPlayerIndex];
  const canSell = phase === 'action' && !me?.isCpu && me?.id === ownerId;
  const owned = Object.entries(branches).filter(
    ([, b]) => b.ownerId === ownerId,
  );
  return (
    <section>
      <h2 className="mb-2 font-display text-sm text-candy-teal">🏪 拠点一覧</h2>
      {owned.length === 0 ? (
        <p className="rounded-pop bg-blueberry-600/60 px-3 py-2 text-xs text-smoke-gray">
          まだ拠点がありません
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {owned.map(([cid, b]) => {
            const spec = BRANCH_SPECS[b.level];
            return (
              <li
                key={cid}
                className="flex items-center justify-between gap-1.5 rounded-pop bg-blueberry-600 px-3 py-1.5 text-xs shadow-pop"
              >
                <span className="min-w-0">
                  {CITY_BY_ID[cid]?.name}{' '}
                  <span className="text-smoke-gray">
                    Lv{b.level} {spec.name}
                  </span>
                  {develop[cid] > 0 && (
                    <span className="ml-1 text-player-3">
                      {'🌱'.repeat(Math.min(develop[cid], 3))}
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="font-data text-finance-gold">
                    {formatMan(spec.revenue)}/T
                  </span>
                  {canSell && (
                    <button
                      type="button"
                      onClick={() => sellBranch(cid)}
                      title={`時価 ${formatMan(branchMarketValue(cid))} で売却（景気で変動）`}
                      className="rounded-pop bg-market-red/80 px-1.5 py-0.5 text-[10px] font-bold text-white transition hover:brightness-110 active:translate-y-0.5"
                    >
                      売却
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
