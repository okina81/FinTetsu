import { useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useViewStore } from '@/store/viewStore';
import { useRecordsStore } from '@/store/recordsStore';
import { today } from '@/game/rng';
import { storage } from '@/lib/persist';
import { GameSetup, SETUP_KEY } from './GameSetup';
import { Boss } from './Art';
import { AskLesson, shouldAsk, startLesson } from './Lesson';
import { RecordsModal } from './RecordsModal';
import { Cmd, Win, Z } from './Window';

/** タイトル画面。うしろでは 3D の日本地図がゆっくり動いている。 */
export function Title({ initialStep }: { initialStep: 'title' | 'setup' }) {
  const startGame = useGameStore((s) => s.startGame);
  const loadGame = useGameStore((s) => s.loadGame);
  const canResume = useGameStore((s) => s.hasSavedGame)();
  const setPanel = useViewStore((s) => s.setPanel);
  const [step, setStep] = useState(initialStep);
  const [records, setRecords] = useState(false);
  /** チュートリアルをするか聞いている間、やらない場合の行き先を持つ。 */
  const [ask, setAsk] = useState<{ go: () => void } | null>(null);
  const first = (go: () => void) => (shouldAsk() ? setAsk({ go }) : go());
  const daily = () => {
    if (halfway && loadGame(today())) return;
    startGame({
      playerName: storage.getJSON<{ playerName?: string }>(SETUP_KEY)
        ?.playerName,
      maxTurn: 12,
      cpuCount: 3,
      difficulty: 'normal',
      daily: today(),
    });
  };
  const done = useRecordsStore((s) => s.records.daily[today()]);
  const halfway = useGameStore((s) => s.hasSavedGame)(today());

  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 overflow-y-auto short:flex-row short:gap-10 bg-gradient-to-b from-[#1f6fd0]/45 via-transparent to-[#123a80]/45 p-3">
      {step === 'setup' ? (
        <GameSetup onStart={startGame} onBack={() => setStep('title')} />
      ) : (
        <>
          {/* 広い画面では、社長たちが両わきに並ぶ */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden justify-between px-4 xl:flex">
            {[
              [2, 0],
              [1, 3],
            ].map((pair, k) => (
              <div key={k} className="flex">
                {pair.map((seat, i) => (
                  <Boss
                    key={seat}
                    seat={seat}
                    mood="win"
                    className={`-mx-4 h-64 w-64 animate-bob xl:-mx-9 xl:h-80 xl:w-80 ${i === k ? 'mb-6' : ''}`}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="relative flex animate-stamp flex-col items-center">
            <img
              src="/img/train.webp"
              alt=""
              className="-mb-5 h-32 w-32 animate-bob sm:h-44 sm:w-44 short:h-24 short:w-24"
            />
            <h1 className="flex flex-col items-center font-display leading-none">
              <span className="outlined logo-shine text-6xl tracking-wide text-minus drop-shadow-[0_6px_0_#1f4fb0] sm:text-8xl short:text-6xl">
                フィン鉄
              </span>
              <span className="mt-3 rounded-full border-[3px] border-white bg-frame-dark px-5 py-1.5 text-sm tracking-[0.2em] text-white sm:text-lg">
                FinTetsu
              </span>
            </h1>
            <p className="mt-3 rounded-lg bg-white/85 px-3 py-1 text-center text-xs sm:text-sm">
              店を線でつなげ！ 集金日にお金がドミノのように流れこむ
            </p>
          </div>
          <Win z={Z.menu} className="w-64 short:max-h-full" bodyClass="p-1.5">
            {canResume && (
              <Cmd
                first
                icon="folder"
                label="つづきから"
                onSelect={() => loadGame()}
              />
            )}
            <Cmd
              first={!canResume}
              icon="train"
              label="はじめから"
              onSelect={() => first(() => setStep('setup'))}
            />
            <Cmd
              icon="goal"
              label="きょうの決戦"
              note={halfway ? 'つづき' : done ? `${done.rank}位` : '1年'}
              onSelect={() => first(daily)}
            />
            <Cmd icon="dice" label="チュートリアル" onSelect={startLesson} />
            <Cmd
              icon="book"
              label="遊び方"
              onSelect={() => setPanel('guide')}
            />
            <Cmd icon="trophy" label="戦績" onSelect={() => setRecords(true)} />
            <Cmd
              icon="gear"
              label="設定"
              onSelect={() => setPanel('settings')}
            />
          </Win>
          <p className="hidden rounded-lg bg-white/85 px-3 py-1 text-xs [@media(pointer:fine)]:block short:!hidden">
            矢印キー：選ぶ ／ Enter：決定 ／
            Esc：もどる（ゲームパッドも使えます）
          </p>
        </>
      )}
      {ask && (
        <AskLesson
          onClose={() => setAsk(null)}
          onSkip={() => {
            setAsk(null);
            ask.go();
          }}
        />
      )}
      {records && <RecordsModal onClose={() => setRecords(false)} />}
    </div>
  );
}
