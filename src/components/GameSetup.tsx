import { useState } from 'react';
import type { Difficulty, GameConfig } from '@/game/types';
import { PERSONA_NAMES, CPU_STYLE_ORDER } from '@/game/cpuPersona';
import { storage } from '@/lib/persist';

/** 直近のセットアップ設定を次回の既定にするための localStorage キー。 */
const SETUP_KEY = 'fintetsu:last-config';

/** プレイヤー名の最大文字数。 */
const NAME_MAX = 8;

/** ライバル社数の選択肢と、各社の一言説明（登場順のペルソナに対応）。 */
const CPU_COUNT_OPTIONS: Array<{ count: 1 | 2 | 3; label: string }> = [
  { count: 1, label: 'サシ勝負' },
  { count: 2, label: '三つ巴' },
  { count: 3, label: 'フル参戦' },
];

/** 難易度の一言説明。 */
const DIFFICULTY_OPTIONS: Array<{
  value: Difficulty;
  label: string;
  desc: string;
}> = [
  { value: 'easy', label: 'やさしい', desc: 'CPUはゆるめ・借入も控えめ' },
  { value: 'normal', label: 'ふつう', desc: 'CPUは標準的な経営判断' },
  { value: 'hard', label: 'むずかしい', desc: 'CPUは借入・M&Aに積極的' },
];

/** ゲーム期間の一言説明。 */
const MAX_TURN_OPTIONS: Array<{
  value: 20 | 30 | 40;
  label: string;
  desc: string;
}> = [
  { value: 20, label: 'みじかい', desc: '20ターンでサクッと決着' },
  { value: 30, label: 'ふつう', desc: '30ターンでじっくり経営' },
  { value: 40, label: 'じっくり', desc: '40ターンでとことん育てる' },
];

/** 直近のセットアップ設定を localStorage から読み込む（無ければ null）。 */
function loadLastConfig(): Partial<GameConfig> | null {
  return storage.getJSON<Partial<GameConfig>>(SETUP_KEY);
}

/** セットアップ設定を localStorage に保存し、次回の既定にする。 */
function saveLastConfig(config: GameConfig): void {
  storage.setJSON(SETUP_KEY, config);
}

/**
 * ゲームセットアップ画面（実装タスク 1）。
 * TitleOverlay から「新しいゲーム」で遷移し、プレイヤー名・ライバル社数・
 * 難易度・ターン数を選んで「ゲームスタート！」で startGame(config) を呼ぶ。
 * 選んだ設定は localStorage に保存し、次回このパネルを開いたときの既定にする。
 */
