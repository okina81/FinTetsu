import { useEffect, useRef } from 'react';
import { World } from '@/game3d/World';
import { useViewStore } from '@/store/viewStore';

/** 3D 盤面のホスト。React は枠だけを持ち、中身は World が描く。 */
export default function Board() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { setBoard } = useViewStore.getState();
    setBoard('loading');
    let world: World | null = null;
    let live = true;
    try {
      world = new World(ref.current!);
      if (import.meta.env.DEV)
        (window as unknown as Record<string, unknown>).__FINTETSU__ = world;
      world.init().then(
        () => live && setBoard('ready'),
        (e) => {
          console.error(e);
          if (live) setBoard('error');
        },
      );
    } catch (e) {
      // WebGL が使えない環境
      console.error(e);
      setBoard('error');
    }
    return () => {
      live = false;
      world?.dispose();
    };
  }, []);
  return <div ref={ref} data-board className="absolute inset-0" />;
}
