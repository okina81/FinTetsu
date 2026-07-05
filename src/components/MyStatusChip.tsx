import { useGameStore, formatMan } from '@/store/gameStore';

/**
 * lg 未満で常時表示する、自分（人間プレイヤー）の現金・総資産・格付けの
 * 小さなステータスチップ（実装タスク 1）。ドロワーを開かなくても、
 * 自分の手番で重要な情報が見えるようにマップ上部に重ねて表示する。
 */
export function MyStatusChip() {
  const players = useGameStore((s) => s.players);
  const totalAssets = useGameStore((s) => s.totalAssets);
  const capital = useGameStore((s) => s.capital);
  const inspectCityId = useGameStore((s) => s.inspectCityId);

  const me = players.find((p) => !p.isCpu);
  if (!me) return null;
  // 都市情報ポップアップ（画面上部中央）と重なるため、開いている間は隠す
  if (inspectCityId) return null;

  const { rating } = capital(me.id);

  return (
    <div className="pointer-events-none absolute left-3 top-24 z-10 flex items-center gap-2 rounded-pop bg-blueberry-700/90 px-3 py-1.5 text-[11px] shadow-pop lg:hidden">
      <span className="font-bold text-off-white">💰 {formatMan(me.cash)}</span>
      <span className="text-smoke-gray">|</span>
      <span className="font-bold text-finance-gold">
        📊 {formatMan(totalAssets(me.id))}
      </span>
      <span className="text-smoke-gray">|</span>
      <span className="font-data font-bold text-candy-teal">{rating}</span>
    </div>
  );
}
