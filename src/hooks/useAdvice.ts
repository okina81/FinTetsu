import { useMemo } from 'react';
import { adviceFor, type Advice } from '@/game/advisor';
import { bestLink } from '@/game/lesson';
import { useGameStore } from '@/store/gameStore';
import { useLesson } from './useLesson';

const NONE: Advice = {};

/** いまの場面のおすすめ。 */
export function useAdvice(): Advice {
  const s = useGameStore();
  const lesson = useLesson();
  return useMemo(() => {
    if (lesson && s.link) return { link: bestLink(s.link.options) };
    if (lesson === 'card')
      return { card: { index: s.players[0].cards.indexOf('grant') } };
    if (lesson === 'roll') return NONE;
    if (lesson === 'buy' || lesson === 'link') return { station: lesson };
    if (lesson === 'next') return { station: 'end' };
    return adviceFor(s);
  }, [s, lesson]);
}
