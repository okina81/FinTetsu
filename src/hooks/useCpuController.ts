import { useEffect } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { graphDistance, type MoveOption } from '@/game/pathfind';
import { CITY_BY_ID } from '@/game/mapData';
import {
  personaFor,
  EASY_RANDOM_MOVE_CHANCE,
  CPU_STYLE_ORDER,
  type CpuPersona,
} from '@/game/cpuPersona';

/**
 * CPU プレイヤーの自動操作を駆動する。
 *
 * ストアを購読し、現在プレイヤーが CPU のときフェーズに応じて
 * 時間差で行動する（roll → move（経路をまとめてキュー）→ action → endTurn）。
 * 1 マスずつの移動アニメ自体は PieceLayer が担い commitStep を呼ぶため、
 * ここでは移動キュー消化中には介入しない。
 *
 * 思考は「ペルソナ（経営スタイル）× 難易度」で駆動する。ロジックは
 * pickMove / decideAction にまとめ、balanceSim と共有する。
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

/**
 * 手番の CPU プレイヤーのペルソナを、席順 × 難易度から解決する。
 * p2 = 先頭スタイル（攻撃型）… という登場順で、config.difficulty を反映。
 */
function personaOf(s: Store): CpuPersona {
  const idx = s.currentPlayerIndex;
  // p1 は人間なので、CPU の席順は index-1（p2→0, p3→1, ...）。
  const styleIdx = Math.max(0, idx - 1) % CPU_STYLE_ORDER.length;
  return personaFor(CPU_STYLE_ORDER[styleIdx], s.config.difficulty);
}

/**
 * CPU の移動先選択（ペルソナ＋難易度駆動）：
 *   1. 目的地に到達できるなら一直線（到着ボーナス最優先）。
 *   2. それ以外は「目的地に近づく」候補を優先し、その中で
 *      他社拠点（取引額の支払い）をなるべく避け、未出店マスを好む。
 *   - easy   : 一定確率で候補をランダムに選ぶ（甘い判断）。
 *   - hard   : 目的地への最短を厳密に取り、回廊上の未出店マスに戦略出店。
 */
