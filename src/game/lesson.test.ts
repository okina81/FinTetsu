import { beforeEach, expect, it } from 'vitest';
import { grantAmount, useGameStore } from '@/store/gameStore';
import { storage } from '@/lib/persist';
import { bestLink, LESSON, lessonFacts, lessonStep } from './lesson';

const s = () => useGameStore.getState();
const step = () => lessonStep(s());
const walk = (path: string[]) => {
  s().rollDice();
  s().moveAlongPath(path);
  while (s().pendingSteps.length > 0) s().commitStep();
};

beforeEach(() => {
  storage.remove('fintetsu:save:v5');
  s().startGame(LESSON);
});

it('チュートリアルは、決まった順で最後まで進む', () => {
  // ふつうの乱数で配られる盤面によらず、何度でも同じように進む
  for (let i = 0; i < 20; i++) {
    s().startGame(LESSON);
    expect(step()).toBe('roll');
    walk(['m39_40', 'yokohama']);
    expect(s().phase).toBe('arrival');
    s().closeArrival();
    expect(step()).toBe('buy');
    s().buildBranch();
    expect(step()).toBe('link');
    s().openLink();
    s().chooseLink(bestLink(s().link!.options));
    expect(step()).toBe('next');
    const cash = s().players[0].cash;
    s().endTurn();
    expect(s().phase).toBe('closing');
    s().closeClosing();
    expect(s().players[0].cash).toBeGreaterThan(cash);
    expect(step()).toBe('card');
    s().useCard(s().players[0].cards.indexOf('grant'));
    expect(step()).toBe('done');
  }
});

it('教えている操作のほかは、何をしても進まない', () => {
  /** 許された操作だけを残し、ほかを全部ためしても状態が変わらない。 */
  const locked = (...ok: string[]) => {
    const tries: Record<string, () => unknown> = {
      rollDice: () => s().rollDice(),
      wrongWay: () => s().moveStep('m41_40'),
      wrongPath: () => s().moveAlongPath(['m41_40', 'chiba']),
      stepBack: () => s().stepBack(),
      buildBranch: () => s().buildBranch(),
      upgradeBranch: () => s().upgradeBranch(),
      sellBranch: () => s().sellBranch('chiba'),
      cutLine: () => s().cutLine(s().lines[0].id),
      openLink: () => s().openLink(),
      noLink: () => s().chooseLink(null),
      endTurn: () => s().endTurn(),
      useCard: () => s().useCard(0),
      inspectCity: () => s().inspectCity('chiba'),
    };
    for (const [name, run] of Object.entries(tries)) {
      if (ok.includes(name)) continue;
      const before = JSON.stringify(s());
      run();
      expect(JSON.stringify(s()), name).toBe(before);
    }
  };
  locked('rollDice');
  s().rollDice();
  locked();
  s().autoStep();
  s().commitStep();
  locked();
  s().autoStep();
  s().commitStep();
  s().closeArrival();
  locked('buildBranch');
  s().buildBranch();
  locked('openLink');
  s().openLink();
  locked();
  const best = bestLink(s().link!.options);
  s().link!.options.forEach((_, i) => {
    if (i !== best) s().chooseLink(i);
  });
  expect(s().phase).toBe('link');
  s().chooseLink(best);
  locked('endTurn');
  s().endTurn();
  s().closeClosing();
  const grant = s().players[0].cards.indexOf('grant');
  s().players[0].cards.forEach((_, i) => {
    if (i !== grant) expect(s().useCard(i)).toBe(false);
  });
  locked('useCard');
  s().useCard(grant);
  locked();
});

it('説明の金額は、実際に入るお金と同じ', () => {
  const cash = () => s().players[0].cash;
  let was = cash();
  const { bonus } = lessonFacts(s());
  walk(['m39_40', 'yokohama']);
  expect(cash() - was).toBe(bonus);
  s().closeArrival();
  s().buildBranch();
  s().openLink();
  s().chooseLink(bestLink(s().link!.options));
  const { before, now } = lessonFacts(s());
  expect(now).toBeGreaterThan(before);
  expect(before).toBeGreaterThan(0);
  s().endTurn();
  const a = s().closing!.accounts.find(
    (x) => x.playerId === s().players[0].id,
  )!;
  expect(a.income).toBe(now);
  s().closeClosing();
  was = cash();
  s().useCard(s().players[0].cards.indexOf('grant'));
  expect(cash() - was).toBe(grantAmount(s().turn));
});

it('ふつうのゲームでは、操作をしばらない', () => {
  s().startGame({ maxTurn: 12 });
  s().inspectCity('chiba');
  expect(s().inspectCityId).toBe('chiba');
});

it('セーブデータに手をつけない', () => {
  s().startGame({ maxTurn: 12 });
  s().saveGame();
  const before = storage.get('fintetsu:save:v5');
  expect(before).not.toBeNull();
  s().startGame(LESSON);
  walk(['m39_40', 'yokohama']);
  s().closeArrival();
  s().saveGame();
  s().buildBranch();
  s().openLink();
  s().chooseLink(bestLink(s().link!.options));
  s().endTurn();
  s().closeClosing();
  expect(s().turn).toBe(4);
  expect(storage.get('fintetsu:save:v5')).toBe(before);
});
