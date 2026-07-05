import { useRecordsStore } from '@/store/recordsStore';
import { ACHIEVEMENTS } from '@/game/achievements';
import { formatMan } from '@/store/gameStore';

/** 難易度ラベル（RecordsModal 表示用）。 */
const DIFFICULTY_LABEL: Record<'easy' | 'normal' | 'hard', string> = {
  easy: 'やさしい',
  normal: 'ふつう',
  hard: 'むずかしい',
};

/**
 * 戦績・実績モーダル（タイトル画面「📊 戦績」から開く）。
 * 累計戦績のサマリーと、実績一覧（解除済みはカラー・未解除はグレー表示）を出す。
 */
export function RecordsModal({ onClose }: { onClose: () => void }) {
  const records = useRecordsStore((s) => s.records);
  const unlocked = new Set(records.unlockedAchievements);

  const stats: Array<{ label: string; value: string }> = [
    { label: 'プレイ回数', value: `${records.playCount}回` },
    { label: '勝利数', value: `${records.winCount}勝` },
    {
      label: '難易度別勝利',
      value: (['easy', 'normal', 'hard'] as const)
        .map((d) => `${DIFFICULTY_LABEL[d]}${records.winsByDifficulty[d]}`)
        .join(' / '),
    },
    { label: '最高総資産', value: formatMan(records.maxAssets) },
    { label: '最多拠点数', value: `${records.maxBranches}拠点` },
    { label: '自社倒産回数', value: `${records.bankruptCount}回` },
    { label: '1億円勝利', value: `${records.richWinCount}回` },
    { label: '全社倒産勝利', value: `${records.lastStandingWinCount}回` },
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-midnight-navy/80 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-[520px] max-w-[92vw] animate-pop-in flex-col rounded-pop border-4 border-finance-gold bg-blueberry-700 p-6 shadow-pop-lg">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl text-finance-gold">📊 戦績</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-blueberry-600 px-2.5 py-1 text-smoke-gray transition hover:text-off-white active:translate-y-0.5"
          >
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {/* 累計戦績 */}
          <section>
            <h3 className="mb-2 font-display text-sm text-candy-teal">
              📈 累計戦績
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {stats.map((st) => (
                <div
                  key={st.label}
                  className="rounded-pop bg-blueberry-600 px-3 py-2 text-xs shadow-pop"
                >
                  <div className="text-smoke-gray">{st.label}</div>
                  <div className="mt-0.5 font-data font-bold text-off-white">
                    {st.value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 実績一覧 */}
          <section className="mt-5">
            <h3 className="mb-2 font-display text-sm text-candy-teal">
              🏆 実績（{unlocked.size}/{ACHIEVEMENTS.length}）
            </h3>
            <ul className="flex flex-col gap-1.5">
              {ACHIEVEMENTS.map((ach) => {
                const isUnlocked = unlocked.has(ach.id);
                return (
                  <li
                    key={ach.id}
                    className="flex items-center gap-3 rounded-pop px-3 py-2 shadow-pop"
                    style={{
                      backgroundColor: isUnlocked
                        ? 'rgba(255,212,77,0.12)'
                        : 'rgba(255,255,255,0.04)',
                      border: `2px solid ${isUnlocked ? 'rgba(255,212,77,0.5)' : 'rgba(255,255,255,0.06)'}`,
                    }}
                  >
                    <span
                      className="text-2xl"
                      style={{
                        filter: isUnlocked
                          ? 'none'
                          : 'grayscale(1) brightness(0.5)',
                        opacity: isUnlocked ? 1 : 0.5,
                      }}
                    >
                      {ach.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div
                        className="text-sm font-bold"
                        style={{
                          color: isUnlocked ? '#ffd44d' : '#9aa0c8',
                        }}
                      >
                        {ach.title}
                      </div>
                      <div className="text-[11px] text-smoke-gray">
                        {ach.description}
                      </div>
                    </div>
                    {isUnlocked && (
                      <span className="shrink-0 rounded-full bg-finance-gold/20 px-2 py-0.5 text-[10px] font-bold text-finance-gold">
                        達成
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
