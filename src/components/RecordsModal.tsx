import { useRecordsStore } from '@/store/recordsStore';
import { ACHIEVEMENTS } from '@/game/achievements';
import { formatMan } from '@/store/gameStore';
import { Backdrop, Win, Z } from './Window';

/** 累計の戦績と実績一覧。 */
export function RecordsModal({ onClose }: { onClose: () => void }) {
  const r = useRecordsStore((s) => s.records);
  const unlocked = new Set(r.unlockedAchievements);
  const w = r.winsByDifficulty;
  const stats: [string, string][] = [
    ['遊んだ回数', `${r.playCount}回`],
    ['勝った回数', `${r.winCount}回`],
    [
      '強さ別の勝ち',
      `やさしい${w.easy} / ふつう${w.normal} / むずかしい${w.hard}`,
    ],
    ['最高の総資産', formatMan(r.maxAssets)],
    ['最多の拠点数', `${r.maxBranches}か所`],
    ['倒産した回数', `${r.bankruptCount}回`],
    ['1億円以上で勝利', `${r.richWinCount}回`],
    ['きょうの決戦', `${Object.keys(r.daily).length}日 挑戦`],
    ['ライバル全倒産で勝利', `${r.lastStandingWinCount}回`],
  ];
  return (
    <Backdrop>
      <Win
        z={Z.modal}
        onCancel={onClose}
        title={<span className="text-lg">戦績</span>}
        className="max-h-full w-full max-w-[540px] animate-pop-in"
        bodyClass="p-4"
      >
        <dl className="grid grid-cols-2 gap-2 text-sm">
          {stats.map(([k, v]) => (
            <div key={k} className="rounded-lg bg-white px-3 py-1.5">
              <dt className="text-xs text-ink-soft">{k}</dt>
              <dd className="tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <h3 className="mb-1.5 mt-4">
          実績 {unlocked.size}/{ACHIEVEMENTS.length}
        </h3>
        <ul className="flex flex-col gap-1.5">
          {ACHIEVEMENTS.map((a) => {
            const ok = unlocked.has(a.id);
            return (
              <li
                key={a.id}
                className={`flex items-center gap-3 rounded-lg px-3 py-1.5 ${ok ? 'bg-[#fff0b8]' : 'bg-white/60 text-ink-soft'}`}
              >
                <span
                  className={`text-2xl ${ok ? '' : 'opacity-40 grayscale'}`}
                >
                  {a.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{a.title}</span>
                  <span className="block text-xs text-ink-soft">
                    {a.description}
                  </span>
                </span>
                {ok && <span className="text-xs text-good">達成</span>}
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={onClose} className="btn mt-3 w-full">
          とじる
        </button>
      </Win>
    </Backdrop>
  );
}
