/**
 * React の UI ボタンから Phaser のカメラを操作するための小さなコマンドバス。
 * GameScene が購読し、App の MapControls が送信する。
 */

export type MapCommand =
  | { type: 'zoom'; delta: 1 | -1 }
  | { type: 'centerCity'; cityId: string }
  | { type: 'centerPlayer' };

type Listener = (cmd: MapCommand) => void;

const listeners = new Set<Listener>();

export function sendMapCommand(cmd: MapCommand): void {
  listeners.forEach((fn) => fn(cmd));
}

export function onMapCommand(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
