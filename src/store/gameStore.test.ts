import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  useGameStore,
  MAX_TURN,
  START_CASH,
  BILL_MARKUP,
  CREDIT_MARKUP,
  HELP_RETURN,
  SETTLEMENT_MONTHS,
  victoryAssetsOf,
} from './gameStore';
import {
  CAPITAL_FLOOR,
  DEVELOP_BONUS,
  economyMultiplier,
  valuationMultiplier,
} from '@/game/finance';
import { REVIVE_CASH, SAAS_FEE } from '@/game/domino';
import { rng } from '@/game/rng';
import { WHOLESALER } from '@/game/types';
import { BRANCH_SPECS, branchValue } from '@/game/branchSpec';
import { EVENT_DECK } from '@/game/eventCards';
import { arrivalBonus } from '@/game/destination';
import { CITIES, NODES } from '@/game/mapData';
import { HAND_MAX, type HandCardId } from '@/game/handCards';
import { CITY_TYPE_INFO } from '@/game/cityType';

/** osaka は都市タイプ urban（収益倍率）。テストの期待値計算に使う。 */
const OSAKA_MULT = CITY_TYPE_INFO.urban.revenueMult;

/** 拠点の時価（urban・普通景気）＝簿価 × 評価掛目 70%。 */
const marketValue = (level: 1 | 2 | 3 | 4 | 5, economy: 1 | 3 | 5 = 3) =>
  Math.round(branchValue(level) * 0.7 * valuationMultiplier(economy));

const s = () => useGameStore.getState();

/** 店も線もない、まっさらな盤面で始める（決まった配置を各テストが置く）。 */
function fresh(): void {
  s().reset();
  useGameStore.setState({
    branches: {},
    lines: [],
    credits: [],
    players: s().players.map((p) => ({ ...p, cards: [] })),
  });
}

/** move フェーズで残り歩数ぶんの経路をキューし、全歩を確定させて到着させる。 */
function moveAll(): string {
  const st = s();
  const opt = st.reachableNow()[0];
  st.moveAlongPath(opt.path.slice(1));
  while (s().pendingSteps.length > 0) s().commitStep();
  return opt.dest;
}

/**
 * 1 年目 3 月の最後の手番を終えて決算を迎える。p1 の行を返す。
 */
function settleP1() {
  useGameStore.setState({ phase: 'action', turn: 12, currentPlayerIndex: 3 });
  s().endTurn();
  expect(s().phase).toBe('closing'); // 3 月は締め日 → 決算の順
  s().closeClosing();
  expect(s().phase).toBe('settlement');
  return s().settlement!.rows.find((r) => r.playerId === 'p1')!;
}

/** 他社拠点への 1 歩到着を直接注入する（経路はマップ依存のため）。 */
function injectArrivalAt(dest: string, from = 'osaka'): void {
  useGameStore.setState({
    phase: 'move',
    dice: 1,
    stepsRemaining: 1,
    movePath: [from],
    pendingSteps: [dest],
  });
}

describe('gameStore — ループ基本', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  it('初期状態：4人・人間先攻・全員同じ駅（tokyo）開始', () => {
    expect(s().players).toHaveLength(4);
    expect(s().players[0].isCpu).toBe(false);
    for (const p of s().players) expect(p.position).toBe('tokyo');
    expect(s().turn).toBe(1);
    expect(s().phase).toBe('roll');
    expect(s().destination).not.toBeNull();
  });

  it('startGame で started が true になる', () => {
    useGameStore.setState({ started: false });
    s().startGame();
    expect(s().started).toBe(true);
  });

  it('rollDice は出目を残り歩数にして move へ', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0.5); // 出目 4
    s().rollDice();
    expect(s().dice).toBe(4);
    expect(s().phase).toBe('move');
    expect(s().stepsRemaining).toBe(4);
    expect(s().reachableNow().length).toBeGreaterThan(0);
  });

  it('moveAlongPath + commitStep で現在地更新 → action フェーズ', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0.5); // 出目 4 / イベント非発生
    s().rollDice();
    const dest = moveAll();
    expect(s().players[0].position).toBe(dest);
    expect(s().stepsRemaining).toBe(0);
    expect(s().phase).toBe('action');
  });

  it('endTurn は次プレイヤーへ（4人なので turn は据え置き）', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0.5); // イベント非発生
    s().rollDice();
    moveAll();
    s().endTurn();
    expect(s().currentPlayerIndex).toBe(1);
    expect(s().turn).toBe(1);
    expect(s().phase).toBe('roll');
  });
});

describe('gameStore — 1マスずつの移動操作', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  it('moveStep は隣接駅以外や出目超過を受け付けない', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0); // 出目 1
    s().rollDice();
    const next = s().reachableNow()[0].path[1];
    const far = CITIES.find(
      (c) =>
        c.id !== 'tokyo' &&
        !s()
          .reachableNow()
          .some((o) => o.dest === c.id),
    )!;
    s().moveStep(far.id); // 隣接していないので拒否
    expect(s().pendingSteps).toHaveLength(0);
    s().moveStep(next);
    expect(s().pendingSteps).toEqual([next]);
    s().moveStep(next); // 出目 1 を使い切ったので、これ以上は積めない
    expect(s().pendingSteps).toEqual([next]);
  });

  it('stepBack で 1 マス戻れる（同一ターン内のみ）', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0.5); // 出目 4
    s().rollDice();
    const next = s().reachableNow()[0].path[1];
    s().moveStep(next);
    s().commitStep();
    expect(s().players[0].position).toBe(next);
    expect(s().stepsRemaining).toBe(3);

    s().stepBack();
    expect(s().players[0].position).toBe('tokyo');
    expect(s().stepsRemaining).toBe(4);

    // まだ動いていなければ戻れない
    s().stepBack();
    expect(s().players[0].position).toBe('tokyo');
    expect(s().stepsRemaining).toBe(4);
  });

  it('到着後（action フェーズ）は stepBack できない', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0.5);
    s().rollDice();
    const dest = moveAll();
    expect(s().phase).toBe('action');
    s().stepBack();
    expect(s().players[0].position).toBe(dest); // 変わらない
  });

  it('autoStep は目的地への最短経路の次の駅をキューする', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0.5); // 出目 4
    s().rollDice();
    s().autoStep();
    expect(s().pendingSteps).toHaveLength(1);
  });

  it('highlightOn / setFastForward はトグルできる', () => {
    expect(s().highlightOn).toBe(true);
    s().setHighlightOn(false);
    expect(s().highlightOn).toBe(false);
    expect(s().fastForward).toBe(false);
    s().setFastForward(true);
    expect(s().fastForward).toBe(true);
  });
});

