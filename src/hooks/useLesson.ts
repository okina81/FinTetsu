import { lessonStep, type LessonStep } from '@/game/lesson';
import { useGameStore } from '@/store/gameStore';

/** れんしゅう中なら、いまの場面。ふつうのゲームでは null。 */
export const useLesson = (): LessonStep | null =>
  useGameStore((s) => (s.started && s.config.lesson ? lessonStep(s) : null));
