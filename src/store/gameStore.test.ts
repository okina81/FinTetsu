import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useGameStore, MAX_TURN, economyMultiplier } from './gameStore';
import { BRANCH_SPECS, branchValue } from '@/game/branchSpec';
import { EVENT_DECK } from '@/game/eventCards';
import { CITIES } from '@/game/mapData';
import { storage } from '@/lib/persist';

const s = () => useGameStore.getState();

describe('gameStore — ループ基本', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('初期状態：4人・人間先攻・tokyo 開始', () => {
    expect(s().players).toHaveLength(4);
    expect(s().players[0].isCpu).toBe(false);
    expect(s().players[0].position).toBe('tokyo');
    expect(s().turn).toBe(1);
    expect(s().phase).toBe('roll');
  });

  it('startGame で started が true になる', () => {
    useGameStore.setState({ started: false });
    s().startGame();
    expect(s().started).toBe(true);
  });

  it('rollDice は出目と候補を出し select へ', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 出目 4
    s().rollDice();
    expect(s().dice).toBe(4);
    expect(s().phase).toBe('select');
    expect(s().options.length).toBeGreaterThan(0);
  });

  it('completeMove で現在地更新 → action フェーズ', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 出目 4 / イベント非発生
    s().rollDice();
    const dest = s().options[0].dest;
    s().chooseDestination(dest);
    s().completeMove();
    expect(s().players[0].position).toBe(dest);
    expect(s().phase).toBe('action');
  });

  it('endTurn は次プレイヤーへ（4人なので turn は据え置き）', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // イベント非発生
    s().rollDice();
    s().chooseDestination(s().options[0].dest);
    s().completeMove();
    s().endTurn();
    expect(s().currentPlayerIndex).toBe(1);
    expect(s().turn).toBe(1);
    expect(s().phase).toBe('roll');
  });
});

