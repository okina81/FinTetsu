import { useEffect } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { shortestDistance } from '@/game/pathfind';

/**
 * CPU プレイヤーの自動操作を駆動する。
 *
 * ストアを購読し、現在プレイヤーが CPU のときフェーズに応じて
 * 時間差で行動する（roll → select → 移動アニメ → action → endTurn）。
 * 移動アニメ自体は PieceLayer が担い completeMove を呼ぶため、
 * ここでは moving フェーズには介入しない。
 *
 * 人間（あなた）の番では何もせず、UI 操作を待つ。
 */
export function useCpuController(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let handledKey = '';

    const BASE = { roll: 550, select: 650, action: 750, endTurn: 650 };

    const handle = () => {
      const s = useGameStore.getState();
      const me = s.players[s.currentPlayerIndex];
      if (!me?.isCpu || s.phase === 'gameover') return;

      const key = `${s.turn}:${s.currentPlayerIndex}:${s.phase}`;
      if (key === handledKey) return; // 同一フェーズの二重発火を防ぐ
      if (s.phase === 'moving') return; // アニメ中は介入しない
      handledKey = key;

      // ゲーム速度で思考時間を短縮
      const speed = useSettingsStore.getState().gameSpeed || 1;
      const ROLL_MS = BASE.roll / speed;
      const SELECT_MS = BASE.select / speed;
      const ACTION_MS = BASE.action / speed;
      const ENDTURN_MS = BASE.endTurn / speed;

      if (s.phase === 'roll') {
        timer = setTimeout(() => useGameStore.getState().rollDice(), ROLL_MS);
      } else if (s.phase === 'select') {
        timer = setTimeout(() => {
          const st = useGameStore.getState();
          const dest = pickDestination(st);
          if (dest) st.chooseDestination(dest);
        }, SELECT_MS);
      } else if (s.phase === 'event') {
        // イベントカードを自動で確認して効果を適用
        timer = setTimeout(
          () => useGameStore.getState().applyEventCard(),
          ACTION_MS,
        );
      } else if (s.phase === 'action') {
        timer = setTimeout(() => {
          const st = useGameStore.getState();
          decideAction(st);
          timer = setTimeout(
            () => useGameStore.getState().endTurn(),
            ENDTURN_MS,
          );
        }, ACTION_MS);
      }
    };

    // 初期状態も評価し、以降の変化を購読
    handle();
    const unsub = useGameStore.subscribe(handle);

    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, []);
}

/**
 * CPU の移動先選択：目的地に最も近づく移動先を優先し、
 * 同着なら未所有の都市を優先、それでも決まらなければランダム。
 */
function pickDestination(
  s: ReturnType<typeof useGameStore.getState>,
): string | null {
  const dests = s.options.map((o) => o.dest);
  if (dests.length === 0) return null;

  let pool = dests;
  if (s.destination) {
    const dist = new Map(
      dests.map((d) => [d, shortestDistance(d, s.destination!)]),
    );
    const minDist = Math.min(...dist.values());
    pool = dests.filter((d) => dist.get(d) === minDist);
  }

  const unowned = pool.filter((d) => !s.branches[d]);
  const finalPool = unowned.length > 0 ? unowned : pool;
  return finalPool[Math.floor(Math.random() * finalPool.length)];
}

/** CPU が確保しておきたい最低現金（これを下回る支出は原則しない）。 */
const CASH_RESERVE = 500_000;

/**
 * CPU の到着後行動（簡易戦略）：
 *   1. 収益力の高い（Lv2 以上）他人支店が買えるなら買収する
 *   2. 未所有の都市なら支店を設立する（目的地に近い高価値マスは準備金を無視）
 *   3. 自支店なら現金に余裕（強化費 2 倍超）があれば強化する
 *   4. 借金がなく現金に余裕（育成費 3 倍超）があれば地域育成する
 * いずれも準備金（CASH_RESERVE）を割る支出は避ける。借金中は裁量的な育成をしない。
 */
function decideAction(s: ReturnType<typeof useGameStore.getState>): void {
  const me = s.players[s.currentPlayerIndex];
  const a = s.actionAt(me.id);
  const cash = me.cash;
  const inDebt = me.debt > 0;
  const onDestination = me.position === s.destination;
  const branch = s.branches[me.position];

  // 1. 敵支店の買収：レベル 2 以上（収益リッチ）で、買収後も準備金が残るとき
  if (
    a.canAcquire &&
    branch &&
    branch.level >= 2 &&
    cash - a.acquireCost >= CASH_RESERVE
  ) {
    s.acquireBranch();
    return;
  }

  // 2. 支店設立：未所有の都市。目的地マスなら準備金を割ってでも押さえる
  if (a.canBuild && (onDestination || cash - a.buildCost >= CASH_RESERVE)) {
    s.buildBranch();
    return;
  }

  // 3. 支店強化：現金が強化費の 2 倍を超えるとき（少しの乱数で見送りも）
  if (a.canUpgrade && cash > a.upgradeCost * 2 && Math.random() < 0.7) {
    s.upgradeBranch();
    return;
  }

  // 4. 地域育成：借金がなく、現金が育成費の 3 倍を超えるとき
  if (
    !inDebt &&
    a.canDevelop &&
    cash > a.developCost * 3 &&
    Math.random() < 0.5
  ) {
    s.developCity();
  }
}
