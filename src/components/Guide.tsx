import { useEffect, type ReactNode } from 'react';
import { CITY_BY_ID } from '@/game/mapData';
import { useAdvice } from '@/hooks/useAdvice';
import { useForecast } from '@/hooks/useForecast';
import { useLesson } from '@/hooks/useLesson';
import { useGameStore } from '@/store/gameStore';
import { useViewStore } from '@/store/viewStore';
import { Icon, Navi } from './Art';
import { Key } from './Glyphs';

/** おすすめの印。small は、せまい画面では星だけにする。 */
export function Star({ small = false }: { small?: boolean }) {
  return (
    <span
      className={`inline-block shrink-0 animate-bob whitespace-nowrap rounded-full bg-minus py-0.5 text-xs font-bold text-white shadow ${small ? 'px-0.5 sm:px-2' : 'px-2'}`}
    >
      ★<span className={small ? 'sr-only sm:not-sr-only' : ''}>おすすめ</span>
    </span>
  );
}

/** 次にやることの 1 行。 */
function Say({ children }: { children: ReactNode }) {
  const nudge = useViewStore((s) => s.nudge);
  return (
    <p
      key={nudge}
      className="mb-1.5 flex w-fit max-w-full animate-slide-up items-center gap-2 rounded-xl border-2 border-gold bg-[#fff6d2] py-1 pl-1.5 pr-3 text-left text-sm sm:text-base"
    >
      <Navi mood="happy" className="-my-2 h-12 w-12" />
      <span>{children}</span>
    </p>
  );
}

const Red = ({ children }: { children: ReactNode }) => (
  <b className="text-minus">{children}</b>
);

export function NextStep() {
  const phase = useGameStore((s) => s.phase);
  const dest = useGameStore((s) => s.destination);
  const me = useGameStore((s) => s.players[s.currentPlayerIndex]);
  const branch = useGameStore((s) => s.branches[me?.position ?? '']);
  const { station, card } = useAdvice();
  const lesson = useLesson();
  const failed = useForecast().accounts.find(
    (a) => a.playerId === me?.id,
  )?.failed;
  if (!me || lesson === 'done') return null;
  if (lesson === 'roll')
    return (
      <Say>
        <Red>サイコロ</Red>をふって、横浜をめざそう！
      </Say>
    );
  if (lesson === 'card')
    return (
      <Say>
        <Red>カード</Red>をえらんで、補助金をもらおう！
      </Say>
    );
  if (lesson === 'next')
    return (
      <Say>
        <Red>次へ</Red>進んで、集金日のお金をもらおう！
      </Say>
    );
  if (phase === 'roll')
    return (
      <Say>
        {card ? (
          <>
            <Red>カード</Red>を使うチャンス！
          </>
        ) : (
          <>
            <Red>サイコロ</Red>をふって
            {dest && `「${CITY_BY_ID[dest]?.name}」`}をめざそう！
          </>
        )}
      </Say>
    );
  if (phase === 'move')
    return (
      <Say>
        <Red>赤い矢印</Red>のほうへ進もう！
      </Say>
    );
  if (phase !== 'action') return null;
  if (failed && station === 'end')
    return (
      <Say>
        集金日のお金が<Red>たりない！</Red> 店を売ると、倒産をふせげるよ
      </Say>
    );
  return (
    <Say>
      {station === 'buy' ? (
        branch ? (
          <>
            店を<Red>大きく</Red>しよう！ もらえるお金がふえるよ
          </>
        ) : (
          <>
            <Red>店を買おう！</Red> 毎年お金がもらえるよ
          </>
        )
      ) : station === 'link' ? (
        <>
          <Red>線をつなごう！</Red> 3か月ごとにお金が入るよ
        </>
      ) : station === 'acquire' ? (
        <>
          ライバルの店を<Red>自分のもの</Red>にできるよ！
        </>
      ) : (
        <>
          ここでやることは、おしまい。<Red>次へ</Red>進もう！
        </>
      )}
    </Say>
  );
}

/** 自分で決める場面（シートが出る）。スマホでも、おまかせボタンを出す。 */
const ASKING = new Set(['square', 'pay', 'link', 'sos', 'event']);

/**
 * おまかせ。押すとこの番の残りを自動で進める。進行中は止めるボタンになり、
 * 止めるまで続けることもできる。
 */
export function AutoButton() {
  const auto = useViewStore((s) => s.auto);
  const setAuto = useViewStore((s) => s.setAuto);
  const panel = useViewStore((s) => s.panel);
  const cinema = useViewStore((s) => s.cinema != null);
  const phase = useGameStore((s) => s.phase);
  const human = useGameStore((s) => !s.players[s.currentPlayerIndex]?.isCpu);
  const out = useGameStore((s) =>
    s.players.some((p) => !p.isCpu && p.bankrupt),
  );
  const lesson = useLesson() != null;
  const can =
    !lesson &&
    !out &&
    !panel &&
    phase !== 'gameover' &&
    (auto !== 'off' ||
      (human &&
        !cinema &&
        (ASKING.has(phase) ||
          phase === 'roll' ||
          phase === 'move' ||
          phase === 'action')));

  useEffect(() => {
    if (!can) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (auto === 'off' && e.code === 'KeyO') setAuto('turn');
      else if (auto !== 'off' && (e.code === 'KeyO' || e.code === 'Escape')) {
        // 止めるためのキーが、うしろの画面を閉じないように
        e.stopImmediatePropagation();
        setAuto('off');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [can, auto, setAuto]);

  if (!can) return null;
  if (auto === 'off')
    return (
      <button
        type="button"
        title="この番を自動で進める"
        onClick={() => setAuto('turn')}
        className={`btn btn-gold pointer-events-auto fixed bottom-4 right-3 z-[45] whitespace-nowrap sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-3 sm:-translate-x-1/2 ${ASKING.has(phase) ? '' : '!hidden sm:!inline-flex'}`}
      >
        <Icon name="train" className="-my-1 h-8 w-8" />
        おまかせ<Key>O</Key>
      </button>
    );
  return (
    <div
      role="status"
      className="win pointer-events-auto fixed bottom-3 left-1/2 z-[45] flex -translate-x-1/2 items-center gap-2 whitespace-nowrap px-3 py-1.5 sm:bottom-auto sm:top-3"
    >
      <Icon name="train" className="-my-1 h-8 w-8 animate-bob" />
      <span className="font-display text-minus">おまかせ中</span>
      <button
        type="button"
        aria-pressed={auto === 'on'}
        title="止めるまで、次の番からも自動で進める"
        onClick={() => setAuto(auto === 'on' ? 'turn' : 'on')}
        className={`btn min-h-9 !px-3 ${auto === 'on' ? 'btn-on' : ''}`}
      >
        ずっと
      </button>
      <button
        type="button"
        onClick={() => setAuto('off')}
        className="btn btn-red min-h-9 !px-3"
      >
        ■ 止める<Key>O</Key>
      </button>
    </div>
  );
}
