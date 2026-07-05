import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  useGameStore,
  MAX_TURN,
  START_CASH,
  CAPITAL_FLOOR,
  economyMultiplier,
  valuationMultiplier,
  DEVELOP_BONUS,
  CASH_SETTLE_RATIO,
  TRADE_CREDIT_RATE,
  REPAY_RESERVE,
} from './gameStore';
import { BRANCH_SPECS, branchValue } from '@/game/branchSpec';
import { EVENT_DECK } from '@/game/eventCards';
import { arrivalBonus } from '@/game/destination';
import { CITIES } from '@/game/mapData';
import { CITY_TYPE_INFO } from '@/game/cityType';

/** osaka は都市タイプ urban（収益倍率）。テストの期待値計算に使う。 */
const OSAKA_MULT = CITY_TYPE_INFO.urban.revenueMult;

/** 拠点の時価（urban・普通景気）＝簿価 × 評価掛目 70%。 */
const marketValue = (level: 1 | 2 | 3 | 4 | 5, economy: 1 | 3 | 5 = 3) =>
  Math.round(branchValue(level) * 0.7 * valuationMultiplier(economy));

const s = () => useGameStore.getState();

/** move フェーズで残り歩数ぶんの経路をキューし、全歩を確定させて到着させる。 */
function moveAll(): string {
  const st = s();
  const opt = st.reachableNow()[0];
  st.moveAlongPath(opt.path.slice(1));
  while (s().pendingSteps.length > 0) s().commitStep();
  return opt.dest;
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
  beforeEach(() => s().reset());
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
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 出目 4
    s().rollDice();
    expect(s().dice).toBe(4);
    expect(s().phase).toBe('move');
    expect(s().stepsRemaining).toBe(4);
    expect(s().reachableNow().length).toBeGreaterThan(0);
  });

  it('moveAlongPath + commitStep で現在地更新 → action フェーズ', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 出目 4 / イベント非発生
    s().rollDice();
    const dest = moveAll();
    expect(s().players[0].position).toBe(dest);
    expect(s().stepsRemaining).toBe(0);
    expect(s().phase).toBe('action');
  });

  it('endTurn は次プレイヤーへ（4人なので turn は据え置き）', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // イベント非発生
    s().rollDice();
    moveAll();
    s().endTurn();
    expect(s().currentPlayerIndex).toBe(1);
    expect(s().turn).toBe(1);
    expect(s().phase).toBe('roll');
  });
});

describe('gameStore — 1マスずつの移動操作', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('moveStep は隣接駅以外や出目超過を受け付けない', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // 出目 1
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
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 出目 4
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
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    s().rollDice();
    const dest = moveAll();
    expect(s().phase).toBe('action');
    s().stepBack();
    expect(s().players[0].position).toBe(dest); // 変わらない
  });

  it('autoStep は目的地への最短経路の次の駅をキューする', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 出目 4
    s().rollDice();
    s().autoStep();
    expect(s().pendingSteps).toHaveLength(1);
  });

  it('highlightOn / setFastForward はトグルできる', () => {
    expect(s().highlightOn).toBe(false);
    s().setHighlightOn(true);
    expect(s().highlightOn).toBe(true);
    expect(s().fastForward).toBe(false);
    s().setFastForward(true);
    expect(s().fastForward).toBe(true);
  });
});