describe('gameStore — 支店経済', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  it('未所有都市に支店を設立すると現金が減り所有権が付く', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0.5); // 出目 4 / イベント非発生
    const cashBefore = s().players[0].cash;
    s().rollDice();
    const dest = moveAll();
    // 設立費は都市タイプ補正（過疎地域は割引）を受けるため、実費を捕捉する
    const buildCost = s().actionAt('p1').buildCost;
    s().buildBranch();
    expect(s().branches[dest]).toEqual({ ownerId: 'p1', level: 1 });
    expect(s().players[0].cash).toBe(cashBefore - buildCost);
  });

  it('自分の支店は強化でき、レベルが上がる', () => {
    vi.spyOn(rng, 'at').mockReturnValue(0.5); // イベント非発生
    s().rollDice();
    const dest = moveAll();
    s().buildBranch();
    const cash1 = s().players[0].cash;
    s().upgradeBranch();
    expect(s().branches[dest].level).toBe(2);
    expect(s().players[0].cash).toBe(cash1 - BRANCH_SPECS[2].cost);
  });

  it('他社の駅では支払い方を選ぶ：現金ならその場で払う', () => {
    // 経路はマップ依存なので、移動キューを直接注入して手数料ロジックを検証する。
    fresh();
    useGameStore.setState({ branches: { tokyo: { ownerId: 'p2', level: 2 } } });
    injectArrivalAt('tokyo');
    const p1Before = s().players[0].cash;
    const p2Before = s().players[1].cash;
    const fee = BRANCH_SPECS[2].fee;

    s().commitStep(); // p1（現在の手番）が tokyo に到着
    expect(s().phase).toBe('pay');
    s().payBill('cash');

    expect(s().players[0].cash).toBe(p1Before - fee);
    expect(s().players[1].cash).toBe(p2Before + fee);
    expect(s().payableOf('p1')).toBe(0);
    expect(s().phase).toBe('action');
  });

  it('掛けなら、いまは払わず次の締め日が期日の買掛金になる', () => {
    useGameStore.setState({
      turn: 4,
      branches: { tokyo: { ownerId: 'p2', level: 2 } },
    });
    injectArrivalAt('tokyo');
    const before = s().players[0].cash;
    s().commitStep();
    s().payBill('credit');
    expect(s().players[0].cash).toBe(before);
    expect(s().credits).toMatchObject([
      {
        supplierId: 'p2',
        buyerId: 'p1',
        amount: Math.round(BRANCH_SPECS[2].fee * CREDIT_MARKUP),
        dueTurn: 6,
      },
    ]);
  });

  it('現金が足りないときは、現金払いを選べない', () => {
    useGameStore.setState({
      branches: { tokyo: { ownerId: 'p2', level: 4 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: 100_000 } : p,
      ),
    });
    injectArrivalAt('tokyo');
    s().commitStep();
    s().payBill('cash');
    expect(s().phase).toBe('pay');
    expect(s().players[0].cash).toBe(100_000);
  });

  it('拠点収益は 3 月の決算でまとめて入る（ふだんの endTurn では入らない）', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p1', level: 3 } },
    });
    const before = s().players[0].cash;
    s().endTurn();
    expect(s().players[0].cash).toBe(before);

    const revenue = Math.round(
      Math.round(BRANCH_SPECS[3].revenue * OSAKA_MULT) * SETTLEMENT_MONTHS,
    );
    expect(settleP1().revenue).toBe(revenue);
    expect(s().players[0].cash).toBe(before + revenue);
  });

  it('総資産 = 現金 + 拠点時価 + 売掛金 − 買掛金（時価は簿価の70%）', () => {
    fresh();
    useGameStore.setState({
      branches: { osaka: { ownerId: 'p1', level: 1 } },
    });
    // 総資産 = 初期現金 + 拠点時価（Lv1・普通景気）
    expect(s().totalAssets('p1')).toBe(START_CASH + marketValue(1));
  });

  it('拠点の時価は景気で変動する（好況で高く・不況で安く）', () => {
    fresh();
    useGameStore.setState({
      branches: { osaka: { ownerId: 'p1', level: 2 } },
      economy: 5,
    });
    expect(s().branchMarketValue('osaka')).toBe(marketValue(2, 5));
    useGameStore.setState({ economy: 1 });
    expect(s().branchMarketValue('osaka')).toBe(marketValue(2, 1));
  });

  it('sellBranch：自社拠点を時価で売却して現金化できる', () => {
    fresh();
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p1', level: 2 } },
    });
    const before = s().players[0].cash;
    s().sellBranch('osaka');
    expect(s().branches.osaka).toBeUndefined();
    expect(s().players[0].cash).toBe(before + marketValue(2));
  });

  it('sellBranch：他人の拠点は売却できない', () => {
    fresh();
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p2', level: 2 } },
    });
    s().sellBranch('osaka');
    expect(s().branches.osaka).toBeTruthy();
  });
});

