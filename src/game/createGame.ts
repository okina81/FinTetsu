import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { HEX } from './theme';

/**
 * Phaser.Game を生成するファクトリ。
 * React の usePhaserGame hook から呼ばれ、指定 DOM へマウントする。
 *
 * ネオングロウ（postFX.addGlow）に WebGL が必須のため renderer は AUTO とし、
 * WebGL を最優先で取得する。
 * スケールは RESIZE（親要素いっぱい・ネイティブ解像度）。FIT の固定 960×720 を
 * 引き伸ばすとマップ全体がぼやけるため、実ピクセルで描画する。
 */
export function createGame(parent: HTMLElement): Phaser.Game {
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO, // WebGL 優先（postFX 利用のため）
    parent,
    backgroundColor: HEX.midnightNavy,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: '100%',
      height: '100%',
    },
    render: {
      antialias: true,
      // ネオングロウのブルームを鮮明に保つため丸め無効
      roundPixels: false,
    },
    scene: [BootScene, GameScene],
  };

  return new Phaser.Game(config);
}
