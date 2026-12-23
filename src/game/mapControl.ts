/**
 * React の UI から 3D 盤面のカメラを操作する小さなコマンドバス。
 * World が購読し、HUD や入力処理が送信する。
 */
export type MapCommand =
  | { type: 'zoom'; delta: 1 | -1 }
  | { type: 'pan'; dx: number; dy: number }
  /** 都市を ms ミリ秒だけ映して、手番の列車に戻る。 */
  | { type: 'peek'; cityId: string; ms: number }
  | { type: 'centerCity'; cityId: string }
  | { type: 'centerPlayer' }
  /** 画面中央に近い駅の情報を開く。 */
  | { type: 'inspectCenter' };

type Listener = (cmd: MapCommand) => void;

const listeners = new Set<Listener>();

export function sendMapCommand(cmd: MapCommand): void {
  listeners.forEach((fn) => fn(cmd));
}

export function onMapCommand(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