describe('gameStore — 拠点買収（M&A）', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  /** 買収額 = 時価（marketValue）× プレミアム 1.3 倍。 */
  const acquireCost = (level: 1 | 2 | 3 | 4 | 5, economy: 1 | 3 | 5 = 3) =>
    Math.round(marketValue(level, economy) * 1.3);

  it('actionAt：他社拠点に立つと canAcquire / acquireCost が入る', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p2', level: 3 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'osaka', cash: 100_000_000 } : p,
      ),
    });
    const a = s().actionAt('p1');
    expect(a.canAcquire).toBe(true);
    expect(a.acquireCost).toBe(acquireCost(3));
  });

  it('acquireBranch：買い手は現金を払い、売り手に全額入り、所有権が同レベルで移る', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p2', level: 3 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'osaka', cash: 100_000_000 } : p,
      ),
    });
    const price = s().actionAt('p1').acquireCost;
    const buyerBefore = s().players[0].cash;
    const sellerBefore = s().players[1].cash;

    s().acquireBranch();

    expect(s().branches.osaka).toEqual({ ownerId: 'p1', level: 3 });
    expect(s().players[0].cash).toBe(buyerBefore - price);
    expect(s().players[1].cash).toBe(sellerBefore + price);
  });

  it('acquireBranch：自分の拠点は買収できない', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p1', level: 3 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'osaka', cash: 100_000_000 } : p,
      ),
    });
    s().acquireBranch();
    expect(s().branches.osaka).toEqual({ ownerId: 'p1', level: 3 });
  });

  it('acquireBranch：現金が足りなければ買収できない', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p2', level: 3 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'osaka', cash: 1_000 } : p,
      ),
    });
    expect(s().actionAt('p1').canAcquire).toBe(false);
    s().acquireBranch();
    expect(s().branches.osaka).toEqual({ ownerId: 'p2', level: 3 });
    expect(s().players[0].cash).toBe(1_000);
  });

  it('acquireBranch：倒産済みプレイヤーの拠点は買収対象にならない（倒産で拠点は失われるため通常は存在しないが、念のためガード）', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p2', level: 3 } },
      players: s().players.map((p) => {
        if (p.id === 'p1')
          return { ...p, position: 'osaka', cash: 100_000_000 };
        if (p.id === 'p2') return { ...p, bankrupt: true };
        return p;
      }),
    });
    expect(s().actionAt('p1').canAcquire).toBe(false);
    s().acquireBranch();
    expect(s().branches.osaka).toEqual({ ownerId: 'p2', level: 3 });
  });

  it('acquireBranch：拠点のない土地では何もしない', () => {
    useGameStore.setState({
      phase: 'action',
      branches: {},
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'osaka', cash: 100_000_000 } : p,
      ),
    });
    s().acquireBranch();
    expect(s().branches.osaka).toBeUndefined();
  });
});

describe('gameStore — 目的地レース', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  it('reset で目的地が設定される', () => {
    expect(s().destination).not.toBeNull();
  });

  it('目的地に一番乗りすると到着ボーナスを獲得し、次の目的地が抽選される', () => {
    const dest = s().destination!;
    const turn = s().turn;
    injectArrivalAt(dest);
    const before = s().players[0].cash;
    vi.spyOn(rng, 'at').mockReturnValue(0); // イベント判定より先に到着処理
    s().commitStep();
    expect(s().players[0].cash).toBe(before + arrivalBonus(turn));
    expect(s().destination).not.toBe(dest); // 次の目的地に更新
    // 到着演出を閉じると行動フェーズへ（到着マスではイベントを引かない）
    expect(s().phase).toBe('arrival');
    s().closeArrival();
    expect(s().phase).toBe('action');
  });
});

describe('gameStore — 勝敗', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  it('途中達成の総資産に届くと即ゲーム終了・勝者確定', () => {
    fresh();
    useGameStore.setState({
      phase: 'action',
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: victoryAssetsOf(MAX_TURN) } : p,
      ),
    });
    s().endTurn();
    expect(s().phase).toBe('gameover');
    expect(s().winnerId).toBe('p1');
  });

  it('最終ターン経過で総資産最大が勝者', () => {
    fresh();
    useGameStore.setState({
      phase: 'action',
      turn: MAX_TURN,
      currentPlayerIndex: 3,
      players: s().players.map((p) =>
        p.id === 'p3' ? { ...p, cash: 99_000_000 } : p,
      ),
    });
    s().endTurn();
    s().closeClosing();
    expect(s().phase).toBe('settlement'); // 最後の決算を発表してから
    s().closeSettlement();
    expect(s().phase).toBe('gameover');
    expect(s().winnerId).toBe('p3');
  });
});

