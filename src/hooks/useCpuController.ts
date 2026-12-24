import { useEffect } from 'react';
import { useGameStore, type GameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useViewStore } from '@/store/viewStore';
import {
  digestOf,
  linesFrom,
  readTime,
  skipping,
  useNarrator,
} from '@/store/narrator';
import { HELPER, helperView } from '@/game/advisor';
import { ACT_READ, ACT_TIME, DUEL_MS } from '@/game/akajinShow';
import {
  autoStep,
  decideCard,
  decideChoice,
  pickMove,
  runCpuActions,
} from '@/game/cpu';

/** 場面ごとの間（ミリ秒・等速のとき）。実況の文があれば、読み終わるまでさらに待つ。 */
const WAIT = {
  roll: 1100, // カメラが列車へ移り、だれの番かが分かるまで
  card: 900,
  duel: DUEL_MS + 100, // 攻防のカットインを見る時間
  move: 1500, // 転がったサイコロの目を見せる時間を含む
  choice: 700,
  action: 500,
  endTurn: 600,
  arrival: 6000, // 花火のあと、到着ボーナスの明細を読む時間を含む
};

/** 待っている次の一手。ready = 決めた間がたった。 */
type Job = { key: string; fn: () => void; ready: boolean };
let job: Job | null = null;
let jobTimer: ReturnType<typeof setTimeout> | undefined;
let readTimer: ReturnType<typeof setTimeout> | undefined;
/** 一気に飛ばしている最中は、実況をためない。 */
let muted = false;

const get = useGameStore.getState;
const keyOf = (s: GameStore) =>
  s.started ? `${s.seed}:${s.turn}:${s.currentPlayerIndex}:${s.phase}` : '';
const cpuTurn = (s: GameStore) =>
  s.started && !!s.players[s.currentPlayerIndex]?.isCpu;
/** 人の手を借りずに進む番か（ライバルの番か、おまかせ中）。 */
const driven = (s: GameStore) =>
  cpuTurn(s) || (s.started && useViewStore.getState().auto !== 'off');

/** 考える社長。おまかせ中の自分の番だけ、手伝いの社長に代わる。 */
const brain = () => (cpuTurn(get()) ? get() : helperView(get()));
const mind = () => (cpuTurn(get()) ? undefined : HELPER);

/** 間がたち、実況も読み終わっていたら、次の一手へ。 */
function proceed(): void {
  if (!job?.ready || useNarrator.getState().line) return;
  const { key, fn } = job;
  job = null;
  if (keyOf(get()) === key) fn();
}

/** ライバルの番を 1 つ先へ送る（クリック・決定ボタン）。 */
export function nextBeat(): void {
  const s = get();
  if (!driven(s) || useViewStore.getState().cinema) return;
  const n = useNarrator.getState();
  if (n.line) {
    n.next();
    return;
  }
  if (s.phase === 'move' && s.pendingSteps.length > 0) {
    s.setFastForward(true);
    return;
  }
  if (!job) return;
  clearTimeout(jobTimer);
  job.ready = true;
  proceed();
}

/**
 * ライバルの番を、間をとりながら 1 手ずつ進める。考える中身は game/cpu.ts。
 * 1 マスずつの移動は 3D 盤面が commitStep を呼ぶので、ここでは待つ。
 * 集金日と決算は全員で見る画面なので、閉じるのは人間の操作に任せる。
 */
