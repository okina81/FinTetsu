import { beforeEach, describe, expect, it } from 'vitest';
import { SELL_FROM, useGameStore, START_CASH } from '@/store/gameStore';
import { decideCard } from './cpu';
import { CPU_PERSONAS } from './cpuPersona';
import {
  HAND_CARDS,
  HAND_MAX,
  TARGET_CARDS,
  type HandCardId,
} from './handCards';
import { NODES, NODE_BY_ID } from './mapData';
import { neighborsOf } from './pathfind';
import { drawPrize, newsOf, sellPriceOf } from './squares';
import type { SquareKind } from './types';

const s = () => useGameStore.getState();
const patch = (id: string, f: object) =>
  useGameStore.setState({
    players: s().players.map((p) => (p.id === id ? { ...p, ...f } : p)),
  });
const give = (id: string, ...cards: HandCardId[]) => patch(id, { cards });
const p = (i: number) => s().players[i];

beforeEach(() => {
  s().reset();
  // 乱数の種を固定する（ライバルの判断のゆらぎで、まれに落ちないように）
  useGameStore.setState({ seed: 5, branches: {}, lines: [], credits: [] });
  for (const q of s().players) give(q.id);
});

/** 特別なマスに止まる。 */
function landOn(kind: SquareKind): string {
  const id = NODES.find((n) => n.kind === kind)!.id;
  useGameStore.setState({
    phase: 'move',
    dice: 1,
    stepsRemaining: 1,
    movePath: [neighborsOf(id)[0]],
    pendingSteps: [id],
  });
  s().commitStep();
  expect(s().square?.kind).toBe(kind);
  return id;
}

describe('カードの攻防', () => {
  it('請求書は、相手の次の締め日の支払いになる', () => {
    give('p1', 'claim');
    s().useCard(0, 1);
    expect(s().credits).toEqual([
      expect.objectContaining({ supplierId: 'p1', buyerId: 'p2', dueTurn: 3 }),
    ]);
  });

  it('TOB は時価を払って店を手に入れる（お金は増えも減りもしない）', () => {
    useGameStore.setState({ branches: { osaka: { ownerId: 'p2', level: 1 } } });
    give('p1', 'takeover');
    s().useCard(0, 1);
    expect(s().branches.osaka.ownerId).toBe('p1');
    expect(p(0).cash).toBeLessThan(START_CASH);
    expect(p(0).cash + p(1).cash).toBe(START_CASH * 2);
  });

  it('うわさは大きな店を 1 段だけ小さくし、小さな店には効かない', () => {
    useGameStore.setState({ branches: { osaka: { ownerId: 'p2', level: 3 } } });
    give('p1', 'rumor');
    s().useCard(0, 1);
    expect(s().branches.osaka.level).toBe(2);

    useGameStore.setState({
      cardUsed: false,
      branches: { osaka: { ownerId: 'p2', level: 1 } },
    });
    give('p1', 'rumor');
    expect(s().useCard(0, 1)).toBe(false);
    expect(p(0).cards).toEqual(['rumor']); // 使えなければ減らない
  });

  it('線切り・引き抜き・入れかえ・アカジン送り', () => {
    useGameStore.setState({
      branches: {
        osaka: { ownerId: 'p2', level: 1 },
        kyoto: { ownerId: 'p2', level: 1 },
      },
      lines: [{ id: 'k', a: 'osaka', b: 'kyoto', credit: false }],
    });
    const use = (id: HandCardId) => {
      useGameStore.setState({ cardUsed: false });
      give('p1', id);
      expect(s().useCard(0, 1)).toBe(true);
    };
    use('cutter');
    expect(s().lines).toEqual([]);

    give('p2', 'linear');
    use('steal');
    expect(p(0).cards).toEqual(['linear']);
    expect(p(1).cards).toEqual([]);

    patch('p1', { position: 'tokyo' });
    patch('p2', { position: 'osaka' });
    use('swap');
    expect([p(0).position, p(1).position]).toEqual(['osaka', 'tokyo']);

    use('invite');
    expect(s().akajin?.holderId).toBe('p2');
  });

  it('徐行にされると、次のサイコロは 1〜3 だけで、1 回で治る', () => {
    patch('p1', { slow: true });
    for (let seed = 1; seed <= 40; seed++) {
      useGameStore.setState({ seed, phase: 'roll' });
      patch('p1', { slow: true });
      s().rollDice();
      expect(s().dice).toBeLessThanOrEqual(3);
      expect(p(0).slow).toBe(false);
    }
  });

  it('警備員は攻撃を 1 回ふせいで、いなくなる', () => {
    give('p1', 'strike');
    give('p2', 'guard');
    s().useCard(0, 1);
    expect(s().duel?.outcome).toBe('guard');
    expect(p(1).skip).toBe(0);
    expect(p(1).cards).toEqual([]);
    expect(p(1).blocks).toBe(1);
  });

  it('はね返しなら、仕掛けた側が効果を受ける', () => {
    give('p1', 'strike');
    give('p2', 'guard', 'mirror');
    s().useCard(0, 1);
    expect(s().duel?.outcome).toBe('mirror');
    expect(p(0).skip).toBe(1);
    expect(p(1).skip).toBe(0);
    expect(p(1).cards).toEqual(['guard']); // はね返しを先に使う
  });

  it('まもりのカードは、自分からは使えない', () => {
    give('p1', 'guard');
    expect(s().useCard(0)).toBe(false);
    expect(p(0).cards).toEqual(['guard']);
  });

  it('全員集合は警備員を持つ社長には効かず、帳消しは全社の約束を消す', () => {
    patch('p1', { position: 'tokyo' });
    for (const id of ['p2', 'p3', 'p4']) patch(id, { position: 'osaka' });
    give('p1', 'gather');
    give('p3', 'guard');
    s().useCard(0);
    expect(s().players.map((q) => q.position)).toEqual([
      'tokyo',
      'tokyo',
      'osaka',
      'tokyo',
    ]);

    useGameStore.setState({
      cardUsed: false,
      credits: [
        { id: 'C1', supplierId: 'p1', buyerId: 'p2', amount: 5, dueTurn: 3 },
      ],
    });
    give('p1', 'cancel');
    s().useCard(0);
    expect(s().credits).toEqual([]);
  });

  it('ライバルは、攻めてきた社長に仕返しする', () => {
    give('p1', 'slow');
    s().useCard(0, 1);
    expect(p(1).grudge).toBe('p1');
    // ほかの 2 社のほうが大きくても、ねらうのは p1
    patch('p3', { cash: START_CASH * 1.2 });
    useGameStore.setState({ currentPlayerIndex: 1, cardUsed: false });
    give('p2', 'strike');
    const mad = { ...CPU_PERSONAS.aggressive, name: '', fight: 1 };
    expect(decideCard(s(), mad)).toBe(true);
    expect(s().duel?.to).toEqual(['p1']);
    expect(p(1).grudge).toBeUndefined();
  });

  it('相手を選ぶカードは、すべて効果が作られている', () => {
    useGameStore.setState({
      branches: {
        osaka: { ownerId: 'p2', level: 2 },
        kyoto: { ownerId: 'p2', level: 1 },
      },
      lines: [{ id: 'k', a: 'osaka', b: 'kyoto', credit: false }],
    });
    patch('p1', { position: 'sapporo' });
    give('p2', 'linear');
    const start = s();
    for (const id of TARGET_CARDS) {
      useGameStore.setState(start, true);
      give('p1', id);
      expect(s().useCard(0, 1), HAND_CARDS[id].name).toBe(true);
    }
  });
});

