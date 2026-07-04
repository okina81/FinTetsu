import Phaser from 'phaser';
import { CITIES, ROUTES, CITY_BY_ID } from '../mapData';
import { JAPAN_PATHS } from '../stationsData';
import { HEX, CITY_TYPE_COLOR, FONTS } from '../theme';
import { useGameStore } from '@/store/gameStore';
import type { GameStore } from '@/store/gameStore';

/**
 * 実装設計書 4 / シグネチャ要素「路線ネオングロウ」。約350駅の大型ボード向けに
 * バッチ描画で最適化している（ノードは 1 枚の Graphics にまとめ、postFX は
 * レイヤー単位でのみ適用）。
 *
 *   - 日本列島シルエット（海岸線をネオン発光）
 *   - 路線エッジ（1 枚にまとめてグロウ）
 *   - 自支店ネットワークの色染め（プレイヤー色・Step 4）
 *   - 都市ノード（産業タイプ別の色、1 枚にバッチ）＋主要駅ラベル
 *
 * コマ・支店マーカーは PieceLayer、カメラ操作・ノードのクリック判定は
 * GameScene が担う。
 */
export class MapLayer {
  private scene: Phaser.Scene;
  readonly container: Phaser.GameObjects.Container;

  private landGfx!: Phaser.GameObjects.Graphics;
  private coastGfx!: Phaser.GameObjects.Graphics;
  private routeGfx!: Phaser.GameObjects.Graphics;
  private nodesGfx!: Phaser.GameObjects.Graphics;
  private readonly labels: Phaser.GameObjects.Text[] = [];
  /** プレイヤーごとの自支店路線レイヤー。 */
  private readonly ownedRouteGfxById = new Map<
    string,
    Phaser.GameObjects.Graphics
  >();
  /** 目的地マーカー（パルスするゴールドのリング）。 */
  private destinationRing?: Phaser.GameObjects.Graphics;
  /** 直近に描画した目的地（変化検知用）。 */
  private lastDestination?: string | null;
  private unsubscribe?: () => void;

  /** ノード半径（密な大型ボード向けに小さめ）。 */
  static readonly NODE_RADIUS = 7;
  /** ラベルを常時表示する人口しきい値（主要駅のみ）。 */
  private static readonly LABEL_POP = 60;
  private static readonly LAND_FILL = 0x101b2e;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.container = scene.add.container(0, 0);

    this.drawJapan();
    this.drawRoutes();
    this.setupOwnedRoutes();
    this.drawNodes();
    this.drawLabels();