describe('gameStore — 景気・地域育成', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  it('景気倍率：不況0.7 / 普通1.0 / 好況1.3', () => {
    expect(economyMultiplier(1)).toBe(0.7);
    expect(economyMultiplier(2)).toBe(0.7);
    expect(economyMultiplier(3)).toBe(1.0);
    expect(economyMultiplier(4)).toBe(1.3);
    expect(economyMultiplier(5)).toBe(1.3);
  });

  it('好況だと決算の売上が +30%', () => {
    useGameStore.setState({
      economy: 4,
      branches: { osaka: { ownerId: 'p1', level: 3 } },
    });
    expect(settleP1().revenue).toBe(
      Math.round(BRANCH_SPECS[3].revenue * OSAKA_MULT * 1.3) *
        SETTLEMENT_MONTHS,
    );
  });

  it('地域育成の段数だけ収益がブーストされる', () => {
    useGameStore.setState({
      economy: 3,
      branches: { osaka: { ownerId: 'p1', level: 2 } },
      develop: { osaka: 2 },
    });
    expect(settleP1().revenue).toBe(
      Math.round(
        BRANCH_SPECS[2].revenue * OSAKA_MULT * (1 + 2 * DEVELOP_BONUS),
      ) * SETTLEMENT_MONTHS,
    );
  });

  it('developCity：自支店のある都市で費用（拠点収益に連動）を払い段数+1', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { tokyo: { ownerId: 'p1', level: 1 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'tokyo' } : p,
      ),
    });
    const before = s().players[0].cash;
    const cost = s().actionAt('p1').developCost;
    expect(cost).toBe(Math.round(BRANCH_SPECS[1].revenue * 2.5));
    s().developCity();
    expect(s().develop.tokyo).toBe(1);
    expect(s().players[0].cash).toBe(before - cost);
  });

  it('developCity：他人/未所有の都市では不可', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { tokyo: { ownerId: 'p2', level: 1 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'tokyo' } : p,
      ),
    });
    s().developCity();
    expect(s().develop.tokyo).toBeUndefined();
  });
});

describe('gameStore — イベントカード', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  const cardOf = (id: string) => EVENT_DECK.find((c) => c.id === id)!;

  it('到着時に確率でカードを引き event フェーズへ（取引マスは除く）', () => {
    useGameStore.setState({ destination: 'sapporo' });
    injectArrivalAt('kyoto');
    vi.spyOn(rng, 'at').mockReturnValue(0); // イベント発生 / 先頭カード
    s().commitStep();
    expect(s().phase).toBe('event');
    expect(s().activeCard).not.toBeNull();
  });

  it('取引マスではイベントを引かず action へ', () => {
    fresh();
    // 他人の支店へ移動キューを直接注入。乱数 0 でもイベントは引かれないこと。
    useGameStore.setState({ branches: { tokyo: { ownerId: 'p2', level: 2 } } });
    injectArrivalAt('tokyo');
    vi.spyOn(rng, 'at').mockReturnValue(0);
    s().commitStep();
    s().payBill('cash');
    expect(s().phase).toBe('action');
    expect(s().activeCard).toBeNull();
  });

  it('applyEventCard：cash カードで現金が増える', () => {
    useGameStore.setState({
      phase: 'event',
      activeCard: cardOf('new-client'), // 固定額 +150万
    });
    const before = s().players[0].cash;
    s().applyEventCard();
    expect(s().players[0].cash).toBe(before + 1_500_000);
    expect(s().phase).toBe('action');
    expect(s().activeCard).toBeNull();
  });

  it('applyEventCard：cashPct カードは純資産に比例（最小50万クランプ）', () => {
    // 純資産 5,000万 → 補助金 +8% = +400万
    useGameStore.setState({
      phase: 'event',
      activeCard: cardOf('local-grant'),
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: 50_000_000 } : p,
      ),
    });
    s().applyEventCard();
    expect(s().players[0].cash).toBe(50_000_000 + 4_000_000);

    // 純資産が小さいときは最小50万にクランプ
    fresh();
    useGameStore.setState({
      phase: 'event',
      activeCard: cardOf('local-grant'),
    });
    const before = s().players[0].cash;
    s().applyEventCard();
    expect(s().players[0].cash).toBe(before + 500_000);
  });

  it('applyEventCard：debtRelief カードで買掛金が半減する', () => {
    useGameStore.setState({
      phase: 'event',
      activeCard: cardOf('reschedule'),
      credits: [
        {
          id: 'x',
          supplierId: 'p2',
          buyerId: 'p1',
          amount: 1_000_000,
          dueTurn: 3,
        },
      ],
    });
    s().applyEventCard();
    expect(s().payableOf('p1')).toBe(500_000);
  });

  it('applyEventCard：economy カードで景気が変動する', () => {
    useGameStore.setState({
      phase: 'event',
      economy: 3,
      activeCard: cardOf('boj-cut'),
    });
    s().applyEventCard();
    expect(s().economy).toBe(4); // +1
  });

  it('applyEventCard：cityDevelop カードで該当タイプ都市の育成段数が上がる', () => {
    const urbanCity = CITIES.find((c) => c.type === 'urban')!;
    useGameStore.setState({ phase: 'event', activeCard: cardOf('inbound') });
    s().applyEventCard();
    // inbound = 都市の develop +1
    expect(s().develop[urbanCity.id]).toBe(1);
  });
});

