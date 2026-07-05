import { useGameStore } from '@/store/gameStore';
import { LogPanel } from '@/components/LogPanel';
import { PlayerCard } from '@/components/PlayerCard';
import { BranchList } from '@/components/BranchList';
import { Legend } from '@/components/Legend';

/**
 * サイドパネルの中身（プレイヤー・ログ・拠点一覧・凡例）。
 * lg 以上では App.tsx の常設 aside に、lg 未満では SidePanelDrawer に
 * 同じ中身をそのまま差し込むための共通コンポーネント（実装タスク 1）。
 */
export function SidePanelContent() {
  const players = useGameStore((s) => s.players);
  const branches = useGameStore((s) => s.branches);
  const develop = useGameStore((s) => s.develop);
  const currentPlayerIndex = useGameStore((s) => s.currentPlayerIndex);
  const totalAssets = useGameStore((s) => s.totalAssets);

  return (
    <>
      <section>
        <h2 className="mb-2 font-display text-sm text-candy-teal">
          👥 プレイヤー
        </h2>
        <div className="flex flex-col gap-2">
          {players.map((p, i) => (
            <PlayerCard
              key={p.id}
              player={p}
              assets={totalAssets(p.id)}
              active={i === currentPlayerIndex}
            />
          ))}
        </div>
      </section>

      <LogPanel />

      <BranchList ownerId="p1" branches={branches} develop={develop} />

      <Legend />
    </>
  );
}