    this.refreshOwnedRoutes(useGameStore.getState());
    this.refreshDestination(useGameStore.getState());
    this.unsubscribe = useGameStore.subscribe((s) => {
      this.refreshOwnedRoutes(s);
      this.refreshDestination(s);
    });
  }

  private drawJapan(): void {
    const land = this.scene.add.graphics();
    land.fillStyle(MapLayer.LAND_FILL, 0.92);
    for (const ring of JAPAN_PATHS) {
      this.tracePath(land, ring);
      land.fillPath();
    }
    this.landGfx = land;
    this.container.add(land);

    const coast = this.scene.add.graphics();
    coast.lineStyle(1.5, HEX.telegraphBlue, 0.5);
    for (const ring of JAPAN_PATHS) {
      this.tracePath(coast, ring);
      coast.closePath();
      coast.strokePath();
    }
    this.applyGlow(coast, HEX.telegraphBlue, 2);
    this.coastGfx = coast;
    this.container.add(coast);
  }

  private tracePath(gfx: Phaser.GameObjects.Graphics, ring: number[][]): void {
    if (ring.length === 0) return;
    gfx.beginPath();
    gfx.moveTo(ring[0][0], ring[0][1]);
    for (let i = 1; i < ring.length; i++) gfx.lineTo(ring[i][0], ring[i][1]);
  }

  /** 全路線を 1 枚にまとめて描き、ネオングロウを付与する。 */
  private drawRoutes(): void {
    const gfx = this.scene.add.graphics();
    gfx.lineStyle(4, HEX.telegraphBlue, 0.22);
    this.strokeAllRoutes(gfx);
    gfx.lineStyle(1.6, HEX.telegraphBlue, 0.9);
    this.strokeAllRoutes(gfx);
    this.applyGlow(gfx, HEX.telegraphBlue, 3);
    this.routeGfx = gfx;
    this.container.add(gfx);
  }

  private strokeAllRoutes(gfx: Phaser.GameObjects.Graphics): void {
    for (const route of ROUTES) {
      const a = CITY_BY_ID[route.from];
      const b = CITY_BY_ID[route.to];
      if (!a || !b) continue;
      gfx.beginPath();
      gfx.moveTo(a.x, a.y);
      gfx.lineTo(b.x, b.y);
      gfx.strokePath();
    }
  }

  private setupOwnedRoutes(): void {
    for (const p of useGameStore.getState().players) {
      const gfx = this.scene.add.graphics();
      const color = Phaser.Display.Color.HexStringToColor(p.color).color;
      this.applyGlow(gfx, color, 4);
      this.ownedRouteGfxById.set(p.id, gfx);
      this.container.add(gfx);
    }
  }

  private refreshOwnedRoutes(s: GameStore): void {
    const ownerOf = (cityId: string): string | null =>
      s.branches[cityId]?.ownerId ?? null;
    for (const p of s.players) {
      const gfx = this.ownedRouteGfxById.get(p.id);
      if (!gfx) continue;
      gfx.clear();
      const color = Phaser.Display.Color.HexStringToColor(p.color).color;
      gfx.lineStyle(3, color, 0.95);
      for (const route of ROUTES) {
        if (ownerOf(route.from) === p.id && ownerOf(route.to) === p.id) {
          const a = CITY_BY_ID[route.from];
          const b = CITY_BY_ID[route.to];
          if (!a || !b) continue;
          gfx.beginPath();
          gfx.moveTo(a.x, a.y);
          gfx.lineTo(b.x, b.y);
          gfx.strokePath();
        }
      }
    }
  }

  /** 目的地マーカーを更新する（変化したときだけ描き直す）。 */
  private refreshDestination(s: GameStore): void {
    if (s.destination === this.lastDestination) return;
    this.lastDestination = s.destination;

    this.destinationRing?.destroy();
    this.destinationRing = undefined;
    if (!s.destination) return;

    const city = CITY_BY_ID[s.destination];
    if (!city) return;

    const ring = this.scene.add.graphics({ x: city.x, y: city.y });
    ring.lineStyle(3, HEX.financeGold, 1);
    ring.strokeCircle(0, 0, 28);
    this.applyGlow(ring, HEX.financeGold, 4);
    this.container.add(ring);
    this.destinationRing = ring;

    this.scene.tweens.add({
      targets: ring,
      scale: { from: 0.85, to: 1.2 },
      alpha: { from: 1, to: 0.55 },
      duration: 800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.inOut',
    });
  }

  /** 全ノードを 1 枚の Graphics にバッチ描画（350駅でも軽量）。 */
  private drawNodes(): void {
    const g = this.scene.add.graphics();
    const r = MapLayer.NODE_RADIUS;
    for (const c of CITIES) {
      const color = CITY_TYPE_COLOR[c.type] ?? HEX.offWhite;
      g.fillStyle(HEX.midnightNavy, 0.9);
      g.fillCircle(c.x, c.y, r);
      g.lineStyle(2, color, 1);
      g.strokeCircle(c.x, c.y, r);
      g.fillStyle(color, 1);
      g.fillCircle(c.x, c.y, r * 0.45);
    }
    this.applyGlow(g, HEX.telegraphBlue, 1.2);
    this.nodesGfx = g;
    this.container.add(g);
  }

  /** 主要駅（人口がしきい値以上）のみラベルを表示する。 */
  private drawLabels(): void {
    const r = MapLayer.NODE_RADIUS;
    for (const c of CITIES) {
      if ((c.population ?? 0) < MapLayer.LABEL_POP) continue;
      const t = this.scene.add.text(c.x, c.y + r + 3, c.name, {
        fontFamily: FONTS.sans,
        fontSize: '13px',
        color: '#f3f1ff',
        fontStyle: 'bold',
      });
      t.setOrigin(0.5, 0);
      t.setShadow(0, 0, '#0a0e1a', 5, true, true);
      this.labels.push(t);
      this.container.add(t);
    }
  }

  private applyGlow(
    obj: Phaser.GameObjects.Graphics,
    color: number,
    outerStrength: number,
  ): void {
    if (this.scene.game.renderer.type !== Phaser.WEBGL) return;
    const fx = (obj as Phaser.GameObjects.Components.FX & typeof obj).postFX;
    if (!fx?.addGlow) return;
    fx.addGlow(color, outerStrength, 0, false, 0.1, 12);
  }

  destroy(): void {
    this.unsubscribe?.();
    this.landGfx?.destroy();
    this.coastGfx?.destroy();
    this.routeGfx?.destroy();
    this.nodesGfx?.destroy();
    this.labels.forEach((t) => t.destroy());
    this.ownedRouteGfxById.forEach((g) => g.destroy());
    this.ownedRouteGfxById.clear();
    if (this.destinationRing) {
      this.scene.tweens.killTweensOf(this.destinationRing);
      this.destinationRing.destroy();
    }
    this.container.destroy();
  }
}