describe('特別なマス', () => {
  it('空港は、運賃を払ってえらんだ空港へ飛ぶ', () => {
    landOn('airport');
    const sq = s().square!;
    if (sq.kind !== 'airport') throw new Error();
    const f = sq.flights[0];
    s().chooseSquare(0);
    expect(p(0).position).toBe(f.to);
    expect(p(0).cash).toBe(START_CASH - f.fare);
    expect(s().currentPlayerIndex).toBe(1);
  });

  it('空港で見送れば、お金もかからず動かない', () => {
    const id = landOn('airport');
    s().chooseSquare(-1);
    expect([p(0).position, p(0).cash]).toEqual([id, START_CASH]);
  });

  it('温泉につかると、アカジンと徐行が消える', () => {
    useGameStore.setState({ akajin: { holderId: 'p1', months: 2 } });
    patch('p1', { slow: true });
    landOn('spa');
    s().chooseSquare(0);
    expect(s().akajin).toBeNull();
    expect(p(0).slow).toBe(false);
    expect(p(0).cash).toBeGreaterThan(START_CASH);
  });

  it('売り場では続けて売り買いでき、出ると番が終わる', () => {
    give('p1', 'grant');
    landOn('shop');
    const sq = s().square!;
    if (sq.kind !== 'shop') throw new Error();
    s().chooseSquare(SELL_FROM);
    expect(p(0).cards).toEqual([]);
    const cash = START_CASH + sellPriceOf('grant', s().turn);
    expect(p(0).cash).toBe(cash);
    s().chooseSquare(0);
    expect(p(0).cards).toEqual([sq.stock[0].id]);
    expect(p(0).cash).toBe(cash - sq.stock[0].price);
    expect(s().phase).toBe('square');
    s().chooseSquare(-1);
    expect(s().currentPlayerIndex).toBe(1);
  });

  it('売り場では、手札がいっぱいなら買えない', () => {
    give('p1', ...Array<HandCardId>(HAND_MAX).fill('grant'));
    landOn('shop');
    s().chooseSquare(0);
    expect(p(0).cash).toBe(START_CASH);
  });

  it('福引は、ひいた結果を見てから受け取る', () => {
    landOn('lottery');
    s().chooseSquare(0);
    const sq = s().square!;
    if (sq.kind !== 'lottery' || !sq.prize) throw new Error();
    expect(p(0).cash).toBe(START_CASH);
    s().chooseSquare(0);
    expect(p(0).cash).toBe(START_CASH + sq.prize.cash);
    expect(p(0).cards).toEqual(sq.prize.cards);
  });

  it('福引の割合は、表示している数字どおり', () => {
    const n = 20_000;
    const got = [0, 0, 0, 0, 0];
    for (let k = 0; k < n; k++)
      got[drawPrize(1, 1, (i) => (i === 0 ? (k + 0.5) / n : 0)).rank - 1]++;
    expect(got.map((x) => Math.round((x / n) * 100))).toEqual([
      5, 12, 23, 30, 30,
    ]);
  });

  it('特別なマスには名前があり、隣り合わない。青・赤のマスには出来事がある', () => {
    for (const n of NODES) {
      if (n.kind === 'plus' || n.kind === 'minus')
        expect(newsOf(n.id, n.kind, 1)).toMatch(/.{8,}/);
      else if (n.kind !== 'station' && n.kind !== 'card') {
        expect(n.name).toBeTruthy();
        expect(neighborsOf(n.id).some((m) => NODE_BY_ID[m].name)).toBe(false);
      }
    }
  });
});