describe('gameStore — 支店経済', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('未所有都市に支店を設立すると現金が減り所有権が付く', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 出目 4 / イベント非発生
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
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // イベント非発生
    s().rollDice();
    const dest = moveAll();
    s().buildBranch();
    const cash1 = s().players[0].cash;
    s().upgradeBranch();
    expect(s().branches[dest].level).toBe(2);
    expect(s().players[0].cash).toBe(cash1 - BRANCH_SPECS[2].cost);
  });

  it('他人の支店に止まると取引が発生：一部は即金・残りは掛け（買掛金）', () => {
    // 経路はマップ依存なので、移動キューを直接注入して手数料ロジックを検証する。
    s().reset();
    useGameStore.setState({ branches: { tokyo: { ownerId: 'p2', level: 2 } } });
    injectArrivalAt('tokyo');
    const p1Before = s().players[0].cash;
    const p2Before = s().players[1].cash;
    const fee = BRANCH_SPECS[2].fee;
    const cashPaid = Math.round(fee * CASH_SETTLE_RATIO);

    s().commitStep(); // p1（現在の手番）が tokyo に到着 → 取引

    expect(s().players[0].cash).toBe(p1Before - cashPaid);
    expect(s().players[1].cash).toBe(p2Before + cashPaid);
    expect(s().payableOf('p1')).toBe(fee - cashPaid); // 残りは買掛金
  });

  it('endTurn で自分の支店収益を回収する', () => {
    s().reset();
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p1', level: 3 } },
    });
    const before = s().players[0].cash;
    s().endTurn();
    expect(s().players[0].cash).toBe(
      before + Math.round(BRANCH_SPECS[3].revenue * OSAKA_MULT),
    );
  });

  it('総資産 = 現金 + 拠点時価 + 売掛金 − 買掛金（時価は簿価の70%）', () => {
    s().reset();
    useGameStore.setState({
      branches: { osaka: { ownerId: 'p1', level: 1 } },
    });
    // 総資産 = 初期現金 + 拠点時価（Lv1・普通景気）
    expect(s().totalAssets('p1')).toBe(START_CASH + marketValue(1));
  });

  it('拠点の時価は景気で変動する（好況で高く・不況で安く）', () => {
    s().reset();
    useGameStore.setState({
      branches: { osaka: { ownerId: 'p1', level: 2 } },
      economy: 5,
    });
    expect(s().branchMarketValue('osaka')).toBe(marketValue(2, 5));
    useGameStore.setState({ economy: 1 });
    expect(s().branchMarketValue('osaka')).toBe(marketValue(2, 1));
  });

  it('sellBranch：自社拠点を時価で売却して現金化できる', () => {
    s().reset();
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
    s().reset();
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p2', level: 2 } },
    });
    s().sellBranch('osaka');
    expect(s().branches.osaka).toBeTruthy();
  });
});

describe('gameStore — 拠点買収（M&A）', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  /** 買収額 = 時価（marketValue）× プレミアム 1.5 倍。 */
  const acquireCost = (level: 1 | 2 | 3 | 4 | 5, economy: 1 | 3 | 5 = 3) =>
    Math.round(marketValue(level, economy) * 1.5);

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
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('reset で目的地が設定される', () => {
    expect(s().destination).not.toBeNull();
  });

  it('目的地に一番乗りすると到着ボーナスを獲得し、次の目的地が抽選される', () => {
    const dest = s().destination!;
    const turn = s().turn;
    injectArrivalAt(dest);
    const before = s().players[0].cash;
    vi.spyOn(Math, 'random').mockReturnValue(0); // イベント判定より先に到着処理
    s().commitStep();
    expect(s().players[0].cash).toBe(before + arrivalBonus(turn));
    expect(s().destination).not.toBe(dest); // 次の目的地に更新
    expect(s().phase).toBe('action'); // 到着マスではイベントを引かない
  });
});

describe('gameStore — 勝敗', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('総資産1億円到達で即ゲーム終了・勝者確定', () => {
    s().reset();
    useGameStore.setState({
      phase: 'action',
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: 100_000_000 } : p,
      ),
    });
    s().endTurn();
    expect(s().phase).toBe('gameover');
    expect(s().winnerId).toBe('p1');
  });

  it('最終ターン経過で総資産最大が勝者', () => {
    s().reset();
    // 最終プレイヤーの endTurn で turn が 101 になる状況を作る
    useGameStore.setState({
      phase: 'action',
      turn: MAX_TURN,
      currentPlayerIndex: 3,
      players: s().players.map((p) =>
        p.id === 'p3' ? { ...p, cash: 99_000_000 } : p,
      ),
    });
    s().endTurn();
    expect(s().phase).toBe('gameover');
    expect(s().winnerId).toBe('p3');
  });
});