export function GameSetup({
  onStart,
  onBack,
}: {
  onStart: (config: Partial<GameConfig>) => void;
  onBack: () => void;
}) {
  const last = loadLastConfig();
  const [name, setName] = useState(last?.playerName ?? 'あなた');
  const [cpuCount, setCpuCount] = useState<1 | 2 | 3>(last?.cpuCount ?? 3);
  const [difficulty, setDifficulty] = useState<Difficulty>(
    last?.difficulty ?? 'normal',
  );
  const [maxTurn, setMaxTurn] = useState<20 | 30 | 40>(last?.maxTurn ?? 30);

  const handleStart = () => {
    const config: GameConfig = {
      playerName: name.trim().slice(0, NAME_MAX) || 'あなた',
      cpuCount,
      difficulty,
      maxTurn,
    };
    saveLastConfig(config);
    onStart(config);
  };

  return (
    <div className="w-[440px] max-w-[92vw] animate-pop-in rounded-pop border-4 border-candy-teal bg-blueberry-700 p-6 shadow-pop-lg">
      <h2 className="mb-4 text-center font-display text-xl text-finance-gold">
        🎮 ゲームセットアップ
      </h2>

      <div className="flex flex-col gap-4">
        {/* プレイヤー名 */}
        <label className="block">
          <div className="mb-1 text-xs text-smoke-gray">社長の名前</div>
          <input
            type="text"
            value={name}
            maxLength={NAME_MAX}
            placeholder="あなた"
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-pop bg-blueberry-600 px-3 py-2 text-sm text-off-white shadow-pop outline-none focus:brightness-110"
          />
        </label>

        {/* ライバル社数 */}
        <div>
          <div className="mb-1.5 text-xs text-smoke-gray">ライバル社数</div>
          <div className="flex gap-2">
            {CPU_COUNT_OPTIONS.map((opt) => (
              <button
                key={opt.count}
                type="button"
                onClick={() => setCpuCount(opt.count)}
                className={
                  cpuCount === opt.count
                    ? 'flex-1 rounded-pop bg-finance-gold px-2 py-2 text-center text-xs font-bold text-midnight-navy shadow-pop'
                    : 'flex-1 rounded-pop bg-blueberry-600 px-2 py-2 text-center text-xs font-bold text-off-white transition hover:brightness-110'
                }
              >
                <div>{opt.count}社</div>
                <div className="text-[10px] font-normal opacity-80">
                  {opt.label}
                </div>
              </button>
            ))}
          </div>
          {/* 登場するライバル社のペルソナ紹介 */}
          <ul className="mt-2 flex flex-col gap-1">
            {CPU_STYLE_ORDER.slice(0, cpuCount).map((style) => (
              <li
                key={style}
                className="flex items-center justify-between rounded-pop bg-blueberry-600/60 px-2.5 py-1 text-[11px] text-smoke-gray"
              >
                <span className="font-bold text-off-white">
                  {PERSONA_NAMES[style]}
                </span>
                <span>{PERSONA_BLURB[style]}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* 難易度 */}
        <div>
          <div className="mb-1.5 text-xs text-smoke-gray">難易度</div>
          <div className="flex gap-2">
            {DIFFICULTY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDifficulty(opt.value)}
                title={opt.desc}
                className={
                  difficulty === opt.value
                    ? 'flex-1 rounded-pop bg-finance-gold px-2 py-2 text-xs font-bold text-midnight-navy shadow-pop'
                    : 'flex-1 rounded-pop bg-blueberry-600 px-2 py-2 text-xs font-bold text-off-white transition hover:brightness-110'
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-smoke-gray">
            {DIFFICULTY_OPTIONS.find((o) => o.value === difficulty)?.desc}
          </p>
        </div>

        {/* ゲーム期間 */}
        <div>
          <div className="mb-1.5 text-xs text-smoke-gray">ゲーム期間</div>
          <div className="flex gap-2">
            {MAX_TURN_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setMaxTurn(opt.value)}
                title={opt.desc}
                className={
                  maxTurn === opt.value
                    ? 'flex-1 rounded-pop bg-finance-gold px-2 py-2 text-xs font-bold text-midnight-navy shadow-pop'
                    : 'flex-1 rounded-pop bg-blueberry-600 px-2 py-2 text-xs font-bold text-off-white transition hover:brightness-110'
                }
              >
                {opt.label} {opt.value}T
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-smoke-gray">
            {MAX_TURN_OPTIONS.find((o) => o.value === maxTurn)?.desc}
          </p>
        </div>
      </div>

      <div className="mt-6 flex gap-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-pop bg-blueberry-600 px-5 py-2.5 text-sm font-bold text-off-white shadow-pop transition hover:brightness-110 active:translate-y-0.5"
        >
          ◀ もどる
        </button>
        <button
          type="button"
          onClick={handleStart}
          className="flex-1 rounded-pop bg-finance-gold px-5 py-2.5 text-sm font-bold text-midnight-navy shadow-pop transition hover:brightness-110 active:translate-y-0.5"
        >
          🎮 ゲームスタート！
        </button>
      </div>
    </div>
  );
}

/** ライバル社ペルソナの一言説明（登場順に対応）。 */
const PERSONA_BLURB: Record<(typeof CPU_STYLE_ORDER)[number], string> = {
  aggressive: '攻撃型・借入も辞さない',
  defensive: '守備型・堅実経営',
  balanced: '中庸・バランス重視',
};