export function useCpuController(): void {
  useEffect(() => {
    let handled = '';
    /** 「この番だけ」を頼まれた番。 */
    let autoTurn = '';
    const turnOf = (s: GameStore) => `${s.turn}:${s.currentPlayerIndex}`;

    const later = (ms: number, fn: () => void) => {
      const speed = useSettingsStore.getState().gameSpeed || 1;
      clearTimeout(jobTimer);
      const mine: Job = { key: handled, fn, ready: false };
      job = mine;
      jobTimer = setTimeout(() => {
        mine.ready = true;
        if (job === mine) proceed();
      }, ms / speed);
    };

    const handle = () => {
      const s = get();
      const me = s.players[s.currentPlayerIndex];
      const key = keyOf(s);
      if (!key) handled = ''; // タイトルに戻ったら、続きからでも動けるように
      if (!key || !me || !driven(s) || key === handled) return;
      if (useViewStore.getState().cinema) return; // 目的地の発表が終わるまで待つ
      if (s.phase === 'move' && s.pendingSteps.length > 0) return;
      handled = key;

      switch (s.phase) {
        case 'roll':
          if (me.isCpu && useSettingsStore.getState().rivalPace === 'digest')
            return later(500, skipRivals);
          return later(WAIT.roll, () => {
            const before = get().duel;
            if (decideCard(brain(), mind()))
              later(get().duel !== before ? WAIT.duel : WAIT.card, () =>
                get().rollDice(),
              );
            else get().rollDice();
          });
        case 'move':
          return later(WAIT.move, () => {
            const route = pickMove(brain());
            if (route) get().moveAlongPath(route.path.slice(1));
          });
        case 'square':
        case 'pay':
        case 'link':
        case 'sos':
          return later(WAIT.choice, () => void decideChoice(brain(), mind()));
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
            // 何手も続くので、終わってから大事なものだけ伝える
            const before = get();
            muted = true;
            try {
              runCpuActions(brain, mind());
            } finally {
              muted = false;
            }
            useNarrator
              .getState()
              .say(digestOf(linesFrom(get(), before, true)));
            later(WAIT.endTurn, () => get().endTurn());
          });
      }
    };

    // 実況。handle より先に受け取り、次の一手を待たせる
    const offTalk = useGameStore.subscribe((s, p) => {
      const n = useNarrator.getState();
      if (!s.started) {
        n.clear();
        n.setDigest(null);
      } else if (!muted) {
        n.say(linesFrom(s, p, driven(s) && !cpuTurn(p)));
        // 自分の番になったら、残りは出さない
        if (!driven(s)) n.clear();
      }
      // 「この番だけ」のおまかせは、番が変わったら終わり
      const { auto, setAuto } = useViewStore.getState();
      if (
        auto !== 'off' &&
        (!s.started ||
          s.phase === 'gameover' ||
          (auto === 'turn' && turnOf(s) !== autoTurn))
      )
        setAuto('off');
      // ダイジェストは、サイコロをふるまで
      if (n.digest && !cpuTurn(s) && s.phase !== 'roll') n.setDigest(null);
    });
    const offLine = useNarrator.subscribe((n, p) => {
      if (n.line === p.line) return;
      clearTimeout(readTimer);
      if (!n.line) return proceed();
      const { gameSpeed, rivalPace } = useSettingsStore.getState();
      if (rivalPace !== 'click')
        readTimer = setTimeout(
          n.next,
          readTime(n.line.text) / (gameSpeed || 1),
        );
    });

    handle();
    const unsub = useGameStore.subscribe(handle);
    const unsubView = useViewStore.subscribe((v, p) => {
      if (p.cinema && !v.cinema) handle();
      if (v.auto === p.auto) return;
      if (v.auto === 'turn') autoTurn = turnOf(get());
      if (cpuTurn(get())) return;
      if (p.auto === 'off') {
        handled = '';
        handle();
      } else if (v.auto === 'off') {
        // 考えかけの手は捨てて、続きは自分で決めてもらう
        clearTimeout(jobTimer);
        job = null;
        useNarrator.getState().clear();
      }
    });
    return () => {
      offTalk();
      offLine();
      unsub();
      unsubView();
      clearTimeout(jobTimer);
      clearTimeout(readTimer);
      job = null;
    };
  }, []);
}

/**
 * ライバルの番を飛ばす。自分の番か、全員で見る場面（集金日・決算）に
 * なったら止まる。飛ばした間の、自分に関わる出来事はまとめて残す。
 */
export function skipRivals(): void {
  const n = useNarrator.getState();
  const before = get();
  const human = before.players.find((p) => !p.isCpu);
  const kept = [n.line, ...n.queue].filter((l) => l?.mine);
  muted = skipping.on = true;
  n.clear();
  try {
    for (let i = 0; i < 400; i++) {
      const s = get();
      const stop =
        !s.players[s.currentPlayerIndex]?.isCpu ||
        s.phase === 'closing' ||
        s.phase === 'settlement';
      if (stop || !autoStep(get)) break;
    }
  } finally {
    muted = skipping.on = false;
  }
  const s = get();
  const now = s.players.find((p) => p.id === human?.id);
  if (!human || !now || cpuTurn(s) || s.phase !== 'roll') return;
  const last = before.log[before.log.length - 1]?.id ?? 0;
  const lines = [
    ...kept.flatMap((l) => (l ? [l] : [])),
    ...s.log
      .filter(
        (e) =>
          e.id > last &&
          e.category !== 'economy' &&
          e.playerId &&
          e.playerId !== human.id &&
          e.text.includes(human.name),
      )
      .map((e) => ({
        id: e.id,
        playerId: e.playerId!,
        text: e.text.replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, ''),
        mine: true,
        cash: 0,
      })),
  ].slice(-3);
  n.setDigest({ lines, cash: now.cash - human.cash });
}

/** 脱落したあと、最終結果まで一気に進める。 */
export function skipToEnd(): void {
  muted = skipping.on = true;
  useNarrator.getState().clear();
  for (let i = 0; i < 40_000 && autoStep(get); i++);
  muted = skipping.on = false;
}
