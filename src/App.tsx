import { lazy, Suspense, useEffect, useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useViewStore } from '@/store/viewStore';
import { useCinema } from '@/hooks/useCinema';
import {
  nextBeat,
  skipRivals,
  skipToEnd,
  useCpuController,
} from '@/hooks/useCpuController';
import { useAudio } from '@/hooks/useAudio';
import { useRecords } from '@/hooks/useRecords';
import { useSettingsStore } from '@/store/settingsStore';
import { useInputDevices } from '@/input/input';
import { CITY_BY_ID } from '@/game/mapData';
import {
  MapButtons,
  MessageWindow,
  MiniMap,
  PlayerList,
  StatusPlates,
  TouchPad,
} from '@/components/Hud';
import {
  BoardInput,
  MapGuide,
  MoveBar,
  PropertyTable,
  RollMenu,
  StationMenu,
} from '@/components/Commands';
import { Cinema } from '@/components/Cinema';
import { Face, Icon } from '@/components/Art';
import { Key } from '@/components/Glyphs';
import { DiceOverlay } from '@/components/Dice';
import { PhaseOverlay, TurnBanner } from '@/components/Overlays';
import { OutPanel } from '@/components/Domino';
import { AutoButton, NextStep } from '@/components/Guide';
import { DuelCutIn, MonopolyBanner } from '@/components/Duel';
import { BeatCatcher, Digest } from '@/components/Ticker';
import { CardsPanel } from '@/components/Cards';
import { CompanyPanel } from '@/components/Company';
import { MoreMenu, SettingsModal } from '@/components/SettingsModal';
import { HowToPlay } from '@/components/HowToPlay';
import { Lesson } from '@/components/Lesson';
import { Title } from '@/components/Title';
import { Result } from '@/components/Result';
import { AchievementToast } from '@/components/AchievementToast';

// 3D まわりは重いので分割し、タイトルの文字を先に出す
const Board = lazy(() => import('@/components/Board'));

export default function App() {
  useInputDevices();
  useCinema();
  useCpuController();
  useAudio();
  useRecords();

  // 文字の大きさ・動きをへらす設定は、画面全体の class で効かせる
  const calm = useSettingsStore((s) => s.calm);
  const bigText = useSettingsStore((s) => s.bigText);
  useEffect(() => {
    const c = document.documentElement.classList;
    c.toggle('calm', calm);
    c.toggle('big-text', bigText);
  }, [calm, bigText]);

  const started = useGameStore((s) => s.started);
  const lesson = useGameStore((s) => s.started && !!s.config.lesson);
  const panel = useViewStore((s) => s.panel);
  const setPanel = useViewStore((s) => s.setPanel);
  const board = useViewStore((s) => s.board);
  const [again, setAgain] = useState(false);

  useEffect(() => {
    if (started) setAgain(false);
  }, [started]);

  const close = () => setPanel(null);

  return (
    <div className="app-root relative h-full w-full overflow-hidden">
      <Suspense fallback={null}>
        <Board />
      </Suspense>
      {started ? (
        <Game onReplaySetup={() => setAgain(true)} />
      ) : (
        <Title initialStep={again ? 'setup' : 'title'} />
      )}
      {board === 'loading' && (
        <p className="pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-full bg-white/90 px-4 py-1 text-sm">
          日本地図を組み立てています…
        </p>
      )}
      {board === 'error' && (
        <p className="absolute inset-x-3 top-24 z-30 mx-auto max-w-md rounded-xl bg-white p-3 text-center text-sm">
          3Dの盤面を表示できませんでした。ブラウザの「ハードウェア
          アクセラレーション」をオンにして、読み込み直してください。
        </p>
      )}
      {panel === 'cards' && <CardsPanel onClose={close} />}
      {panel === 'company' && <CompanyPanel onClose={close} />}
      {panel === 'more' && !lesson && <MoreMenu onClose={close} />}
      {panel === 'settings' && <SettingsModal onClose={close} />}
      {panel === 'guide' && <HowToPlay onClose={close} />}
      {lesson && <Lesson onPlay={() => setAgain(true)} />}
      <AchievementToast />
    </div>
  );
}

