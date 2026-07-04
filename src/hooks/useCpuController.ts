import { useEffect } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { graphDistance, type MoveOption } from '@/game/pathfind';

/**
 * CPU プレイヤーの自動操作を駆動する。
 *
 * ストアを購読し、現在プレイヤーが CPU のときフェーズに応じて
 * 時間差で行動する（roll → move（経路をまとめてキュー）→ action → endTurn）。
 * 1 マスずつの移動アニメ自体は PieceLayer が担い commitStep を呼ぶため、
 * ここでは移動キュー消化中には介入しない。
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
      if (s.phase === 'move' && s.pendingSteps.length > 0) return; // アニメ中は介入しない
      handledKey = key;

      // ゲーム速度で思考時間を短縮
      const speed = useSettingsStore.getState().gameSpeed || 1;
      const ROLL_MS = BASE.roll / speed;
      const SELECT_MS = BASE.select / speed;
      const ACTION_MS = BASE.action / speed;
      const ENDTURN_MS = BASE.endTurn / speed;

      if (s.phase === 'roll') {
        timer = setTimeout(() => useGameStore.getState().rollDice(), ROLL_MS);
      } else if (s.phase === 'move') {
        timer = setTimeout(() => {
          const st = useGameStore.getState();
          if (st.phase !== 'move' || st.pendingSteps.length > 0) return;
          const opt = pickMove(st);
          if (opt) st.moveAlongPath(opt.path.slice(1));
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

type Store = ReturnType<typeof useGameStore.getState>;

/** 買掛金の利息などに備えて残す資金バッファ。 */
const CASH_RESERVE = 1_000_000;

/**
 * CPU の移動先選択（v0.5）：
 *   1. 目的地に到達できるなら一直線（到着ボーナス最優先）。
 *   2. それ以外は「目的地に近づく」候補を優先し、その中で
 *      他社拠点（取引額の支払い）をなるべく避け、未出店マスを好む。
 */
function pickMove(s: Store): MoveOption | null {
  const options = s.reachableNow();
  if (options.length === 0) return null;
  const me = s.players[s.currentPlayerIndex];
  const dest = s.destination;

  // 目的地にちょうど届くなら迷わない
  const direct = dest && options.find((o) => o.dest === dest);
  if (direct) return direct;

  let pool = options;
  if (dest) {
    // 目的地への距離が最小の候補群に絞る
    const scored = pool.map((o) => ({ o, dist: graphDistance(o.dest, dest) }));
    const min = Math.min(...scored.map((x) => x.dist));
    pool = scored.filter((x) => x.dist === min).map((x) => x.o);
  }
  // 他社拠点（支払い発生）はできれば避ける
  const safe = pool.filter((o) => {
    const b = s.branches[o.dest];
    return !b || b.ownerId === me.id;
  });
  if (safe.length > 0) pool = safe;
  // 未出店マス（出店チャンス）を好む
  const unowned = pool.filter((o) => !s.branches[o.dest]);
  if (unowned.length > 0) pool = unowned;
  return pool[Math.floor(Math.random() * pool.length)];
}

/** CPU が買収を検討する対象拠点レベルの下限（育った主力店舗以上のみ狙う）。 */
const ACQUIRE_MIN_LEVEL = 3;

/**
 * CPU の到着後行動（v0.5）：資金バッファを残しつつ、
 * 買収 → 出店 → 強化 → DX投資 → 地域育成の順で投資する。
 * 拠点網が育ったら経営支援SaaS に加入する（固定費に見合うため）。
 */
function decideAction(s: Store): void {
  const me = s.players[s.currentPlayerIndex];
  const a = s.actionAt(me.id);
  const myBranches = Object.values(s.branches).filter(
    (b) => b.ownerId === me.id,
  ).length;
  const afford = (cost: number) => me.cash - cost >= CASH_RESERVE;
  const here = s.branches[me.position];

  // 拠点が育つほど SaaS（マッチング上乗せ・利息軽減・補助金UP）の元が取れる
  if (!a.saas && myBranches >= 3 && me.cash > 3_000_000) {
    s.toggleSaas();
    return;
  }
  // 資金繰りが厳しいときは固定費を切る
  if (a.saas && me.cash < 1_000_000) {
    s.toggleSaas();
    return;
  }

  // 育った他社拠点は M&A で奪う（資金に余裕があり、確率判定を通れば）
  if (
    a.canAcquire &&
    here &&
    here.level >= ACQUIRE_MIN_LEVEL &&
    afford(a.acquireCost) &&
    Math.random() < 0.6
  ) {
    s.acquireBranch();
    return;
  }

  if (a.canBuild && afford(a.buildCost)) {
    s.buildBranch();
  } else if (a.canUpgrade && afford(a.upgradeCost) && Math.random() < 0.9) {
    s.upgradeBranch();
  } else if (
    a.canInvestDX &&
    myBranches >= 3 &&
    afford(a.dxCost) &&
    Math.random() < 0.7
  ) {
    s.investDX();
  } else if (a.canDevelop && afford(a.developCost) && Math.random() < 0.5) {
    s.developCity();
  }
}