describe('gameStore — 取引信用 / 連鎖倒産', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  it('買掛金は、期日の締め日に仕入先へ支払われる', () => {
    useGameStore.setState({
      phase: 'action',
      turn: 3,
      currentPlayerIndex: 3,
      credits: [
        {
          id: 'C1',
          supplierId: 'p2',
          buyerId: 'p1',
          amount: 1_000_000,
          dueTurn: 3,
        },
        {
          id: 'C2',
          supplierId: 'p2',
          buyerId: 'p1',
          amount: 700_000,
          dueTurn: 6,
        },
      ],
    });
    s().endTurn();
    expect(s().phase).toBe('closing');
    s().closeClosing();
    expect(s().players[0].cash).toBe(START_CASH - 1_000_000);
    expect(s().players[1].cash).toBe(START_CASH + 1_000_000);
    expect(s().credits.map((c) => c.id)).toEqual(['C2']); // 期日前は残る
    expect(s().turn).toBe(4);
  });

  it('締め日でない月は、そのまま次の月へ進む', () => {
    useGameStore.setState({ phase: 'action', turn: 4, currentPlayerIndex: 3 });
    s().endTurn();
    expect(s().turn).toBe(5);
    expect(s().closing).toBeNull();
  });

  it('買掛金は、期日の近い順に先に払える', () => {
    useGameStore.setState({
      phase: 'action',
      credits: [
        {
          id: 'C1',
          supplierId: 'p2',
          buyerId: 'p1',
          amount: 2_000_000,
          dueTurn: 6,
        },
        {
          id: 'C2',
          supplierId: 'p3',
          buyerId: 'p1',
          amount: 2_000_000,
          dueTurn: 3,
        },
      ],
    });
    s().prepayCredits();
    expect(s().players[0].cash).toBe(0);
    expect(s().players[2].cash).toBe(START_CASH + 2_000_000);
    expect(s().credits).toMatchObject([{ id: 'C1', amount: 1_000_000 }]);
  });

  it('払えない会社が倒産すると、代金をもらえない会社も連鎖して倒れる', () => {
    useGameStore.setState({
      phase: 'action',
      turn: 3,
      currentPlayerIndex: 3,
      players: s().players.map((p) => ({ ...p, cash: 0 })),
      credits: [
        {
          id: 'C1',
          supplierId: 'p2',
          buyerId: 'p1',
          amount: 10_000_000,
          dueTurn: 3,
        },
        {
          id: 'C2',
          supplierId: 'p3',
          buyerId: 'p2',
          amount: 9_000_000,
          dueTurn: 3,
        },
      ],
    });
    s().endTurn();
    expect(s().closing!.failures.map((f) => [f.playerId, f.by])).toEqual([
      ['p1', null],
      ['p2', 'p1'],
    ]);
    s().closeClosing();
    const [p1, p2, p3] = s().players;
    // 1 度目の倒産は再建できる
    expect(p1).toMatchObject({
      revived: true,
      bankrupt: false,
      cash: REVIVE_CASH,
    });
    expect(p2.revived).toBe(true);
    expect(p3.revived).toBe(false);
    expect(s().credits).toHaveLength(0);
    expect(s().dominoLog[0].failed).toEqual(['p1', 'p2']);
  });

  it('2 度目の倒産で脱落し、自分以外が全社脱落すると勝利する', () => {
    useGameStore.setState({
      phase: 'action',
      turn: 3,
      currentPlayerIndex: 3,
      players: s().players.map((p) => ({ ...p, cash: 0, revived: true })),
      credits: ['p2', 'p3', 'p4'].map((buyerId, i) => ({
        id: `C${i + 1}`,
        supplierId: 'p1',
        buyerId,
        amount: 50_000_000,
        dueTurn: 3,
      })),
    });
    s().endTurn();
    s().closeClosing();
    expect(s().players.map((p) => p.bankrupt)).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(s().phase).toBe('gameover');
    expect(s().winnerId).toBe('p1');
  });

  it('自己資本比率と格付け：無借金は AAA、過大な買掛金で低格付け', () => {
    useGameStore.setState({
      branches: { osaka: { ownerId: 'p1', level: 1 } },
      credits: [],
    });
    expect(s().capital('p1').rating).toBe('AAA');
    expect(s().capital('p1').ratio).toBeCloseTo(1, 5);

    // p1 に多額の買掛金を負わせると比率が下がる
    useGameStore.setState({
      credits: [
        {
          id: 'x',
          supplierId: 'p2',
          buyerId: 'p1',
          amount: 4_500_000,
          dueTurn: 3,
        },
      ],
    });
    expect(s().capital('p1').ratio).toBeLessThan(CAPITAL_FLOOR + 0.2);
  });
});

describe('gameStore — 経営投資（補助金 / SaaS / DX）', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  it('investDX：DX レベルが上がり、補助金で投資額の一部が戻る', () => {
    useGameStore.setState({
      phase: 'action',
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: 10_000_000 } : p,
      ),
    });
    const before = s().players[0].cash;
    const dxCost = s().actionAt('p1').dxCost;
    s().investDX();
    expect(s().players[0].dx).toBe(1);
    const after = s().players[0].cash;
    expect(after).toBeLessThan(before); // 投資して現金は減る
    expect(after).toBeGreaterThan(before - dxCost); // 補助金が一部戻る
  });

  it('DX 化で全拠点の売上が上乗せされる', () => {
    useGameStore.setState({
      economy: 3,
      branches: { osaka: { ownerId: 'p1', level: 3 } },
      players: s().players.map((p) => (p.id === 'p1' ? { ...p, dx: 2 } : p)),
    });
    const base =
      Math.round(BRANCH_SPECS[3].revenue * OSAKA_MULT) * SETTLEMENT_MONTHS;
    expect(settleP1().revenue).toBe(Math.round(base * 1.2));
  });

  it('SaaS：入るときに会費を払い、締め日ごとにもう一度払う', () => {
    useGameStore.setState({ phase: 'action' });
    s().toggleSaas();
    expect(s().players[0].saas).toBe(true);
    expect(s().players[0].cash).toBe(START_CASH - SAAS_FEE);
    expect(s().forecast().accounts[0].fixed).toBe(SAAS_FEE);
  });

  it('SaaS：売り手が加入中だと取引額が 1.25 倍になる', () => {
    useGameStore.setState({
      players: s().players.map((p) =>
        p.id === 'p2' ? { ...p, saas: true } : p,
      ),
      branches: { tokyo: { ownerId: 'p2', level: 2 } },
    });
    injectArrivalAt('tokyo');
    s().commitStep();
    expect(s().bill!.cash).toBe(Math.round(BRANCH_SPECS[2].fee * 1.25));
  });

  it('補助金：過疎地域への出店は投資額の一部が戻る', () => {
    const rural = CITIES.find((c) => c.type === 'rural');
    expect(rural).toBeTruthy();
    useGameStore.setState({
      phase: 'action',
      branches: {},
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: rural!.id, cash: 10_000_000 } : p,
      ),
    });
    const before = s().players[0].cash;
    const cost = s().actionAt('p1').buildCost;
    s().buildBranch();
    expect(s().branches[rural!.id]).toBeTruthy();
    // 出店費を払うが、地方創生補助金で一部戻るので純減は cost 未満
    expect(s().players[0].cash).toBeGreaterThan(before - cost);
  });
});