describe('gameStore — 景気・地域育成', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('景気倍率：不況0.7 / 普通1.0 / 好況1.3', () => {
    expect(economyMultiplier(1)).toBe(0.7);
    expect(economyMultiplier(2)).toBe(0.7);
    expect(economyMultiplier(3)).toBe(1.0);
    expect(economyMultiplier(4)).toBe(1.3);
    expect(economyMultiplier(5)).toBe(1.3);
  });

  it('好況だと収益が +30%', () => {
    useGameStore.setState({
      phase: 'action',
      economy: 4,
      branches: { osaka: { ownerId: 'p1', level: 3 } },
    });
    const before = s().players[0].cash;
    s().endTurn();
    expect(s().players[0].cash).toBe(
      before + Math.round(BRANCH_SPECS[3].revenue * OSAKA_MULT * 1.3),
    );
  });

  it('地域育成の段数だけ収益がブーストされる', () => {
    useGameStore.setState({
      phase: 'action',
      economy: 3,
      branches: { osaka: { ownerId: 'p1', level: 2 } },
      develop: { osaka: 2 },
    });
    const before = s().players[0].cash;
    s().endTurn();
    expect(s().players[0].cash).toBe(
      before +
        Math.round(
          BRANCH_SPECS[2].revenue * OSAKA_MULT * (1 + 2 * DEVELOP_BONUS),
        ),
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
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  const cardOf = (id: string) => EVENT_DECK.find((c) => c.id === id)!;

  it('到着時に確率でカードを引き event フェーズへ（取引マスは除く）', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // 出目1 / イベント発生 / 先頭カード
    s().rollDice();
    moveAll();
    expect(s().phase).toBe('event');
    expect(s().activeCard).not.toBeNull();
  });

  it('取引マスではイベントを引かず action へ', () => {
    s().reset();
    // 他人の支店へ移動キューを直接注入。乱数 0 でもイベントは引かれないこと。
    useGameStore.setState({ branches: { tokyo: { ownerId: 'p2', level: 2 } } });
    injectArrivalAt('tokyo');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    s().commitStep();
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

    // 純資産が小さいときは最小50万にクランプ（初期現金500万 × 8% = 40万 → 50万）
    s().reset();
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
        { id: 'x', supplierId: 'p2', buyerId: 'p1', amount: 1_000_000 },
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
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('現金が足りず取引代金を払えないと不足分が買掛金になる', () => {
    // p1 は現金わずか + 高額拠点を保有（純資産は黒字＝倒産しない）。
    // 他社の Lv4 拠点（取引額 150万）で取引し、足りない分は掛け（買掛金）に。
    useGameStore.setState({
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: 100_000 } : p,
      ),
      branches: {
        tokyo: { ownerId: 'p2', level: 4 },
        osaka: { ownerId: 'p1', level: 4 }, // p1 のクッション資産
      },
    });
    injectArrivalAt('tokyo');

    s().commitStep();

    const p1 = s().players[0];
    expect(p1.bankrupt).toBe(false); // 拠点評価額があるので倒産しない
    expect(p1.cash).toBe(0); // 現金で払える分は払い 0 に
    expect(s().payableOf('p1')).toBeGreaterThan(0); // 買掛金が発生
    // 買掛金 = 取引額 150万 − 手持ち 10万 = 140万
    expect(s().payableOf('p1')).toBe(BRANCH_SPECS[4].fee - 100_000);
    // 売り手 p2 は同額の売掛金を持つ
    expect(s().totalAssets('p2')).toBeGreaterThan(0);
  });

  it('買掛金は endTurn で利息を払い、余剰現金から自動繰上返済される', () => {
    // バッファ（REPAY_RESERVE）を優に超える現金を持たせ、利息支払後も
    // 買掛金を全額繰り上げ返済できることを確認する。
    const startCash = REPAY_RESERVE + 3_000_000;
    useGameStore.setState({
      phase: 'action',
      branches: {},
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: startCash } : p,
      ),
      credits: [
        { id: 'x', supplierId: 'p2', buyerId: 'p1', amount: 1_000_000 },
      ],
    });
    const p2Before = s().players[1].cash;
    const interest = Math.round(1_000_000 * TRADE_CREDIT_RATE);
    s().endTurn();
    // 利息を払い、残る現金からバッファを除いた分で全額返済される
    expect(s().payableOf('p1')).toBe(0);
    expect(s().players[0].cash).toBe(startCash - interest - 1_000_000);
    expect(s().players[1].cash).toBe(p2Before + interest + 1_000_000);
  });

  it('債務超過の会社が倒産すると、売掛金を持つ取引先へ損失が連鎖する', () => {
    // p1→p2→p3 の取引信用チェーン（矢印は売り手→買い手）。
    // buyer の p1 が債務超過なら supplier の p2 も売掛金を失い連鎖倒産。
    useGameStore.setState({
      phase: 'action',
      currentPlayerIndex: 3, // 手番は無関係な p4
      branches: {},
      players: s().players.map((p) => ({ ...p, cash: 0 })),
      credits: [
        { id: 'a', supplierId: 'p2', buyerId: 'p1', amount: 10_000_000 },
        { id: 'b', supplierId: 'p3', buyerId: 'p2', amount: 9_000_000 },
      ],
    });

    s().endTurn();

    const byId = (id: string) => s().players.find((p) => p.id === id)!;
    expect(byId('p1').bankrupt).toBe(true); // 起点の債務超過
    expect(byId('p2').bankrupt).toBe(true); // 売掛金焦げ付きで連鎖倒産
    expect(byId('p3').bankrupt).toBe(false); // 損失は出すが生存
    expect(byId('p4').bankrupt).toBe(false);
    expect(s().credits).toHaveLength(0); // 倒産に絡む取引信用は消滅
  });

  it('自分以外が全社倒産すると最後の1社が勝利する', () => {
    useGameStore.setState({
      phase: 'action',
      currentPlayerIndex: 0,
      branches: {},
      // p2,p3,p4 が p1 への買掛金だけを抱えて債務超過（＝p1 の売掛金は焦げ付く）
      players: s().players.map((p) => ({ ...p, cash: 0 })),
      credits: [
        { id: 'a', supplierId: 'p1', buyerId: 'p2', amount: 5_000_000 },
        { id: 'b', supplierId: 'p1', buyerId: 'p3', amount: 5_000_000 },
        { id: 'c', supplierId: 'p1', buyerId: 'p4', amount: 5_000_000 },
      ],
    });

    s().endTurn();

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
        { id: 'x', supplierId: 'p2', buyerId: 'p1', amount: 4_500_000 },
      ],
    });
    expect(s().capital('p1').ratio).toBeLessThan(CAPITAL_FLOOR + 0.2);
  });
});