/** ゲーム中の画面。盤面の上に HUD とフェーズごとの操作を重ねる。 */
function Game({ onReplaySetup }: { onReplaySetup: () => void }) {
  const phase = useGameStore((s) => s.phase);
  const auto = useViewStore((s) => s.auto !== 'off');
  const mine = useGameStore((s) => !s.players[s.currentPlayerIndex]?.isCpu);
  /** 自分で操作する番か。 */
  const human = mine && !auto;
  const inspect = useGameStore((s) => s.inspectCityId);
  const inspectCity = useGameStore((s) => s.inspectCity);
  const mode = useViewStore((s) => s.mode);
  const rolling = useViewStore((s) => s.rolling);
  const showing = useViewStore((s) => s.cinema != null);

  /** れんしゅう中は、教えている操作のほかは押せない。 */
  const lesson = useGameStore((s) => !!s.config.lesson);
  const mapping = mode === 'map';
  const station = human && phase === 'action' && !showing;
  const menu = human && phase === 'roll' && !rolling && !mapping && !showing;
  const moving = human && phase === 'move';
  const out = useGameStore((s) =>
    s.players.some((p) => !p.isCpu && p.bankrupt),
  );
  const rivals =
    !human &&
    !out &&
    !showing &&
    phase !== 'arrival' &&
    phase !== 'closing' &&
    phase !== 'settlement' &&
    phase !== 'gameover';

  return (
    <>
      <BoardInput />
      {rivals && !mapping && <BeatCatcher />}
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col p-2 sm:p-3">
        <div
          className="flex items-start justify-between gap-2"
          {...(lesson ? { inert: '' } : {})}
        >
          <StatusPlates />
          <PlayerList />
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-end gap-2">
          {inspect && !station && (
            <div className="win pointer-events-auto w-full max-w-[420px] animate-slide-up self-end p-3">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="flex items-center gap-1 font-display text-lg">
                  <Icon name="home" />
                  {CITY_BY_ID[inspect]?.name}駅
                </h2>
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={() => inspectCity(null)}
                  className="h-9 w-9 rounded-full bg-frame-dark text-white"
                >
                  ✕
                </button>
              </div>
              <PropertyTable cityId={inspect} />
            </div>
          )}
          <div className="flex items-end justify-between gap-2">
            <div className="ml-[66px] flex min-w-0 flex-col gap-2 sm:ml-[100px] short:ml-[215px] short:flex-row short:items-end">
              <div className="short:order-last short:min-w-0">
                {menu && <Digest />}
              </div>
              {(moving || mapping) && !lesson && <TouchPad />}
              {out && phase !== 'gameover' && phase !== 'closing' && (
                <OutPanel onSkip={skipToEnd} />
              )}
              {menu && (
                <div>
                  <NextStep />
                  <RollMenu />
                </div>
              )}
              {moving && !mapping && (
                <div>
                  <NextStep />
                  <MoveBar />
                </div>
              )}
              {mapping && (
                <p
                  aria-label="矢印かドラッグで動かす。Enterで駅の情報。Escで列車へ"
                  className="win hidden items-center gap-3 px-3 py-1.5 [@media(pointer:fine)]:flex"
                >
                  <span className="flex items-center gap-1">
                    <Key>↑↓←→</Key>
                    <Icon name="map" className="h-7 w-7" />
                  </span>
                  <span className="flex items-center gap-1">
                    <Key>Enter</Key>
                    <Icon name="home" className="h-7 w-7" />
                  </span>
                  <span className="flex items-center gap-1">
                    <Key>Esc</Key>
                    <Icon name="train" className="h-7 w-7" />
                  </span>
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-end gap-2">
              {rivals && !mine && (
                <div className="pointer-events-auto flex items-end gap-2">
                  <button
                    type="button"
                    aria-label="次へ"
                    title="次へ（画面のどこを押しても進む。長押しで早送り）"
                    onClick={nextBeat}
                    className="btn whitespace-nowrap !px-4 text-xl"
                  >
                    ▶<Key>Enter</Key>
                  </button>
                  <button
                    type="button"
                    aria-label="自分の番まで飛ばす"
                    title="自分の番まで飛ばす"
                    onClick={skipRivals}
                    className="btn btn-gold whitespace-nowrap !px-3 text-xl"
                  >
                    ▶▶
                    <Face seat={0} className="-my-1 h-9 w-9" />
                  </button>
                </div>
              )}
              <div className="hidden md:block short:!hidden">
                <MiniMap />
              </div>
              {!moving && !lesson && <MapButtons />}
            </div>
          </div>
          <MessageWindow />
        </div>
      </div>

      {mapping && <MapGuide />}
      <TurnBanner />
      <DiceOverlay />
      {station && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 top-0 z-20 flex items-end justify-center p-2 pt-24 sm:p-3 sm:pb-20 short:!p-2">
          <div className="flex max-h-full w-full max-w-[900px] flex-col">
            <NextStep />
            <StationMenu />
          </div>
        </div>
      )}
      <PhaseOverlay />
      <AutoButton />
      <DuelCutIn />
      <MonopolyBanner />
      <Cinema />
      {phase === 'gameover' && <Result onReplaySetup={onReplaySetup} />}
    </>
  );
}
