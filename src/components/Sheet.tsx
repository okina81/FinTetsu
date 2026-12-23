import type { ReactNode } from 'react';
import { useGameStore } from '@/store/gameStore';
import type { Player } from '@/game/types';
import { Backdrop, Win, Z } from './Window';

/** いま手番の社長。 */
// eslint-disable-next-line react-refresh/only-export-components
export const useActor = (): Player | undefined =>
  useGameStore((s) => s.players[s.currentPlayerIndex]);

/** できごと 1 つを見せるシート。 */
export function Sheet({
  title,
  tone,
  children,
  wide = false,
  xwide = false,
  low = false,
  z = Z.overlay,
  onCancel,
}: {
  title: ReactNode;
  tone?: 'blue' | 'red' | 'gold';
  children: ReactNode;
  wide?: boolean;
  xwide?: boolean;
  /** 下に寄せて、うしろの 3D の演出を見せる。 */
  low?: boolean;
  z?: number;
  onCancel?: () => void;
}) {
  return (
    <Backdrop
      className={`z-40 ${low ? 'items-end bg-gradient-to-t from-[#0b1c4a]/60 via-transparent to-transparent pb-20 sm:pb-24 short:!pb-3' : 'items-center bg-[#0b1c4a]/50 backdrop-blur-[3px]'}`}
    >
      <Win
        z={z}
        tone={tone}
        onCancel={onCancel}
        className={`max-h-full w-full animate-pop-in ${xwide ? 'max-w-[860px]' : wide ? 'max-w-[700px]' : 'max-w-[480px]'}`}
        bodyClass="p-4 short:p-2"
        title={
          <span className="block text-center text-lg sm:text-xl">{title}</span>
        }
      >
        {children}
      </Win>
    </Backdrop>
  );
}