export function pickMove(s: Store): MoveOption | null {
  const options = s.reachableNow();
  if (options.length === 0) return null;
  const me = s.players[s.currentPlayerIndex];
  const dest = s.destination;
  const difficulty = s.config.difficulty;

  // 目的地にちょうど届くなら迷わない（easy でも到着ボーナスは逃さない）
  const direct = dest && options.find((o) => o.dest === dest);
  if (direct) return direct;

  // easy は一定確率で乱択（甘い動き）。ただし目的地直行は上で優先済み。
  if (difficulty === 'easy' && Math.random() < EASY_RANDOM_MOVE_CHANCE) {
    return options[Math.floor(Math.random() * options.length)];
  }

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

  // hard は同点候補の中でも、より人口の多い（＝収益余地の大きい）駅を選ぶ。
  if (difficulty === 'hard' && pool.length > 1) {
    return pool.reduce((best, o) =>
      cityWeight(o.dest) > cityWeight(best.dest) ? o : best,
    );
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

/** 駅の魅力度（hard の出店先評価）。人口・産業が大きいほど収益余地が大きい。 */
function cityWeight(cityId: string): number {
  const c = CITY_BY_ID[cityId];
  if (!c) return 0;
  return c.population + c.industryIndex;
}

/** CPU が買収を検討する対象拠点レベルの下限（育った主力店舗以上のみ狙う）。 */
const ACQUIRE_MIN_LEVEL = 3;

/**
 * CPU の到着後行動（ペルソナ＋難易度駆動）。
 * 資金バッファ（ペルソナの cashReserve）を残しつつ、
 * SaaS → 買収 → 出店 → 強化 → DX投資 → 地域育成 の順で投資する。
 *
 * 借入（金融テーマの核）：ペルソナの borrowAppetite に応じて、
 * 出店・M&A・DX の資金がわずかに足りないときに銀行から借りて踏み込む。
 * easy は borrowAppetite=0 なので借入を使わない。
 */
export function decideAction(s: Store): void {
  const me = s.players[s.currentPlayerIndex];
  const persona = personaOf(s);
  const a = s.actionAt(me.id);
  const myBranches = Object.values(s.branches).filter(
    (b) => b.ownerId === me.id,
  ).length;
  const reserve = persona.cashReserve;
  const afford = (cost: number) => me.cash - cost >= reserve;
  const here = s.branches[me.position];

  /**
   * 目標コストに現金が僅かに足りないとき、ペルソナの意欲に応じて借入で埋める。
   * 借入後に afford を満たせる見込みがあり、限度額の範囲内なら借りる。
   * 返り値は「借入を実行して手番を消費したか」。
   */
  const tryBorrowFor = (cost: number): boolean => {
    if (persona.borrowAppetite <= 0 || !a.canBorrow) return false;
    if (afford(cost)) return false; // 借りなくても足りる
    if (Math.random() > persona.borrowAppetite) return false;
    const need = cost + reserve - me.cash; // 追加で欲しい現金
    if (need <= 0) return false;
    const take = Math.min(a.borrowLimit, roundUpLoan(need));
    if (take <= 0) return false;
    s.borrow(take);
    return true;
  };

  // 攻めるペルソナ（借入意欲が高い）は、今すぐ現金で賄える投資機会がなく
  // 借入余力が大きいときに限り、先んじて借入してレバレッジを効かせる
  // （＝手元現金で投資できるうちは借りない。この手番の投資機会を借入で
  // 潰さないよう、実際に自己資金だけで afford できない場合のみ発動）。
  // 借金＋掛けが積み上がるほど、景気悪化・取引額の直撃で資金繰りが破綻しやすくなる。
  const investCosts = [
    a.canBuild ? a.buildCost : Infinity,
    a.canUpgrade ? a.upgradeCost : Infinity,
    a.canAcquire ? a.acquireCost : Infinity,
  ];
  const cheapestInvest = Math.min(...investCosts);
  const hasInvestChance = Number.isFinite(cheapestInvest);
  const canAffordAnyInvest = hasInvestChance && afford(cheapestInvest);
  if (
    persona.borrowAppetite >= 0.7 &&
    a.canBorrow &&
    a.borrowLimit >= 1_000_000 &&
    hasInvestChance &&
    !canAffordAnyInvest && // 自己資金だけでは投資機会に届かないときのみ借りる
    me.debt < grossOf(s, me.id) * 0.35 && // 過剰債務は避ける
    Math.random() < persona.borrowAppetite
  ) {
    // 限度額の一部（半分）を借りて手元資金を厚くし、この後の投資に回す。
    const take = roundUpLoan(a.borrowLimit * 0.5);
    if (take > 0) s.borrow(take);
    // return せずこの手番で投資判断に進む（借りた現金をそのまま投資に回す）。
  }

  // 拠点が育つほど SaaS（マッチング上乗せ・利息軽減・補助金UP）の元が取れる
  if (
    !a.saas &&
    myBranches >= persona.saasMinBranches &&
    me.cash > reserve + 2_000_000
  ) {
    s.toggleSaas();
    return;
  }
  // 資金繰りが厳しいときは固定費を切る
  if (a.saas && me.cash < reserve) {
    s.toggleSaas();
    return;
  }

  // 育った他社拠点は M&A で奪う（ペルソナの意欲判定を通れば。hard は借入も辞さない）
  if (
    a.canAcquire &&
    here &&
    here.level >= ACQUIRE_MIN_LEVEL &&
    Math.random() < persona.acquireChance
  ) {
    if (afford(a.acquireCost)) {
      s.acquireBranch();
      return;
    }
    if (tryBorrowFor(a.acquireCost)) return; // 借入で資金を作る
  }

  // 出店：資金が足りなければペルソナ次第で借入して踏み込む
  if (a.canBuild) {
    if (afford(a.buildCost)) {
      s.buildBranch();
      return;
    }
    if (tryBorrowFor(a.buildCost)) return;
  }

  // 攻めるペルソナ（借入意欲が高い）は、自社拠点があり借入余力があるなら
  // 借金してでも強化に踏み込む＝レバレッジ経営。掛け・借入が積み上がり、
  // 景気悪化や取引額の直撃で資金繰りが行き詰まれば連鎖倒産の火種になる。
  if (
    a.canUpgrade &&
    !afford(a.upgradeCost) &&
    persona.borrowAppetite >= 0.6 &&
    Math.random() < persona.upgradeChance
  ) {
    if (tryBorrowFor(a.upgradeCost)) return;
  }

  if (
    a.canUpgrade &&
    afford(a.upgradeCost) &&
    Math.random() < persona.upgradeChance
  ) {
    s.upgradeBranch();
  } else if (
    a.canInvestDX &&
    myBranches >= 3 &&
    afford(a.dxCost) &&
    Math.random() < persona.dxChance
  ) {
    s.investDX();
  } else if (
    a.canDevelop &&
    afford(a.developCost) &&
    Math.random() < persona.developChance
  ) {
    s.developCity();
  }
}

/** 10万円単位に切り上げる（借入は10万円単位）。 */
function roundUpLoan(yen: number): number {
  return Math.ceil(yen / 100_000) * 100_000;
}

/** プレイヤーの総資産（現金＋拠点＋売掛金）。借入余力の目安に使う。 */
function grossOf(s: Store, playerId: string): number {
  // totalAssets は純資産なので、debt/payable を足し戻して総資産に近似する。
  const p = s.players.find((x) => x.id === playerId);
  if (!p) return 0;
  return s.totalAssets(playerId) + s.payableOf(playerId) + p.debt;
}