describe('gameStore — セーブ / ロード', () => {
  beforeEach(() => fresh());
  afterEach(() => {
    s().clearSavedGame();
    vi.restoreAllMocks();
  });

  it('saveGame → loadGame で局面を復元し roll から再開する', () => {
    useGameStore.setState({
      turn: 7,
      economy: 5,
      currentPlayerIndex: 2,
      branches: { osaka: { ownerId: 'p1', level: 3 } },
      develop: { osaka: 2 },
    });
    s().saveGame();

    s().reset(); // 一旦まっさら
    expect(s().turn).toBe(1);
    expect(s().branches.osaka).toBeUndefined();

    expect(s().loadGame()).toBe(true);
    expect(s().turn).toBe(7);
    expect(s().economy).toBe(5);
    expect(s().currentPlayerIndex).toBe(2);
    expect(s().branches.osaka).toEqual({ ownerId: 'p1', level: 3 });
    expect(s().develop.osaka).toBe(2);
    expect(s().phase).toBe('roll');
  });

  it('hasSavedGame / clearSavedGame', () => {
    s().saveGame();
    expect(s().hasSavedGame()).toBe(true);
    s().clearSavedGame();
    expect(s().hasSavedGame()).toBe(false);
    expect(s().loadGame()).toBe(false);
  });
});

describe('gameStore — マス・カード・アカジン', () => {
  beforeEach(() => fresh());
  afterEach(() => vi.restoreAllMocks());

  const squareOf = (kind: string) => NODES.find((n) => n.kind === kind)!.id;
  const giveCards = (...cards: HandCardId[]) =>
    useGameStore.setState({
      players: s().players.map((p) => (p.id === 'p1' ? { ...p, cards } : p)),
    });

  it('プラスマスで現金をもらうと、次の人の番になる', () => {
    injectArrivalAt(squareOf('plus'));
    s().commitStep();
    expect(s().phase).toBe('square');
    const sq = s().square!;
    if (sq.kind !== 'plus') throw new Error(sq.kind);
    expect(sq.amount).toBeGreaterThan(0);
    expect(s().players[0].cash).toBe(START_CASH); // 選ぶまでは変わらない
    s().chooseSquare(0);
    expect(s().players[0].cash).toBe(START_CASH + sq.amount);
    expect(s().phase).toBe('roll');
    expect(s().currentPlayerIndex).toBe(1);
  });

  it('マイナスマスで現金が足りなければ、不足分は借入になる（即倒産しない）', () => {
    useGameStore.setState({
      players: s().players.map((p) => (p.id === 'p1' ? { ...p, cash: 0 } : p)),
    });
    injectArrivalAt(squareOf('minus'));
    s().commitStep();
    const sq = s().square!;
    if (sq.kind !== 'minus') throw new Error(sq.kind);
    s().chooseSquare(0);
    expect(s().players[0]).toMatchObject({
      cash: 0,
      debt: sq.amount,
      bankrupt: false,
    });
  });

  it('マイナスマスを手形にすると、1.5 倍を次の締め日に払う', () => {
    injectArrivalAt(squareOf('minus'));
    s().commitStep();
    const sq = s().square!;
    if (sq.kind !== 'minus') throw new Error(sq.kind);
    s().chooseSquare(1);
    expect(s().players[0].cash).toBe(START_CASH);
    expect(s().credits).toMatchObject([
      {
        supplierId: WHOLESALER,
        buyerId: 'p1',
        amount: Math.round(sq.amount * BILL_MARKUP),
        dueTurn: 3,
      },
    ]);
  });

  it('カードマスは選んだ 1 枚がもらえ、手札がいっぱいなら換金される', () => {
    injectArrivalAt(squareOf('card'));
    s().commitStep();
    const sq = s().square!;
    if (sq.kind !== 'card') throw new Error(sq.kind);
    expect(new Set(sq.cards).size).toBe(sq.cards.length);
    s().chooseSquare(1);
    expect(s().players[0].cards).toEqual([sq.cards[1]]);

    fresh();
    giveCards(...Array<HandCardId>(HAND_MAX).fill('grant'));
    injectArrivalAt(squareOf('card'));
    s().commitStep();
    s().chooseSquare(0);
    expect(s().players[0].cards).toHaveLength(HAND_MAX);
    expect(s().players[0].cash).toBeGreaterThan(START_CASH);
  });

  it('駅以外のマスには出店できない', () => {
    const sq = squareOf('plus');
    useGameStore.setState({
      phase: 'action',
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: sq } : p,
      ),
    });
    expect(s().actionAt('p1').canBuild).toBe(false);
    s().buildBranch();
    expect(s().branches).toEqual({});
  });

  it('新幹線券でサイコロが 3 個になり、カードは 1 手番 1 枚まで', () => {
    giveCards('bullet', 'grant');
    expect(s().useCard(0)).toBe(true);
    expect(s().players[0].cards).toEqual(['grant']);
    expect(s().useCard(0)).toBe(false);
    s().rollDice();
    expect(s().diceFaces).toHaveLength(3);
    expect(s().stepsRemaining).toBe(s().diceFaces.reduce((a, b) => a + b, 0));
    expect(s().reachableNow().length).toBeGreaterThan(0);
  });

  it('ダイヤ改正券は指定した目が出る。効果がない状況ではカードが減らない', () => {
    giveCards('exact', 'talisman');
    expect(s().useCard(1)).toBe(false); // アカジンがついていない
    expect(s().players[0].cards).toHaveLength(2);
    expect(s().useCard(0, 5)).toBe(true);
    s().rollDice();
    expect(s().dice).toBe(5);
  });

  it('運休カードで、えらんだライバルが 1 回休みになる', () => {
    giveCards('strike');
    expect(s().useCard(0, 1)).toBe(true);
    expect(s().duel).toMatchObject({ to: ['p2'], outcome: 'hit' });
    useGameStore.setState({ phase: 'action' });
    s().endTurn();
    expect(s().currentPlayerIndex).toBe(2); // p2 を飛ばして p3
    expect(s().players[1].skip).toBe(0);
  });

  it('目的地到着で、一番遠い社長にアカジンがとりつく', () => {
    useGameStore.setState({
      destination: 'osaka',
      players: s().players.map((p) =>
        p.id === 'p3' ? { ...p, position: 'wakkanai' } : p,
      ),
    });
    injectArrivalAt('osaka', 'kyoto');
    s().commitStep();
    expect(s().akajin).toEqual({ holderId: 'p3', months: 0 });
    expect(s().arrival!.akajinTo).toBe('p3');
  });

  it('すれ違うとアカジンをなすりつける / 追い越すととりつかれる', () => {
    const others = (pos: string) =>
      s().players.map((p) =>
        p.id === 'p1' ? p : { ...p, position: p.id === 'p2' ? pos : 'naha' },
      );
    useGameStore.setState({
      destination: 'sapporo',
      players: others('kyoto'),
      akajin: { holderId: 'p1', months: 3 },
    });
    injectArrivalAt('kyoto');
    s().commitStep();
    expect(s().akajin).toEqual({ holderId: 'p2', months: 0 });

    fresh();
    useGameStore.setState({
      destination: 'sapporo',
      players: others('kyoto'),
      akajin: { holderId: 'p2', months: 3 },
    });
    injectArrivalAt('kyoto');
    s().commitStep();
    expect(s().akajin?.holderId).toBe('p1');
  });

  it('アカジンは手番の終わりに悪さをするが、現金はマイナスにならない', () => {
    useGameStore.setState({
      phase: 'action',
      akajin: { holderId: 'p1', months: 0 },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: 150_000 } : p,
      ),
    });
    vi.spyOn(rng, 'at').mockReturnValue(0.6);
    s().endTurn();
    expect(s().phase).toBe('mischief');
    expect(s().players[0].cash).toBe(0);
    expect(s().akajin!.months).toBe(1);
    s().closeMischief();
    expect(s().phase).toBe('roll');
    expect(s().currentPlayerIndex).toBe(1);
  });
});

