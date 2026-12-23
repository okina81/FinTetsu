import { useEffect } from 'react';
import { useGameStore, type GameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useViewStore } from '@/store/viewStore';
import { DUEL_MS } from '@/components/Duel';
import { ACT_READ, ACT_TIME } from '@/game/akajinShow';
import {
  autoStep,
  decideCard,
  decideChoice,
  pickMove,
  runCpuActions,
} from '@/game/cpu';

/** 考えているように見せる間（ミリ秒・等速のとき）。 */
const WAIT = {
  roll: 350,
  card: 900, // 使ったカードを読む時間
  duel: DUEL_MS + 100, // 攻防のカットインを見る時間
  move: 600, // 転がったサイコロの目を見せる時間を含む
  choice: 450,
  action: 300,
  endTurn: 250,
  arrival: 2600, // 花火と到着ボーナスは全員で見る
};

/**
 * ライバルの番を、間をとりながら 1 手ずつ進める。考える中身は game/cpu.ts。
 * 1 マスずつの移動は 3D 盤面が commitStep を呼ぶので、ここでは待つ。
 * 締め日と決算は全員で見る画面なので、閉じるのは人間の操作に任せる。
 */
export function useCpuController(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let handled = '';
    const get = useGameStore.getState;
    const keyOf = (s: GameStore) =>
      s.started ? `${s.seed}:${s.turn}:${s.currentPlayerIndex}:${s.phase}` : '';

    /** 待っている間に場面が変わっていたら（早送りなど）、何もしない。 */
    const later = (ms: number, fn: () => void) => {
      const key = handled;
      const speed = useSettingsStore.getState().gameSpeed || 1;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (keyOf(get()) === key) fn();
      }, ms / speed);
    };

    const handle = () => {
      const s = get();
      const me = s.players[s.currentPlayerIndex];
      const key = keyOf(s);
      if (!key) handled = ''; // タイトルに戻ったら、続きからでも動けるように
      if (!key || !me?.isCpu || key === handled) return;
      if (useViewStore.getState().cinema) return; // 目的地の発表が終わるまで待つ
      if (s.phase === 'move' && s.pendingSteps.length > 0) return;
      handled = key;

      switch (s.phase) {
        case 'roll':
          return later(WAIT.roll, () => {
            const before = get().duel;
            if (decideCard(get()))
              later(get().duel !== before ? WAIT.duel : WAIT.card, () =>
                get().rollDice(),
              );
            else get().rollDice();
          });
        case 'move':
          return later(WAIT.move, () => {
            const route = pickMove(get());
            if (route) get().moveAlongPath(route.path.slice(1));
          });
        case 'square':
        case 'pay':
        case 'link':
          return later(WAIT.choice, () => void decideChoice(get()));
        case 'event':
          return later(WAIT.choice, () => get().applyEventCard());
        case 'mischief':
          // 芝居と、ひとことを読む時間
          return later(
            ACT_TIME[s.mischief?.act ?? 'waste'] * 1000 + ACT_READ,
            () => get().closeMischief(),
          );
        case 'arrival':
          return later(WAIT.arrival, () => get().closeArrival());
        case 'action':
          return later(WAIT.action, () => {
            runCpuActions(get);
            later(WAIT.endTurn, () => get().endTurn());
          });
      }
    };

    handle();
    const unsub = useGameStore.subscribe(handle);
    const unsubView = useViewStore.subscribe((v, p) => {
      if (p.cinema && !v.cinema) handle();
    });
    return () => {
      unsub();
      unsubView();
      clearTimeout(timer);
    };
  }, []);
}

/**
 * ライバルの番を飛ばす。自分の番か、全員で見る場面（締め日・決算）に
 * なったら止まる。
 */
export function skipRivals(): void {
  const get = useGameStore.getState;
  for (let i = 0; i < 400; i++) {
    const s = get();
    const stop =
      !s.players[s.currentPlayerIndex]?.isCpu ||
      s.phase === 'closing' ||
      s.phase === 'settlement';
    if (stop || !autoStep(get)) return;
  }
}

/** 脱落したあと、最終結果まで一気に進める。 */
export function skipToEnd(): void {
  for (let i = 0; i < 40_000 && autoStep(useGameStore.getState); i++);
}