describe('gameStore — 支店経済', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('未所有都市に支店を設立すると現金が減り所有権が付く', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 出目 4 / イベント非発生
    const cashBefore = s().players[0].cash;
    s().rollDice();
    const dest = s().options[0].dest;
    s().chooseDestination(dest);
    s().completeMove();
    s().buildBranch();
    expect(s().branches[dest]).toEqual({ ownerId: 'p1', level: 1 });
    expect(s().players[0].cash).toBe(cashBefore - BRANCH_SPECS[1].cost);
  });

  it('自分の支店は強化でき、レベルが上がる', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // イベント非発生
    s().rollDice();
    const dest = s().options[0].dest;
    s().chooseDestination(dest);
    s().completeMove();
    s().buildBranch();
    const cash1 = s().players[0].cash;
    s().upgradeBranch();
    expect(s().branches[dest].level).toBe(2);
    expect(s().players[0].cash).toBe(cash1 - BRANCH_SPECS[2].cost);
  });

  it('他人の支店に止まると利用料が所有者へ移る', () => {
    // 経路はマップ依存なので、移動先を直接注入して手数料ロジックを検証する。
    s().reset();
    useGameStore.setState({
      phase: 'moving',
      branches: { tokyo: { ownerId: 'p2', level: 2 } },
      pendingMove: { dest: 'tokyo', path: ['osaka', 'tokyo'] },
    });
    const p1Before = s().players[0].cash;
    const p2Before = s().players[1].cash;
    const fee = BRANCH_SPECS[2].fee;

    s().completeMove(); // p1（現在の手番）が tokyo に到着 → 手数料

    expect(s().players[0].cash).toBe(p1Before - fee);
    expect(s().players[1].cash).toBe(p2Before + fee);
  });

  it('endTurn で自分の支店収益を回収する', () => {
    s().reset();
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p1', level: 3 } },
    });
    const before = s().players[0].cash;
    s().endTurn();
    expect(s().players[0].cash).toBe(before + BRANCH_SPECS[3].revenue);
  });

  it('総資産 = 現金 − 借入 + 支店評価額', () => {
    s().reset();
    useGameStore.setState({
      branches: { osaka: { ownerId: 'p1', level: 1 } },
    });
    // 評価額 Lv1 = 50万。現金は初期 300万。
    expect(s().totalAssets('p1')).toBe(3_000_000 + BRANCH_SPECS[1].cost);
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

  it('100ターン経過で総資産最大が勝者', () => {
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

  it('景気倍率：不況0.8 / 普通1.0 / 好況1.2', () => {
    expect(economyMultiplier(1)).toBe(0.8);
    expect(economyMultiplier(2)).toBe(0.8);
    expect(economyMultiplier(3)).toBe(1.0);
    expect(economyMultiplier(4)).toBe(1.2);
    expect(economyMultiplier(5)).toBe(1.2);
  });

  it('好況だと収益が +20%', () => {
    useGameStore.setState({
      phase: 'action',
      economy: 4,
      branches: { osaka: { ownerId: 'p1', level: 3 } },
    });
    const before = s().players[0].cash;
    s().endTurn();
    expect(s().players[0].cash).toBe(
      before + Math.round(BRANCH_SPECS[3].revenue * 1.2),
    );
  });

  it('地域育成の段数だけ収益がブーストされる', () => {
    useGameStore.setState({
      phase: 'action',
      economy: 3,
      branches: { osaka: { ownerId: 'p1', level: 2 } },
      develop: { osaka: 2 }, // +30%
    });
    const before = s().players[0].cash;
    s().endTurn();
    expect(s().players[0].cash).toBe(
      before + Math.round(BRANCH_SPECS[2].revenue * 1.3),
    );
  });

  it('developCity：自支店のある都市で費用を払い段数+1', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { tokyo: { ownerId: 'p1', level: 1 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'tokyo' } : p,
      ),
    });
    const before = s().players[0].cash;
    s().developCity();
    expect(s().develop.tokyo).toBe(1);
    expect(s().players[0].cash).toBe(before - 1_000_000);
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

  it('到着時に確率でカードを引き event フェーズへ（手数料マスは除く）', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // 出目1 / イベント発生 / 先頭カード
    s().rollDice();
    s().chooseDestination(s().options[0].dest);
    s().completeMove();
    expect(s().phase).toBe('event');
    expect(s().activeCard).not.toBeNull();
  });

  it('手数料マスではイベントを引かず action へ', () => {
    s().reset();
    // 他人の支店へ移動先を直接注入。乱数 0 でもイベントは引かれないこと。
    useGameStore.setState({
      phase: 'moving',
      branches: { tokyo: { ownerId: 'p2', level: 2 } },
      pendingMove: { dest: 'tokyo', path: ['osaka', 'tokyo'] },
    });
    vi.spyOn(Math, 'random').mockReturnValue(0);
    s().completeMove();
    expect(s().phase).toBe('action');
    expect(s().activeCard).toBeNull();
  });

  it('applyEventCard：cash カードで現金が増える', () => {
    useGameStore.setState({
      phase: 'event',
      activeCard: cardOf('local-grant'),
    });
    const before = s().players[0].cash;
    s().applyEventCard();
    expect(s().players[0].cash).toBe(before + 5_000_000);
    expect(s().phase).toBe('action');
    expect(s().activeCard).toBeNull();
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
    const tourismCity = CITIES.find((c) => c.type === 'tourism')!;
    useGameStore.setState({ phase: 'event', activeCard: cardOf('inbound') });
    s().applyEventCard();
    // inbound = 観光都市の develop +1
    expect(s().develop[tourismCity.id]).toBe(1);
  });
});