describe('gameStore — 取引線', () => {
  beforeEach(() => fresh());

  const place = () =>
    useGameStore.setState({
      phase: 'action',
      branches: {
        osaka: { ownerId: 'p1', level: 2 },
        kyoto: { ownerId: 'p2', level: 2 },
      },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'osaka' } : p,
      ),
    });

  it('自分の店がある駅で、1 手番に 1 本だけ線を張れる', () => {
    place();
    expect(s().actionAt('p1').canLink).toBe(true);
    s().openLink();
    expect(s().phase).toBe('link');
    s().chooseLink(0, true);
    expect(s().phase).toBe('action'); // 駅では買い物を続けられる
    expect(s().lines).toMatchObject([{ credit: true }]);
    expect(s().actionAt('p1').canLink).toBe(false);
  });

  it('やめても、線は増えず行動に戻る', () => {
    place();
    s().openLink();
    s().chooseLink(null);
    expect(s().phase).toBe('action');
    expect(s().lines).toHaveLength(0);
  });

  it('線を切れるのは、その線の持ち主だけ', () => {
    place();
    useGameStore.setState({
      lines: [{ id: 'x', a: 'osaka', b: 'kyoto', credit: true }],
      currentPlayerIndex: 2,
    });
    s().cutLine('x');
    expect(s().lines).toHaveLength(1);
    useGameStore.setState({ currentPlayerIndex: 0 });
    s().cutLine('x');
    expect(s().lines).toHaveLength(0);
  });

  it('店を売ると、その店の線も消える', () => {
    place();
    useGameStore.setState({
      lines: [{ id: 'x', a: 'osaka', b: 'kyoto', credit: false }],
    });
    s().sellBranch('osaka');
    expect(s().lines).toHaveLength(0);
  });

  /** 締め月の自分の番のはじめに、取引先 p2 が払えない状況を作る。 */
  const trouble = () => {
    place();
    useGameStore.setState({
      turn: 3,
      phase: 'roll',
      lines: [{ id: 'x', a: 'osaka', b: 'kyoto', credit: true }],
      players: s().players.map((p) => ({
        ...p,
        cash: p.id === 'p2' ? 0 : 30_000_000,
      })),
      credits: [
        {
          id: 'C1',
          supplierId: WHOLESALER,
          buyerId: 'p2',
          amount: 20_000_000,
          dueTurn: 3,
        },
      ],
    });
    s().saveGame();
    s().loadGame(); // 手番のはじめからやり直す
  };

  it('締め月に取引先が倒れそうなら SOS が届き、助けると倒産を防げる', () => {
    trouble();
    expect(s().phase).toBe('sos');
    const { partnerId, need, back } = s().sos!;
    expect(partnerId).toBe('p2');
    expect(back).toBe(Math.round(need * HELP_RETURN));
    expect(
      s()
        .forecast()
        .failures.map((f) => f.playerId),
    ).toContain('p2');
    s().answerSos('help');
    expect(s().phase).toBe('roll');
    expect(s().forecast().failures).toHaveLength(0);
    s().clearSavedGame();
  });

  it('SOS で線を切れば、損をかぶらない', () => {
    trouble();
    const loss = () =>
      s()
        .forecast()
        .accounts.find((a) => a.playerId === 'p1')!.loss;
    expect(loss()).toBeGreaterThan(0);
    s().answerSos('cut');
    expect(loss()).toBe(0);
    s().clearSavedGame();
  });
});