describe('gameStore — 経営投資（補助金 / SaaS / DX）', () => {
  beforeEach(() => s().reset());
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
      phase: 'action',
      economy: 3,
      branches: { osaka: { ownerId: 'p1', level: 3 } },
      players: s().players.map((p) => (p.id === 'p1' ? { ...p, dx: 2 } : p)),
    });
    const before = s().players[0].cash;
    s().endTurn();
    const baseRevenue = Math.round(BRANCH_SPECS[3].revenue * OSAKA_MULT);
    const gained = s().players[0].cash - before;
    expect(gained).toBeGreaterThan(baseRevenue); // DX 分だけ上乗せ
  });

  it('SaaS：加入中は毎ターン月額が引かれる', () => {
    useGameStore.setState({
      phase: 'action',
      branches: {},
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, saas: true } : p,
      ),
    });
    const before = s().players[0].cash;
    s().endTurn();
    // 月額 SAAS_FEE（20万）が引かれる
    expect(s().players[0].cash).toBe(before - 200_000);
  });

  it('SaaS：売り手が加入中だと取引額が上乗せ（マッチング）される', () => {
    useGameStore.setState({
      players: s().players.map((p) =>
        p.id === 'p2' ? { ...p, saas: true } : p,
      ),
      branches: { tokyo: { ownerId: 'p2', level: 2 } },
    });
    injectArrivalAt('tokyo');
    const p1Before = s().players[0].cash;
    const p2Before = s().players[1].cash;
    // マッチング上乗せ 1.25 倍・即金は CASH_SETTLE_RATIO 分
    const fee = Math.round(BRANCH_SPECS[2].fee * 1.25);
    const cashPaid = Math.round(fee * CASH_SETTLE_RATIO);
    s().commitStep();
    expect(s().players[0].cash).toBe(p1Before - cashPaid);
    expect(s().players[1].cash).toBe(p2Before + cashPaid);
    expect(s().payableOf('p1')).toBe(fee - cashPaid);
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
  beforeEach(() => s().reset());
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