describe('gameStore — 目的地', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('初期状態でランダムな目的地が設定される', () => {
    expect(s().destination).not.toBeNull();
    expect(CITIES.some((c) => c.id === s().destination)).toBe(true);
    expect(s().destinationBonus).toBe(10_000_000);
  });

  it('目的地に到着するとボーナスを獲得し、新しい目的地に切り替わる（イベントは引かない）', () => {
    s().reset();
    const destCity = CITIES.find((c) => c.id !== 'osaka')!;
    useGameStore.setState({
      phase: 'moving',
      destination: destCity.id,
      pendingMove: { dest: destCity.id, path: ['osaka', destCity.id] },
    });
    const before = s().players[0].cash;

    s().completeMove();

    expect(s().players[0].cash).toBe(before + 10_000_000);
    expect(s().phase).toBe('action');
    expect(s().activeCard).toBeNull();
    expect(s().destination).not.toBe(destCity.id);
    expect(s().destination).not.toBeNull();
  });

  it('目的地の都市に他人の支店があれば、手数料とボーナスの両方が発生する', () => {
    s().reset();
    const destCity = CITIES.find((c) => c.id !== 'osaka')!;
    useGameStore.setState({
      phase: 'moving',
      destination: destCity.id,
      branches: { [destCity.id]: { ownerId: 'p2', level: 2 } },
      pendingMove: { dest: destCity.id, path: ['osaka', destCity.id] },
    });
    const p1Before = s().players[0].cash;
    const p2Before = s().players[1].cash;
    const fee = BRANCH_SPECS[2].fee;

    s().completeMove();

    expect(s().players[0].cash).toBe(p1Before - fee + 10_000_000);
    expect(s().players[1].cash).toBe(p2Before + fee);
    expect(s().phase).toBe('action');
  });
});

describe('gameStore — 借金', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('endTurn で現金がマイナスなら不足分が借入に振り替わる（現金は0）', () => {
    useGameStore.setState({
      phase: 'action',
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: -300_000, debt: 0 } : p,
      ),
    });
    s().endTurn();
    const p1 = s().players.find((p) => p.id === 'p1')!;
    // 支店なしなので収益 0。不足分 30万が借入に。
    expect(p1.cash).toBe(0);
    expect(p1.debt).toBe(300_000);
  });

  it('新ラウンドの頭で借入残高に利息（+10%）が付く', () => {
    // 最終プレイヤー(index3)の endTurn で nextIndex === 0 になる → 全員に利息
    useGameStore.setState({
      phase: 'action',
      currentPlayerIndex: 3,
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, debt: 1_000_000 } : p,
      ),
    });
    s().endTurn();
    const p1 = s().players.find((p) => p.id === 'p1')!;
    expect(p1.debt).toBe(1_100_000);
  });

  it('endTurn で借金があり現金があれば自動返済する', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { osaka: { ownerId: 'p1', level: 3 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, cash: 100_000, debt: 200_000 } : p,
      ),
    });
    const revenue = BRANCH_SPECS[3].revenue; // 25万（普通景気）
    s().endTurn();
    const p1 = s().players.find((p) => p.id === 'p1')!;
    // 現金 10万 + 収益 25万 = 35万。借入 20万を全額返済 → 現金 15万・借入 0。
    expect(p1.debt).toBe(0);
    expect(p1.cash).toBe(100_000 + revenue - 200_000);
  });

  it('総資産は借入を差し引く', () => {
    useGameStore.setState({
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, debt: 500_000 } : p,
      ),
    });
    expect(s().totalAssets('p1')).toBe(3_000_000 - 500_000);
  });
});