describe('gameStore — 開始のしかた', () => {
  afterEach(() => s().startGame({ maxTurn: MAX_TURN, daily: undefined }));

  it('ふつうの勝負は、各社に店 2 つと現金の線 1 本', () => {
    s().startGame({ maxTurn: 36 });
    for (const p of s().players)
      expect(
        Object.values(s().branches).filter((b) => b.ownerId === p.id),
      ).toHaveLength(2);
    expect(s().lines).toHaveLength(4);
    expect(s().lines.some((l) => l.credit)).toBe(false);
  });

  it('1 年決戦は、全社が掛けの線でつながっている', () => {
    s().startGame({ maxTurn: 12 });
    expect(s().lines.filter((l) => l.credit)).toHaveLength(4);
    expect(s().players.every((p) => p.cards.length === 4)).toBe(true);
  });

  it('「きょうの決戦」は、同じ日付なら同じ盤面と同じ出目になる', () => {
    const play = (daily: string) => {
      s().startGame({ maxTurn: 12, daily });
      const { branches, destination, players } = s();
      s().rollDice();
      return JSON.stringify([
        branches,
        destination,
        players.map((p) => p.cards),
        s().dice,
      ]);
    };
    expect(play('2026-12-24')).toBe(play('2026-12-24'));
    expect(play('2026-12-24')).not.toBe(play('2026-12-25'));
  });
});

describe('gameStore — 抜け道をふさぐ', () => {
  beforeEach(() => fresh());
  afterEach(() => {
    s().clearSavedGame();
    vi.restoreAllMocks();
  });

  const at = (cityId: string, cash: number, saas = false) =>
    useGameStore.setState({
      phase: 'action',
      currentPlayerIndex: 0,
      economy: 5, // いちばん高く売れる好況
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash, saas, position: cityId } : p,
      ),
    });

  it('どの駅でも、建てて・育てて・大きくして売るのをくり返してもお金は増えない', () => {
    for (const c of CITIES) {
      fresh();
      at(c.id, 100_000_000, true);
      for (let i = 0; i < 3; i++) {
        const before = s().players[0].cash;
        s().buildBranch();
        s().developCity();
        s().developCity();
        s().upgradeBranch();
        s().upgradeBranch();
        s().sellBranch(c.id);
        expect(s().players[0].cash).toBeLessThan(before);
      }
      const before = s().players[0].cash;
      s().buildBranch();
      s().sellBranch(c.id);
      expect(s().players[0].cash).toBeLessThanOrEqual(before);
    }
  });

  it('カードを使ったあとのセーブは、使う前の持ち金とカードを残す', () => {
    // 1 周して p1 の番のはじめ（自動セーブの点）を作る
    useGameStore.setState({
      phase: 'action',
      currentPlayerIndex: 3,
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cards: ['grant', 'grant'] } : p,
      ),
    });
    s().endTurn();
    const cash = s().players[0].cash;
    expect(s().currentPlayerIndex).toBe(0);
    expect(s().useCard(0)).toBe(true);
    expect(s().players[0].cash).toBeGreaterThan(cash);
    s().saveGame();
    s().loadGame();
    expect(s().players[0].cash).toBe(cash);
    expect(s().players[0].cards).toEqual(['grant', 'grant']);
  });

  it('きょうの決戦は別の枠に残り、遊びかけのゲームを消さない', () => {
    s().saveGame();
    const seed = s().seed;
    s().startGame({ maxTurn: 12, daily: '2026-12-24' });
    s().saveGame();
    expect(s().hasSavedGame('2026-12-24')).toBe(true);
    expect(s().hasSavedGame('2026-12-25')).toBe(false);
    expect(s().loadGame()).toBe(true);
    expect(s().seed).toBe(seed);
    expect(s().loadGame('2026-12-24')).toBe(true);
    expect(s().config.daily).toBe('2026-12-24');
    s().startGame({ daily: undefined });
  });

  it('プラスマスで相手選びをやめると、元の二択に戻る', () => {
    useGameStore.setState({
      phase: 'square',
      square: { kind: 'plus', amount: 1_000_000, canLink: true },
      branches: {
        osaka: { ownerId: 'p1', level: 2 },
        kyoto: { ownerId: 'p2', level: 2 },
      },
    });
    s().chooseSquare(1);
    expect(s().phase).toBe('link');
    s().chooseLink(null);
    expect(s().phase).toBe('square');
    const cash = s().players[0].cash;
    s().chooseSquare(0);
    expect(s().players[0].cash).toBe(cash + 1_000_000);
  });

  it('リスケカードは借入をへらさない', () => {
    useGameStore.setState({
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, debt: 10_000_000, cards: ['reschedule'] } : p,
      ),
    });
    expect(s().useCard(0)).toBe(false);
    expect(s().players[0].debt).toBe(10_000_000);
  });

  it('決算の発表と最終結果で、総資産が同じになる', () => {
    useGameStore.setState({
      config: { ...s().config, maxTurn: 12 },
      branches: { osaka: { ownerId: 'p1', level: 4 } },
      economy: 4,
    });
    settleP1();
    for (const row of s().settlement!.rows)
      expect(row.assets).toBe(s().totalAssets(row.playerId));
  });
});
