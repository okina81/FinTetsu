import type { Player } from '@/game/types';
import { useGameStore } from '@/store/gameStore';

/** Blender で描いた絵アイコンの名前（public/img/ic_*.webp）。 */
export type IconName =
  | 'airport'
  | 'autumn'
  | 'bank'
  | 'book'
  | 'booster'
  | 'build'
  | 'bullet'
  | 'cancel'
  | 'card'
  | 'chance'
  | 'charter'
  | 'claim'
  | 'company'
  | 'cutter'
  | 'deal'
  | 'dice'
  | 'dx'
  | 'exact'
  | 'express'
  | 'factoring'
  | 'folder'
  | 'gather'
  | 'gear'
  | 'goal'
  | 'grant'
  | 'grow'
  | 'guard'
  | 'happening'
  | 'home'
  | 'insurance'
  | 'invite'
  | 'linear'
  | 'link'
  | 'lottery'
  | 'map'
  | 'mirror'
  | 'regional'
  | 'reschedule'
  | 'rumor'
  | 'saas'
  | 'save'
  | 'shop'
  | 'slow'
  | 'spa'
  | 'spring'
  | 'steal'
  | 'strike'
  | 'summer'
  | 'swap'
  | 'takeover'
  | 'talisman'
  | 'train'
  | 'trophy'
  | 'upgrade'
  | 'winter';

export function Icon({
  name,
  className = 'h-6 w-6',
}: {
  name: IconName;
  className?: string;
}) {
  return (
    <img
      src={`/img/ic_${name}.webp`}
      alt=""
      draggable={false}
      className={`inline-block shrink-0 object-contain ${className}`}
    />
  );
}

/** win / lose は、足まで入った全身のポーズ。 */
export type Mood =
  | 'normal'
  | 'happy'
  | 'sad'
  | 'angry'
  | 'shock'
  | 'smug'
  | 'win'
  | 'lose';

/** 社長の立ち絵。席順で 4 人が決まる。 */
export function Boss({
  seat,
  mood = 'normal',
  className = '',
}: {
  seat: number;
  mood?: Mood;
  className?: string;
}) {
  return (
    <img
      src={`/img/boss${seat % 4}_${mood}.webp`}
      alt=""
      draggable={false}
      className={`shrink-0 object-contain ${className}`}
    />
  );
}

/** 顔だけを丸く切り抜いて見せる。 */
export function Face({
  seat,
  mood = 'normal',
  color,
  className = 'h-7 w-7',
}: {
  seat: number;
  mood?: Mood;
  color?: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-block shrink-0 overflow-hidden rounded-full border-2 border-white bg-gradient-to-b from-white to-[#ffe9b8] ${className}`}
      style={color ? { boxShadow: `0 0 0 2px ${color}` } : undefined}
    >
      <img
        src={`/img/boss${seat % 4}_${mood}.webp`}
        alt=""
        draggable={false}
        className="h-full w-full origin-center scale-[1.9] object-contain"
      />
    </span>
  );
}

/** 案内役・ふくろうの駅長。 */
export function Navi({
  mood = 'normal',
  className = '',
}: {
  mood?: 'normal' | 'happy' | 'sad';
  className?: string;
}) {
  return (
    <img
      src={`/img/navi_${mood}.webp`}
      alt=""
      draggable={false}
      className={`shrink-0 object-contain ${className}`}
    />
  );
}

/** その社長の席番号。 */
export function useSeat(p: Player | undefined): number {
  return useGameStore((s) =>
    Math.max(
      0,
      s.players.findIndex((x) => x.id === p?.id),
    ),
  );
}