describe('gameStore — 支店買収', () => {
  beforeEach(() => s().reset());
  afterEach(() => vi.restoreAllMocks());

  it('他人の支店を買収すると所有権が移り、買収額が旧所有者へ移る', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { tokyo: { ownerId: 'p2', level: 2 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'tokyo', cash: 10_000_000 } : p,
      ),
    });
    const price = branchValue(2) * 2;
    const p1Before = s().players.find((p) => p.id === 'p1')!.cash;
    const p2Before = s().players.find((p) => p.id === 'p2')!.cash;

    s().acquireBranch();

    expect(s().branches.tokyo).toEqual({ ownerId: 'p1', level: 2 });
    expect(s().players.find((p) => p.id === 'p1')!.cash).toBe(p1Before - price);
    expect(s().players.find((p) => p.id === 'p2')!.cash).toBe(p2Before + price);
  });

  it('自分の支店は買収できない', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { tokyo: { ownerId: 'p1', level: 2 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'tokyo' } : p,
      ),
    });
    const before = s().players.find((p) => p.id === 'p1')!.cash;
    s().acquireBranch();
    expect(s().branches.tokyo).toEqual({ ownerId: 'p1', level: 2 });
    expect(s().players.find((p) => p.id === 'p1')!.cash).toBe(before);
  });

  it('現金不足では買収できない', () => {
    useGameStore.setState({
      phase: 'action',
      branches: { tokyo: { ownerId: 'p2', level: 3 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'tokyo', cash: 100_000 } : p,
      ),
    });
    s().acquireBranch();
    expect(s().branches.tokyo.ownerId).toBe('p2');
  });

  it('actionAt：他人の支店の上では canAcquire が立つ', () => {
    useGameStore.setState({
      branches: { tokyo: { ownerId: 'p2', level: 2 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'tokyo', cash: 10_000_000 } : p,
      ),
    });
    const a = s().actionAt('p1');
    expect(a.canAcquire).toBe(true);
    expect(a.acquireCost).toBe(branchValue(2) * 2);
    expect(a.canBuild).toBe(false);
  });

  it('actionAt：自分の支店/未所有では canAcquire は立たない', () => {
    useGameStore.setState({
      branches: { tokyo: { ownerId: 'p1', level: 2 } },
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, position: 'tokyo' } : p,
      ),
    });
    expect(s().actionAt('p1').canAcquire).toBe(false);
  });
});

describe('gameStore — セーブ / ロード', () => {
  beforeEach(() => s().reset());
  afterEach(() => {
    s().clearSavedGame();
    vi.restoreAllMocks();
  });

  it('saveGame → loadGame で局面を復元し roll から再開する（借入も保持）', () => {
    useGameStore.setState({
      turn: 7,
      economy: 5,
      currentPlayerIndex: 2,
      branches: { osaka: { ownerId: 'p1', level: 3 } },
      develop: { osaka: 2 },
      destination: 'fukuoka',
      destinationBonus: 10_000_000,
      players: s().players.map((p) =>
        p.id === 'p1' ? { ...p, debt: 750_000 } : p,
      ),
    });
    s().saveGame();

    s().reset(); // 一旦まっさら
    expect(s().turn).toBe(1);
    expect(s().branches.osaka).toBeUndefined();
    expect(s().players.find((p) => p.id === 'p1')!.debt).toBe(0);

    expect(s().loadGame()).toBe(true);
    expect(s().turn).toBe(7);
    expect(s().economy).toBe(5);
    expect(s().currentPlayerIndex).toBe(2);
    expect(s().branches.osaka).toEqual({ ownerId: 'p1', level: 3 });
    expect(s().develop.osaka).toBe(2);
    expect(s().destination).toBe('fukuoka');
    expect(s().destinationBonus).toBe(10_000_000);
    expect(s().players.find((p) => p.id === 'p1')!.debt).toBe(750_000);
    expect(s().phase).toBe('roll');
  });

  it('目的地なしの旧セーブデータを読み込んでもクラッシュせず目的地が補われる', () => {
    s().reset();
    useGameStore.setState({ turn: 3 });
    const rest = s();
    // 旧形式（destination / destinationBonus フィールドなし）を模したスナップショットを直接保存
    const legacySave = {
      turn: rest.turn,
      players: rest.players,
      currentPlayerIndex: rest.currentPlayerIndex,
      branches: rest.branches,
      economy: rest.economy,
      develop: rest.develop,
    };
    storage.setJSON('fintetsu:save', legacySave);

    expect(() => s().loadGame()).not.toThrow();
    expect(s().loadGame()).toBe(true);
    expect(s().destination).not.toBeNull();
    expect(typeof s().destinationBonus).toBe('number');
  });

  it('hasSavedGame / clearSavedGame', () => {
    s().saveGame();
    expect(s().hasSavedGame()).toBe(true);
    s().clearSavedGame();
    expect(s().hasSavedGame()).toBe(false);
    expect(s().loadGame()).toBe(false);
  });
});
