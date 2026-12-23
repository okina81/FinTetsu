import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useViewStore } from '@/store/viewStore';
import { useInputLayer } from '@/input/input';
import { sfx } from '@/audio/sfx';
import { Z } from './Window';

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/** 面 n を手前に向ける回転。 */
const FACE: Record<number, string> = {
  1: 'rotateX(-14deg) rotateY(18deg)',
  2: 'rotateX(-14deg) rotateY(-72deg)',
  3: 'rotateX(-104deg) rotateY(0deg) rotateZ(-14deg)',
  4: 'rotateX(76deg) rotateY(0deg) rotateZ(14deg)',
  5: 'rotateX(-14deg) rotateY(108deg)',
  6: 'rotateX(-14deg) rotateY(198deg)',
};
const SIDE: Record<number, string> = {
  1: '',
  2: 'rotateY(90deg)',
  3: 'rotateX(90deg)',
  4: 'rotateX(-90deg)',
  5: 'rotateY(-90deg)',
  6: 'rotateY(180deg)',
};

function Cube({ face, size }: { face: number | null; size: number }) {
  return (
    <div style={{ width: size, height: size, perspective: size * 6 }}>
      <div
        className={`relative h-full w-full [transform-style:preserve-3d] ${face == null ? 'animate-dice-tumble' : 'transition-transform duration-300 ease-out'}`}
        style={face == null ? undefined : { transform: FACE[face] }}
      >
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div
            key={n}
            className="absolute inset-0 grid grid-cols-3 grid-rows-3 place-items-center rounded-[18%] border-2 border-[#d9cfae] bg-gradient-to-br from-white to-[#f2ead2] p-[12%]"
            style={{ transform: `${SIDE[n]} translateZ(${size / 2}px)` }}
          >
            {Array.from({ length: 9 }, (_, i) => (
              <span
                key={i}
                className="rounded-full"
                style={{
                  width: n === 1 ? size * 0.3 : size * 0.18,
                  height: n === 1 ? size * 0.3 : size * 0.18,
                  background: PIPS[n].includes(i)
                    ? n === 1
                      ? '#d3222f'
                      : '#1d2b57'
                    : 'transparent',
                }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * サイコロ演出。人間はボタンで止める。止まった目をしばらく見せてから
 * 移動の操作に渡す（その間の入力はここで受け止める）。
 */
export function DiceOverlay() {
  const rolling = useViewStore((s) => s.rolling);
  const dice = useGameStore((s) => s.dice);
  const faces = useGameStore((s) => s.diceFaces);
  const count = useGameStore((s) => s.diceCount);
  const fixed = useGameStore((s) => s.fixedRoll);
  const cpu = useGameStore((s) => !!s.players[s.currentPlayerIndex]?.isCpu);
  /** 目が出たあとの表示段階。 */
  const [show, setShow] = useState<'no' | 'spin' | 'face'>('no');
  const prev = useRef(dice);

  const stop = () => {
    if (!useViewStore.getState().rolling) return;
    useGameStore.getState().rollDice();
    useViewStore.getState().setRolling(false);
  };

  // 止め忘れても進むように、しばらくしたら自動で止まる
  useEffect(() => {
    if (!rolling) return;
    const t = setTimeout(stop, 2600);
    const tick = setInterval(() => sfx.tick(), 110);
    return () => {
      clearTimeout(t);
      clearInterval(tick);
    };
  }, [rolling]);

  useEffect(() => {
    const was = prev.current;
    prev.current = dice;
    if (dice == null) {
      setShow('no');
      return;
    }
    if (was != null) return;
    const speed = useSettingsStore.getState().gameSpeed || 1;
    const spin = cpu ? 380 / speed : 0;
    setShow(cpu ? 'spin' : 'face');
    const a = setTimeout(() => setShow('face'), spin);
    const b = setTimeout(() => setShow('no'), spin + 800 / speed);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [dice, cpu]);

  const active = rolling || show !== 'no';
  useInputLayer(
    Z.overlay,
    {
      press: (b, repeat) => {
        if (repeat) return;
        if (rolling) {
          if (b === 'a') stop();
        } else if (!cpu) setShow('no');
      },
    },
    active && !cpu,
  );
  if (!active) return null;

  const n = rolling ? (fixed != null ? 1 : count) : faces.length;
  const size = n > 2 ? 76 : 96;
  return (
    <div
      className={`absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 ${cpu ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'}`}
      onClick={rolling ? stop : () => setShow('no')}
    >
      <div className="flex gap-6">
        {Array.from({ length: n }, (_, i) => (
          <div
            key={i}
            className="drop-shadow-[0_10px_6px_rgba(16,34,84,.45)]"
            style={{ marginTop: (i % 2) * 14 }}
          >
            <Cube
              size={size}
              face={rolling || show === 'spin' ? null : faces[i]}
            />
          </div>
        ))}
      </div>
      {rolling ? (
        <p className="win animate-bob px-5 py-1.5 font-display text-lg">
          決定ボタン／タップで止める！
        </p>
      ) : (
        show === 'face' && (
          <p className="outlined animate-pop-in font-display text-7xl text-minus">
            {dice}
          </p>
        )
      )}
    </div>
  );
}
