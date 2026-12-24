import { arrivalBonus } from './destination';
import { closeBooks, type Line, type LinkOption } from './domino';
import { shortestDirections } from './pathfind';
import type { GameConfig, Player } from './types';

/**
 * チュートリアル（れんしゅう）。本物の盤面とルールのまま、はじめの置き方だけを
 * 決めておく。横浜へ行く → 店を買う → 線をつなぐ → 集金日 → カード、の順に進む。
 * セーブも戦績も残さない。
 */
export const LESSON: Partial<GameConfig> = {
  lesson: true,
  cpuCount: 1,
  difficulty: 'easy',
  maxTurn: 12,
};

/** 行き先。東京から 2 マスで、サイコロもかならず 2 が出る。 */
export const LESSON_GOAL = 'yokohama';
/** はじめから線でつながっている店。横浜をつなぐと、お金がいちどに流れこむ。 */
const SHOPS = ['chiba', 'omiya', 'utsunomiya', 'mito'];
/** 6 月（集金日のある月）から始める。 */
export const LESSON_TURN = 3;

/** れんしゅうの、はじめの置き方。ライバルはずっとお休み。 */
export const lessonScene = (players: Player[]) => ({
  turn: LESSON_TURN,
  players: players.map((p, i) =>
    i === 0 ? { ...p, cards: ['grant' as const] } : { ...p, skip: 99 },
  ),
  branches: Object.fromEntries(
    SHOPS.map((id) => [id, { ownerId: players[0].id, level: 3 as const }]),
  ),
  lines: SHOPS.slice(1).map((b, i) => {
    const a = SHOPS[i];
    return { id: [a, b].sort().join('-'), a, b, credit: false };
  }),
  destination: LESSON_GOAL,
  fixedRoll: 2,
});

export type LessonStep =
  | 'roll'
  | 'move'
  | 'buy'
  | 'link'
  | 'next'
  | 'card'
  | 'done'
  | 'watch';

/** いま何を教える場面か。進み具合は、ゲームの状態だけから決まる。 */
export function lessonStep(s: {
  phase: string;
  turn: number;
  cardUsed: boolean;
  lines: Pick<Line, 'a' | 'b'>[];
  branches: Record<string, unknown>;
  players: Pick<Player, 'position' | 'cards'>[];
}): LessonStep {
  const me = s.players[0];
  if (s.turn > LESSON_TURN) {
    if (s.phase !== 'roll') return 'watch';
    return s.cardUsed || !me.cards.includes('grant') ? 'done' : 'card';
  }
  if (s.phase === 'roll' || s.phase === 'move') return s.phase;
  if (s.phase === 'arrival' || s.phase === 'closing') return 'watch';
  if (s.phase !== 'action') return 'watch';
  if (!s.branches[LESSON_GOAL]) return 'buy';
  return s.lines.some((l) => l.a === LESSON_GOAL || l.b === LESSON_GOAL)
    ? 'next'
    : 'link';
}

/** 線の候補のうち、集金日に入るお金がいちばんふえるもの。 */
export const bestLink = (options: Pick<LinkOption, 'cashGain'>[]): number =>
  options.reduce((b, o, i) => (o.cashGain > options[b].cashGain ? i : b), 0);

type LessonState = Omit<Parameters<typeof lessonStep>[0], 'lines'> &
  Parameters<typeof closeBooks>[0] & {
    turn: number;
    movePath: string[];
    pendingSteps: string[];
    link: { options: LinkOption[] } | null;
  };

/** いまのマスから、横浜へ近づく次のマス。 */
export function lessonWay(
  s: Pick<LessonState, 'movePath' | 'pendingSteps'>,
): string[] {
  const path = [...s.movePath, ...s.pendingSteps];
  const here = path[path.length - 1];
  return here
    ? shortestDirections(here, LESSON_GOAL, path[path.length - 2] ?? null)
    : [];
}

/**
 * れんしゅう中に受けつける操作。いま教えていることだけが動き、
 * どの入力（ボタン・キー・盤面のタップ）から来ても、ほかは何も起きない。
 */
export const LESSON_RULES: Record<
  string,
  (s: LessonState, step: LessonStep, arg: unknown) => boolean
> = {
  rollDice: (_, step) => step === 'roll',
  moveStep: (s, _, to) => lessonWay(s).includes(to as string),
  moveAlongPath: (s, _, path) =>
    lessonWay(s).includes((path as string[])[0]) &&
    (path as string[]).slice(-1)[0] === LESSON_GOAL,
  stepBack: () => false,
  buildBranch: (_, step) => step === 'buy',
  openLink: (_, step) => step === 'link',
  chooseLink: (s, _, i) => !!s.link && i === bestLink(s.link.options),
  endTurn: (_, step) => step === 'next',
  useCard: (s, step, i) =>
    step === 'card' && s.players[0].cards[i as number] === 'grant',
  upgradeBranch: () => false,
  acquireBranch: () => false,
  sellBranch: () => false,
  cutLine: () => false,
  inspectCity: (_, _step, id) => id == null,
};

/** 説明に出す、本当の金額。 */
export function lessonFacts(s: LessonState) {
  const id = s.players[0].id;
  const income = (lines: Line[]) =>
    closeBooks({ ...s, lines }, s.turn).accounts.find((a) => a.playerId === id)
      ?.income ?? 0;
  return {
    bonus: arrivalBonus(s.turn),
    /** 横浜をつながないときと、いまの線で、次の集金日に入るお金。 */
    before: income(
      s.lines.filter((l) => l.a !== LESSON_GOAL && l.b !== LESSON_GOAL),
    ),
    now: income(s.lines),
  };
}
