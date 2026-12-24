import { useEffect, useState, type ReactNode } from 'react';
import { lessonFacts, LESSON, type LessonStep } from '@/game/lesson';
import { BRANCH_SPECS } from '@/game/branchSpec';
import { CITY_TYPE_INFO } from '@/game/cityType';
import { CITY_BY_ID } from '@/game/mapData';
import { useLesson } from '@/hooks/useLesson';
import { storage } from '@/lib/persist';
import {
  formatMan,
  grantAmount,
  SETTLEMENT_MONTHS,
  useGameStore,
} from '@/store/gameStore';
import { useViewStore } from '@/store/viewStore';
import { Icon, Navi, type IconName } from './Art';
import { Key } from './Glyphs';
import { Backdrop, Cmd, Win, Z } from './Window';

const ASKED = 'fintetsu:lesson:v1';
/** はじめて遊ぶ人にだけ、チュートリアルをするか聞く。 */
// eslint-disable-next-line react-refresh/only-export-components
export const shouldAsk = () => storage.get(ASKED) == null;

// eslint-disable-next-line react-refresh/only-export-components
export function startLesson() {
  storage.setJSON(ASKED, true);
  useGameStore.getState().startGame(LESSON);
}

/** ふくろうの駅長の話と、その下の選択肢。 */
function Talk({
  title,
  text,
  mood = 'happy',
  onCancel,
  children,
}: {
  title: ReactNode;
  text: ReactNode;
  mood?: 'normal' | 'happy' | 'sad';
  onCancel?: () => void;
  children: ReactNode;
}) {
  return (
    <Backdrop className="items-center z-[60] bg-[#0b1c4a]/50">
      <Win
        z={Z.guide}
        title={<span className="block text-lg">{title}</span>}
        onCancel={onCancel}
        className="max-h-full w-full max-w-[400px] animate-pop-in"
        bodyClass="p-3"
      >
        <div className="mb-2 flex items-center gap-3">
          <Navi mood={mood} className="h-20 w-20" />
          <p className="flex-1 leading-relaxed">{text}</p>
        </div>
        {children}
      </Win>
    </Backdrop>
  );
}

type Lecture = { icon: IconName; title: string; say: ReactNode; go: string };

const Plus = ({ children }: { children: ReactNode }) => (
  <b className="whitespace-nowrap text-lg text-plus">＋{children}</b>
);

/** 操作の前のひとこと。やると何がうれしいかを話す。金額は本物の計算から出す。 */
function lectures(): Partial<Record<LessonStep, Lecture>> {
  const s = useGameStore.getState();
  const f = lessonFacts(s);
  const type = CITY_BY_ID[s.players[0].position]?.type ?? 'urban';
  const sales =
    BRANCH_SPECS[1].revenue *
    CITY_TYPE_INFO[type].revenueMult *
    SETTLEMENT_MONTHS;
  return {
    roll: {
      icon: 'dice',
      title: '横浜へ行こう',
      say: (
        <>
          横浜に一番乗りすると <Plus>{formatMan(f.bonus)}</Plus>！
          <br />
          サイコロの目の数だけ進めるよ。
        </>
      ),
      go: 'サイコロをふる',
    },
    buy: {
      icon: 'home',
      title: '店を買おう',
      say: (
        <>
          着いた駅では、店を買えるよ。
          <br />
          毎年 <Plus>{formatMan(sales)}</Plus> もらえるよ！
        </>
      ),
      go: '店を買いに行く',
    },
    link: {
      icon: 'link',
      title: '線でつなごう',
      say: (
        <>
          線でつなぐと、お金がふえるよ。
          <br />
          しかも、つなぐのは無料！
        </>
      ),
      go: '線をつなぐ',
    },
    next: {
      icon: 'train',
      title: 'お金をもらおう',
      say: (
        <>
          3か月に1回の「集金日」だよ。
          <br />
          線をつないだから、{formatMan(f.before)}が{' '}
          <b className="whitespace-nowrap text-lg text-plus">
            {formatMan(f.now)}
          </b>
          にふえた！
        </>
      ),
      go: '集金日へ進む',
    },
    card: {
      icon: 'card',
      title: 'カードを使おう',
      say: (
        <>
          サイコロの前に、1枚使えるよ。
          <br />
          補助金カードで <Plus>{formatMan(grantAmount(s.turn))}</Plus>！
        </>
      ),
      go: 'カードを使う',
    },
  };
}
const ORDER: LessonStep[] = ['roll', 'buy', 'link', 'next', 'card'];

function Lecturing({
  step,
  onGo,
  onQuit,
}: {
  step: LessonStep;
  onGo: () => void;
  onQuit: () => void;
}) {
  const [l] = useState(() => lectures()[step]);
  if (!l) return null;
  const n = ORDER.indexOf(step) + 1;
  return (
    <Talk
      title={
        <span className="flex items-center justify-between">
          {l.title}
          <span
            className="text-sm tabular-nums"
            aria-label={`${ORDER.length}個のうち${n}個め`}
          >
            {n} / {ORDER.length}
          </span>
        </span>
      }
      text={l.say}
    >
      <Cmd first icon={l.icon} label={l.go} onSelect={onGo} />
      <Cmd icon="book" label="チュートリアルをやめる" onSelect={onQuit} />
    </Talk>
  );
}

