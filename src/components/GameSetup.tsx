import { useState } from 'react';
import type { Difficulty, GameConfig } from '@/game/types';
import { PERSONA_NAMES, CPU_STYLE_ORDER } from '@/game/cpuPersona';
import { PLAYER_COLORS } from '@/game/theme';
import { storage } from '@/lib/persist';
import { formatMan } from '@/game/format';
import { useGameStore, victoryAssetsOf } from '@/store/gameStore';
import { Face, Icon } from './Art';
import { Win, Z } from './Window';

/** 直近のセットアップ設定を次回の既定にするための localStorage キー。 */
export const SETUP_KEY = 'fintetsu:last-config';
const NAME_MAX = 8;

const YEARS: { value: GameConfig['maxTurn']; label: string; desc: string }[] = [
  {
    value: 12,
    label: '1年決戦',
    desc: 'すぐ終わる。店を持った状態から始まる',
  },
  {
    value: 36,
    label: '3年',
    desc: `小さな店2つから育てる。途中でも総資産${formatMan(victoryAssetsOf(36))}に届けば勝ち`,
  },
  {
    value: 60,
    label: '5年',
    desc: `じっくり遊ぶ。途中でも総資産${formatMan(victoryAssetsOf(60))}に届けば勝ち`,
  },
];
const LEVELS: { value: Difficulty; label: string; desc: string }[] = [
  {
    value: 'easy',
    label: 'やさしい',
    desc: 'ライバルはのんびり。はじめての人に',
  },
  { value: 'normal', label: 'ふつう', desc: 'ちょうどいい手ごたえ' },
  {
    value: 'hard',
    label: 'むずかしい',
    desc: 'ライバルがしっかり考えて攻めてくる',
  },
];

const PERSONA_BLURB: Record<(typeof CPU_STYLE_ORDER)[number], string> = {
  aggressive: 'どんどん攻める',
  defensive: 'こつこつ守る',
  balanced: 'ほどよくバランス',
};

/** 選択肢から 1 つ選ぶ行。 */
function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; desc?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const desc = options.find((o) => o.value === value)?.desc;
  return (
    <fieldset>
      <legend className="mb-1 text-sm">{label}</legend>
      <div className="flex gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={`btn flex-1 px-1 ${o.value === value ? 'btn-on' : ''}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {desc && <p className="mt-1 text-xs text-ink-soft">{desc}</p>}
    </fieldset>
  );
}

/** 保存値が今の選択肢にあればそれを、なければ既定値を使う（旧版の設定対策）。 */
function known<T>(v: T | undefined, options: { value: T }[], fallback: T): T {
  return v !== undefined && options.some((o) => o.value === v) ? v : fallback;
}

/** ゲーム開始前の設定。選んだ内容は次回の既定になる。 */
export function GameSetup({
  onStart,
  onBack,
}: {
  onStart: (config: Partial<GameConfig>) => void;
  onBack: () => void;
}) {
  const last = storage.getJSON<Partial<GameConfig>>(SETUP_KEY);
  const [name, setName] = useState(last?.playerName ?? 'あなた');
  const [cpuCount, setCpuCount] = useState<1 | 2 | 3>(last?.cpuCount ?? 3);
  const [difficulty, setDifficulty] = useState(
    known(last?.difficulty, LEVELS, 'easy'),
  );
  const [maxTurn, setMaxTurn] = useState(known(last?.maxTurn, YEARS, 12));

  /** ライバルの数と名前は、変えたい人だけが開く。 */
  const [more, setMore] = useState(false);
  const saved = useGameStore((s) => s.hasSavedGame)();

  const start = () => {
    const config: GameConfig = {
      playerName: name.trim().slice(0, NAME_MAX) || 'あなた',
      cpuCount,
      difficulty,
      maxTurn,
    };
    storage.setJSON(SETUP_KEY, config);
    onStart(config);
  };

  return (
    <Win
      z={Z.menu}
      onCancel={onBack}
      title={<span className="text-lg">あたらしいゲーム</span>}
      className="max-h-full w-full max-w-[460px] animate-pop-in"
      bodyClass="flex flex-col gap-3 p-4"
      footer={
        <>
          {saved && (
            <p className="mb-1 text-center text-xs text-minus">
              出発すると、いまの「つづきから」のデータは消えます。
            </p>
          )}
          <button
            type="button"
            data-first
            onClick={start}
            className="btn btn-gold min-h-12 w-full text-lg short:min-h-10"
          >
            <Icon name="train" className="h-8 w-8" />
            出発進行！
          </button>
        </>
      }
    >
      <Choice
        label="何年あそぶ？"
        options={YEARS}
        value={maxTurn}
        onChange={setMaxTurn}
      />
      <Choice
        label="ライバルの強さ"
        options={LEVELS}
        value={difficulty}
        onChange={setDifficulty}
      />
      {more ? (
        <>
          <Choice
            label="ライバルの数"
            options={([1, 2, 3] as const).map((v) => ({
              value: v,
              label: `${v}人`,
            }))}
            value={cpuCount}
            onChange={setCpuCount}
          />
          <ul className="-mt-1 flex flex-col gap-1 text-xs">
            {CPU_STYLE_ORDER.slice(0, cpuCount).map((style, i) => (
              <li
                key={style}
                className="flex items-center gap-2 rounded-lg bg-white px-2 py-1"
              >
                <Face seat={i + 1} color={PLAYER_COLORS[i + 1]} />
                <span>{PERSONA_NAMES[style]}</span>
                <span className="ml-auto text-ink-soft">
                  {PERSONA_BLURB[style]}
                </span>
              </li>
            ))}
          </ul>
          <label className="block">
            <span className="mb-1 block text-sm">社長の名前</span>
            <input
              type="text"
              value={name}
              maxLength={NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border-2 border-frame-dark bg-white px-3 py-2 outline-none focus:border-[#ff8a00]"
            />
          </label>
        </>
      ) : (
        <button type="button" className="btn" onClick={() => setMore(true)}>
          ライバルの数と名前を変える
        </button>
      )}
    </Win>
  );
}
