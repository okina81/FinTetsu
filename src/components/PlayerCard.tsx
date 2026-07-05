import { useGameStore, formatMan } from '@/store/gameStore';
import { CITY_BY_ID } from '@/game/mapData';
import { useCountUp } from '@/hooks/useCountUp';
import type { Player } from '@/game/types';

/** 信用格付けの表示色（健全＝緑〜危険＝赤）。 */
function ratingColor(rating: string): string {
  if (rating.startsWith('AAA') || rating.startsWith('AA')) return '#5fd97a';
  if (rating.startsWith('A') || rating.startsWith('BBB')) return '#3dc6ff';
  if (rating.startsWith('BB') || rating === 'B') return '#ffd44d';
  return '#ff5d7a'; // CCC / D
}

/** プレイヤー資産カード。現在手番は枠を光らせ、自己資本比率・格付・借入を示す。 */
export function PlayerCard({
  player,
  assets,
  active,
}: {
  player: Player;
  assets: number;
  active: boolean;
}) {
  const capital = useGameStore((s) => s.capital);
  const payableOf = useGameStore((s) => s.payableOf);
  const debtOf = useGameStore((s) => s.debtOf);
  const city = CITY_BY_ID[player.position];
  const assetsAnim = useCountUp(assets);
  const cashAnim = useCountUp(player.cash);

  const { ratio, rating } = capital(player.id);
  const payable = payableOf(player.id);
  const debt = debtOf(player.id);
  const rColor = ratingColor(rating);
  const danger = !player.bankrupt && ratio < 0.08; // 危険ライン割れ

  return (
    <div
      className="rounded-pop border-2 bg-blueberry-600 p-2.5 transition"
      style={{
        borderColor: player.bankrupt
          ? 'rgba(255,93,122,0.5)'
          : active
            ? player.color
            : 'rgba(255,255,255,0.08)',
        boxShadow: active
          ? `0 4px 0 rgba(0,0,0,0.25), 0 0 16px ${player.color}88`
          : '0 4px 0 rgba(0,0,0,0.25)',
        transform: active ? 'translateY(-1px)' : 'none',
        opacity: player.bankrupt ? 0.5 : 1,
      }}
    >
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-1.5 font-bold">
          <span
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px]"
            style={{ backgroundColor: player.color, color: '#1b1d3a' }}
          >
            {player.isCpu ? '🤖' : '🏦'}
          </span>
          {player.name}
        </span>
        {player.bankrupt ? (
          <span className="rounded-full bg-market-red/80 px-2 py-0.5 font-data text-[10px] font-bold text-white">
            💥 倒産
          </span>
        ) : (
          <span
            className="rounded-full px-2 py-0.5 font-data text-[10px] font-bold"
            style={{ backgroundColor: `${rColor}22`, color: rColor }}
            title={`自己資本比率 ${Math.round(ratio * 100)}%`}
          >
            {rating}
          </span>
        )}
      </div>
      <div className="font-data text-lg font-bold text-finance-gold">
        {formatMan(assetsAnim)}
      </div>
      <div className="flex items-center justify-between font-data text-[11px] text-smoke-gray">
        <span>現金 {formatMan(cashAnim)}</span>
        <span>{city?.name ?? '—'}</span>
      </div>
      {(payable > 0 || debt > 0) && (
        <div
          className="mt-1 flex items-center justify-between font-data text-[11px]"
          style={{ color: danger ? '#ff5d7a' : '#9aa0c8' }}
        >
          <span className="flex items-center gap-2">
            {payable > 0 && <span>買掛金 {formatMan(payable)}</span>}
            {debt > 0 && <span>🏦 借入 {formatMan(debt)}</span>}
          </span>
          <span>自己資本 {Math.round(ratio * 100)}%</span>
        </div>
      )}
      {(player.dx > 0 || player.saas) && (
        <div className="mt-1 flex items-center gap-1.5 text-[10px]">
          {player.dx > 0 && (
            <span className="rounded-full bg-telegraph-blue/20 px-1.5 py-0.5 font-data text-telegraph-blue">
              💻 DX{player.dx}
            </span>
          )}
          {player.saas && (
            <span className="rounded-full bg-leaf-green/20 px-1.5 py-0.5 font-data text-player-3">
              🔗 SaaS
            </span>
          )}
        </div>
      )}
    </div>
  );
}