/** ゲームを始める前の「チュートリアルをしますか？」。 */
export function AskLesson({
  onSkip,
  onClose,
}: {
  onSkip: () => void;
  onClose: () => void;
}) {
  return (
    <Talk
      title="チュートリアル"
      text="はじめてかな？ 2分くらいで遊び方がわかるよ。途中でいつでもやめられるよ。"
      onCancel={onClose}
    >
      <Cmd first icon="book" label="やってみる" onSelect={startLesson} />
      <Cmd
        icon="train"
        label="やらずに始める"
        onSelect={() => {
          storage.setJSON(ASKED, true);
          onSkip();
        }}
      />
    </Talk>
  );
}

/** チュートリアル中の話し手と、いつでも押せる「やめる」。 */
export function Lesson({ onPlay }: { onPlay: () => void }) {
  const step = useLesson();
  const quitting = useViewStore((s) => s.panel === 'more');
  const setPanel = useViewStore((s) => s.setPanel);
  const [hello, setHello] = useState(true);
  const [done, setDone] = useState(false);
  /** 説明を読みおえた場面。 */
  const [read, setRead] = useState<LessonStep | null>(null);
  const cards = useViewStore((s) => s.panel === 'cards');

  // カードの効き目を見てから、おわりの話をする
  useEffect(() => {
    if (step !== 'done') return setDone(false);
    const t = setTimeout(() => setDone(true), 1800);
    return () => clearTimeout(t);
  }, [step]);

  // 途中のどの場面からでも、片づけてから出る
  const leave = () => {
    useViewStore.setState({
      panel: null,
      rolling: false,
      mode: 'follow',
      flow: null,
      linkPreview: null,
    });
    useGameStore.setState({ started: false });
  };
  const play = () => {
    leave();
    onPlay();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyQ' || e.repeat || e.ctrlKey || e.metaKey || e.altKey)
        return;
      setPanel(useViewStore.getState().panel === 'more' ? null : 'more');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPanel]);

  // ほかの場所を押したら、いまやることの札をゆらして気づかせる
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest?.('button, .win'))
        useViewStore.setState((v) => ({ nudge: v.nudge + 1 }));
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, []);

  if (quitting)
    return (
      <Talk
        title="チュートリアルをやめる？"
        text="あとからでも、タイトルの「チュートリアル」でできるよ。"
        mood="normal"
        onCancel={() => setPanel(null)}
      >
        <Cmd
          first
          icon="book"
          label="チュートリアルをつづける"
          onSelect={() => setPanel(null)}
        />
        <Cmd icon="train" label="やめて、ゲームを始める" onSelect={play} />
        <Cmd icon="home" label="やめて、タイトルへ" onSelect={leave} />
      </Talk>
    );
  if (done)
    return (
      <Talk
        title="チュートリアル クリア！"
        text={
          <>
            店を買って、線でつなごう。
            <br />
            まよったら「★おすすめ」だよ！
          </>
        }
      >
        <Cmd first icon="train" label="ゲームを始める" onSelect={play} />
        <Cmd
          icon="book"
          label="もう一度れんしゅう"
          onSelect={() => {
            setDone(false);
            setHello(true);
            setRead(null);
            startLesson();
          }}
        />
        <Cmd icon="home" label="タイトルへ" onSelect={leave} />
      </Talk>
    );
  if (hello)
    return (
      <Talk
        title="ようこそ、社長！"
        text={
          <>
            めざせ、日本一のお金持ち！
            <br />
            ふやし方を、順番に教えるね。
          </>
        }
      >
        <Cmd
          first
          icon="train"
          label="はじめる"
          onSelect={() => setHello(false)}
        />
        <Cmd
          icon="home"
          label="チュートリアルをやめる"
          onSelect={() => setPanel('more')}
        />
      </Talk>
    );
  if (step && ORDER.includes(step) && read !== step)
    return (
      <Lecturing
        key={step}
        step={step}
        onGo={() => setRead(step)}
        onQuit={() => setPanel('more')}
      />
    );
  return (
    <button
      type="button"
      data-nofocus
      onClick={() => setPanel('more')}
      className={`btn pointer-events-auto fixed bottom-4 right-3 z-[55] whitespace-nowrap sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-3 sm:-translate-x-1/2 ${!cards && (step === 'roll' || step === 'card' || step === 'buy' || step === 'link' || step === 'next') ? '!hidden sm:!inline-flex short:!hidden' : ''}`}
    >
      <Icon name="book" className="-my-1 h-8 w-8" />
      チュートリアルをやめる<Key>Q</Key>
    </button>
  );
}
