import Phaser from 'phaser';
import { MapLayer } from '../layers/MapLayer';
import { PieceLayer } from '../layers/PieceLayer';
import { HEX } from '../theme';
import { CITIES, CITY_BY_ID, BOARD_W, BOARD_H } from '../mapData';
import { neighborsOf } from '../pathfind';
import { onMapCommand } from '../mapControl';
import { useGameStore } from '@/store/gameStore';

/**
 * メインゲームシーン。約350駅の大型ボードを、ドラッグでパン／ホイールで
 * ズームしながら遊ぶ。MapLayer（地図）の上に PieceLayer（コマ）を重ね、
 * ノードのクリック判定・カメラ追従・ラベルLOD・ミニマップ・
 * 目的地コンパス（画面外の目的地の方向表示）を担う。
 */
export class GameScene extends Phaser.Scene {
  private mapLayer?: MapLayer;
  private pieceLayer?: PieceLayer;
  private unsubscribe?: () => void;
  private offMapCommand?: () => void;

  // ミニマップ
  private minimapCam?: Phaser.Cameras.Scene2D.Camera;
  private viewportGfx?: Phaser.GameObjects.Graphics;
  private mmFrame?: Phaser.GameObjects.Graphics;
  private static readonly MM = { x: 12, w: 170, margin: 12 };

  // 画面固定 UI（ウォーターマーク・コンパス・ミニマップ枠）専用カメラ。
  // メインカメラの zoom / scroll の影響を受けないよう分離する。
  private uiCam?: Phaser.Cameras.Scene2D.Camera;

  // ホバー（マウス下の駅を白リングで示す）
  private hoverRing?: Phaser.GameObjects.Graphics;
  private hoverCityId: string | null = null;

  // 目的地コンパス（目的地が画面外のとき端に出す矢印）
  private compass?: Phaser.GameObjects.Container;
  private compassArrow?: Phaser.GameObjects.Triangle;

  private static readonly MIN_ZOOM = 0.45;
  private static readonly MAX_ZOOM = 2.0;
  /** 既定ズーム（狭い範囲を大きく表示）。 */
  private static readonly DEFAULT_ZOOM = 1.2;

  constructor() {
    super('GameScene');
  }

  create(): void {
    const cam = this.cameras.main;
    cam.setBackgroundColor(HEX.mapGround);
    cam.setBounds(0, 0, BOARD_W, BOARD_H);

    // タッチデバイスでの2本指ピンチズームを使うため、2つ目のポインタを有効化
    this.input.addPointer(1);

    this.mapLayer = new MapLayer(this);
    this.pieceLayer = new PieceLayer(this);

    const compass = this.createCompass();
    this.setupMinimap();
    this.setupUiCamera([compass, this.mmFrame!]);
    this.setupCameraControls();
    this.setupMapCommands();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);

    // 開始時は人間プレイヤー周辺を大きめのズームで表示
    const start = CITY_BY_ID[useGameStore.getState().players[0].position];
    cam.setZoom(GameScene.DEFAULT_ZOOM);
    if (start) cam.centerOn(start.x, start.y);
    this.mapLayer.applyLOD(cam.zoom);

    // カメラ追従＋ジュース（手番開始/1マス移動/到着でパン、イベント等でシェイク）
    let prevPhase = useGameStore.getState().phase;
    let prevIdx = useGameStore.getState().currentPlayerIndex;
    let prevPos = useGameStore.getState().players[prevIdx]?.position;
    this.unsubscribe = useGameStore.subscribe((s) => {
      const me = s.players[s.currentPlayerIndex];
      const pos = CITY_BY_ID[me.position];
      if (s.currentPlayerIndex !== prevIdx && pos) {
        cam.pan(pos.x, pos.y, 450, 'Sine.easeInOut');
      } else if (s.phase === 'move' && me.position !== prevPos && pos) {
        // 1 マスずつの移動に追従（早送り中も置いていかれない短めパン）
        cam.pan(pos.x, pos.y, 220, 'Sine.easeInOut');
      }
      if (s.phase !== prevPhase) {
        if (s.phase === 'event') cam.shake(180, 0.006);
        else if (s.phase === 'gameover') cam.shake(400, 0.01);
        else if (prevPhase === 'move' && s.phase === 'action') {
          if (pos) cam.pan(pos.x, pos.y, 350, 'Sine.easeInOut');
          if (s.message.includes('仕入れ')) cam.shake(220, 0.008);
        }
        prevPhase = s.phase;
      }
      prevIdx = s.currentPlayerIndex;
      prevPos = me.position;
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubscribe?.();
      this.unsubscribe = undefined;
      this.offMapCommand?.();
      this.offMapCommand = undefined;
      this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this);
      this.pieceLayer?.destroy();
      this.pieceLayer = undefined;
      this.mapLayer?.destroy();
      this.mapLayer = undefined;
    });
  }

  /** 毎フレーム：ミニマップの表示範囲・目的地ドット、目的地コンパスを更新。 */
  update(): void {
    this.updateMinimapOverlay();
    this.updateCompass();
  }

  /** ミニマップ側に描く範囲枠と目的地ドット（ワールド座標・メインからは隠す）。 */
  private updateMinimapOverlay(): void {
    if (!this.viewportGfx) return;
    const v = this.cameras.main.worldView;
    const z = this.minimapCam?.zoom ?? 0.08;
    this.viewportGfx.clear();
    this.viewportGfx.lineStyle(Math.max(8, 2 / z), HEX.financeGold, 0.9);
    this.viewportGfx.strokeRect(v.x, v.y, v.width, v.height);

    // 目的地：ミニマップ上に金のドット
    const dest = useGameStore.getState().destination;
    const city = dest ? CITY_BY_ID[dest] : undefined;
    if (city) {
      this.viewportGfx.fillStyle(HEX.financeGold, 1);
      this.viewportGfx.fillCircle(city.x, city.y, Math.max(30, 6 / z));
    }
  }

  /** 目的地が画面外のとき、画面端に 🎯 と矢印で方向を示す。 */
  private createCompass(): Phaser.GameObjects.Container {
    const bg = this.add.circle(0, 0, 19, HEX.midnightNavy, 0.9);
    bg.setStrokeStyle(2.5, HEX.financeGold, 1);
    const icon = this.add.text(0, 0, '🎯', { fontSize: '17px' }).setOrigin(0.5);
    const arrow = this.add.triangle(0, 0, 0, -7, 12, 0, 0, 7, HEX.financeGold);
    arrow.setOrigin(0, 0);
    this.compassArrow = arrow;

    const c = this.add.container(0, 0, [arrow, bg, icon]);
    c.setScrollFactor(0).setDepth(950).setVisible(false);
    this.compass = c;
    return c;
  }

  private updateCompass(): void {
    const compass = this.compass;
    if (!compass) return;
    const dest = useGameStore.getState().destination;
    const city = dest ? CITY_BY_ID[dest] : undefined;
    if (!city) {
      compass.setVisible(false);
      return;
    }
    const cam = this.cameras.main;
    const v = cam.worldView;
    const pad = 40; // 画面内判定の余白
    const inside =
      city.x > v.x + pad / cam.zoom &&
      city.x < v.right - pad / cam.zoom &&
      city.y > v.y + pad / cam.zoom &&
      city.y < v.bottom - pad / cam.zoom;
    if (inside) {
      compass.setVisible(false);
      return;
    }

    // 目的地のスクリーン座標を画面端（マージン内）にクランプして矢印を向ける
    const sx = (city.x - v.x) * cam.zoom;
    const sy = (city.y - v.y) * cam.zoom;
    const m = 34;
    const w = this.scale.width;
    const h = this.scale.height;
    const cx = Phaser.Math.Clamp(sx, m, w - m);
    let cy = Phaser.Math.Clamp(sy, m + 56, h - m - 60); // 上下のUIを避ける
    // ミニマップと重なる位置ならその上へ逃がす
    const mm = this.minimapCam;
    if (mm && cx < mm.x + mm.width + 28 && cy > mm.y - 28) {
      cy = mm.y - 28;
    }
    compass.setPosition(cx, cy);
    compass.setVisible(true);
    const angle = Math.atan2(sy - cy, sx - cx);
    this.compassArrow?.setPosition(Math.cos(angle) * 24, Math.sin(angle) * 24);
    this.compassArrow?.setRotation(angle);
  }

  /** React 側のマップ操作ボタン（ズーム・現在地・目的地）を処理する。 */
  private setupMapCommands(): void {
    const cam = this.cameras.main;
    this.offMapCommand = onMapCommand((cmd) => {
      if (cmd.type === 'zoom') {
        const z = Phaser.Math.Clamp(
          cam.zoom * (cmd.delta > 0 ? 1.3 : 0.77),
          GameScene.MIN_ZOOM,
          GameScene.MAX_ZOOM,
        );
        cam.zoomTo(z, 180, 'Sine.easeInOut', true, (_c, progress) => {
          if (progress === 1) this.mapLayer?.applyLOD(z);
        });
      } else if (cmd.type === 'centerCity') {
        const city = CITY_BY_ID[cmd.cityId];
        if (city) cam.pan(city.x, city.y, 450, 'Sine.easeInOut');
      } else if (cmd.type === 'centerPlayer') {
        const s = useGameStore.getState();
        const me = s.players.find((p) => !p.isCpu) ?? s.players[0];
        const city = CITY_BY_ID[me.position];
        if (city) cam.pan(city.x, city.y, 450, 'Sine.easeInOut');
      }
    });
  }

  /** 左下にミニマップ（盤面全体）を表示する第2カメラ。 */
  private setupMinimap(): void {
    const { x, w } = GameScene.MM;
    const h = Math.round((w * BOARD_H) / BOARD_W);

    // 表示範囲インジケータ（ワールド座標・ミニマップにのみ描く）
    this.viewportGfx = this.add.graphics().setDepth(900);

    // ミニマップカメラ
    const mm = this.cameras.add(x, 0, w, h);
    mm.setBounds(0, 0, BOARD_W, BOARD_H);
    mm.setZoom(w / BOARD_W);
    mm.centerOn(BOARD_W / 2, BOARD_H / 2);
    mm.setBackgroundColor(0x0c1020);
    this.minimapCam = mm;

    // フレーム（画面固定 UI・uiCam が描く）
    this.mmFrame = this.add.graphics().setDepth(901);

    this.cameras.main.ignore(this.viewportGfx);
    this.layoutMinimap();
  }

  /** ミニマップの位置と枠を現在の画面サイズに合わせて配置する。 */
  private layoutMinimap(): void {
    const { x, w, margin } = GameScene.MM;
    const h = Math.round((w * BOARD_H) / BOARD_W);
    const y = this.scale.height - h - margin;
    this.minimapCam?.setPosition(x, y);
    const frame = this.mmFrame;
    if (frame) {
      frame.clear();
      frame.lineStyle(3, HEX.telegraphBlue, 0.9);
      frame.strokeRoundedRect(x, y, w, h, 8);
    }
  }

  /**
   * 画面固定 UI 専用のカメラ。scrollFactor(0) のオブジェクトもメインカメラの
   * zoom の影響を受けて位置がずれるため、zoom しない専用カメラで描画する。
   */
  private setupUiCamera(uiObjects: Phaser.GameObjects.GameObject[]): void {
    const ui = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    ui.setScroll(0, 0);
    this.uiCam = ui;

    // UI カメラには世界（地図・コマ・範囲枠）を描かせない
    const world = [
      this.mapLayer!.container,
      this.pieceLayer!.container,
      this.viewportGfx!,
    ];
    ui.ignore(world);
    // 世界カメラ（メイン・ミニマップ）には UI を描かせない
    this.cameras.main.ignore(uiObjects);
    this.minimapCam?.ignore(uiObjects);
  }

  /** キャンバスのリサイズ時：ミニマップと UI カメラを再配置する。 */
  private onResize(): void {
    this.layoutMinimap();
    this.uiCam?.setSize(this.scale.width, this.scale.height);
  }

  /**
   * ドラッグでパン、ホイールでカーソル位置基準ズーム、軽いタップで駅を選択。
   * ホバー中の駅は白リング＋pointer カーソルで示す。ミニマップで一気に移動。
   * タッチデバイスでは2本指ピンチでのズームにも対応する（実装タスク 2）。
   */
  private setupCameraControls(): void {
    const cam = this.cameras.main;
    const canvas = this.game.canvas;
    let dragging = false;
    let onMinimap = false;
    let moved = 0;
    canvas.style.cursor = 'grab';

    // ピンチズーム用の状態。2本指が同時に触れている間はパン／クリック判定を止める。
    let pinching = false;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    let pinchMidWorld = { x: 0, y: 0 };

    const inMinimap = (px: number, py: number) => {
      const c = this.minimapCam;
      return (
        !!c &&
        px >= c.x &&
        px <= c.x + c.width &&
        py >= c.y &&
        py <= c.y + c.height
      );
    };
    const jumpFromMinimap = (px: number, py: number) => {
      const c = this.minimapCam;
      if (!c) return;
      const wp = c.getWorldPoint(px, py);
      cam.centerOn(wp.x, wp.y);
    };

    /** 現在アクティブな（画面に触れている）ポインタを最大2本まで返す。 */
    const activePointers = (): Phaser.Input.Pointer[] => {
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;
      return [p1, p2].filter((p): p is Phaser.Input.Pointer => !!p && p.isDown);
    };

    const distanceOf = (a: Phaser.Input.Pointer, b: Phaser.Input.Pointer) =>
      Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y);
    const midpointOf = (a: Phaser.Input.Pointer, b: Phaser.Input.Pointer) => ({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    });

    /** 2本指の距離変化からズームし、指の中点を画面上の同じ位置に保つ。 */
    const updatePinch = () => {
      const pts = activePointers();
      if (pts.length < 2) return;
      const [a, b] = pts;
      const dist = Math.max(1, distanceOf(a, b));
      if (!pinching) {
        pinching = true;
        dragging = false; // 1本指パンとの競合を防ぐ
        pinchStartDist = dist;
        pinchStartZoom = cam.zoom;
        const mid = midpointOf(a, b);
        pinchMidWorld = cam.getWorldPoint(mid.x, mid.y);
        return;
      }
      const z = Phaser.Math.Clamp(
        pinchStartZoom * (dist / pinchStartDist),
        GameScene.MIN_ZOOM,
        GameScene.MAX_ZOOM,
      );
      cam.setZoom(z);
      cam.preRender();
      // ピンチ開始時に指の中点にあったワールド座標を、常に現在の中点へ再び合わせる
      const mid = midpointOf(a, b);
      const nowWorld = cam.getWorldPoint(mid.x, mid.y);
      cam.scrollX += pinchMidWorld.x - nowWorld.x;
      cam.scrollY += pinchMidWorld.y - nowWorld.y;
      this.mapLayer?.applyLOD(z);
    };

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (activePointers().length >= 2) {
        updatePinch();
        return;
      }
      if (inMinimap(p.x, p.y)) {
        onMinimap = true;
        jumpFromMinimap(p.x, p.y);
        return;
      }
      dragging = true;
      moved = 0;
      canvas.style.cursor = 'grabbing';
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (activePointers().length >= 2) {
        updatePinch();
        return;
      }
      if (!p.isDown) {
        this.updateHover(p);
        return;
      }
      if (pinching) return; // 指を1本離した直後の名残りイベントは無視
      if (onMinimap) {
        jumpFromMinimap(p.x, p.y);
        return;
      }
      if (!dragging) return;
      const dx = p.x - p.prevPosition.x;
      const dy = p.y - p.prevPosition.y;
      cam.scrollX -= dx / cam.zoom;
      cam.scrollY -= dy / cam.zoom;
      moved += Math.abs(dx) + Math.abs(dy);
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      canvas.style.cursor = this.hoverCityId ? 'pointer' : 'grab';
      if (activePointers().length >= 1) {
        // まだもう1本触れている＝ピンチの途中で1本離しただけなので継続
        return;
      }
      if (pinching) {
        // ピンチ終了。指を離した際のタップ判定（駅クリック等）を抑制する
        pinching = false;
        onMinimap = false;
        dragging = false;
        moved = 0;
        return;
      }
      if (onMinimap) {
        onMinimap = false;
        return;
      }
      dragging = false;
      if (moved < 8) {
        const wp = cam.getWorldPoint(p.x, p.y);
        const city = this.nearestCity(wp.x, wp.y, 24);
        if (!city) {
          useGameStore.getState().inspectCity(null); // 空クリックでポップアップを閉じる
        } else {
          this.handleCityClick(city.id);
        }
      }
    });
    this.input.on(
      'wheel',
      (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
        // カーソル位置の地点を保ったままズーム（地図アプリと同じ操作感）
        const before = cam.getWorldPoint(p.x, p.y);
        const z = Phaser.Math.Clamp(
          cam.zoom * (dy > 0 ? 0.88 : 1.14),
          GameScene.MIN_ZOOM,
          GameScene.MAX_ZOOM,
        );
        cam.setZoom(z);
        cam.preRender();
        const after = cam.getWorldPoint(p.x, p.y);
        cam.scrollX += before.x - after.x;
        cam.scrollY += before.y - after.y;
        this.mapLayer?.applyLOD(z);
      },
    );
  }

  /** マウス下の駅に白リングを出し、カーソルを pointer に切り替える。 */
  private updateHover(p: Phaser.Input.Pointer): void {
    const cam = this.cameras.main;
    if (inRect(p.x, p.y, this.minimapCam)) {
      this.setHover(null);
      return;
    }
    const wp = cam.getWorldPoint(p.x, p.y);
    const city = this.nearestCity(wp.x, wp.y, 22);
    this.setHover(city?.id ?? null);
  }

  private setHover(cityId: string | null): void {
    if (cityId === this.hoverCityId) return;
    this.hoverCityId = cityId;
    useGameStore.getState().setHoverCity(cityId); // 経路プレビューの強調に使う
    this.game.canvas.style.cursor = cityId ? 'pointer' : 'grab';
    this.hoverRing?.destroy();
    this.hoverRing = undefined;
    const city = cityId ? CITY_BY_ID[cityId] : undefined;
    if (!city) return;
    const ring = this.add.graphics({ x: city.x, y: city.y });
    ring.lineStyle(2.5, 0xffffff, 0.9);
    ring.strokeCircle(0, 0, MapLayer.NODE_RADIUS + 5);
    ring.setDepth(500);
    this.minimapCam?.ignore(ring); // 世界オブジェクトだがミニマップには不要
    this.uiCam?.ignore(ring);
    this.hoverRing = ring;
  }

  /**
   * 駅クリック：人間の move フェーズなら移動操作、それ以外は情報ポップアップ。
   *   - ハイライト ON で「残り歩数ちょうど」の到達先ならそこまで自動で進む
   *   - 隣接駅ならハイライトの有無に関わらず 1 マス移動
   *   - それ以外（遠い駅・CPU の手番など）は情報ポップアップを開く
   */
  private handleCityClick(cityId: string): void {
    const st = useGameStore.getState();
    const canMove =
      st.phase === 'move' &&
      !st.players[st.currentPlayerIndex]?.isCpu &&
      st.pendingSteps.length === 0;

    if (canMove) {
      if (st.highlightOn) {
        const opt = st.reachableNow().find((o) => o.dest === cityId);
        if (opt) {
          st.moveAlongPath(opt.path.slice(1));
          return;
        }
      }
      const from = st.players[st.currentPlayerIndex].position;
      if (neighborsOf(from).includes(cityId)) {
        st.moveStep(cityId);
        return;
      }
    }
    st.inspectCity(cityId);
  }

  /** ワールド座標に最も近い駅（しきい値内）を返す。 */
  private nearestCity(x: number, y: number, maxDist: number) {
    let best: (typeof CITIES)[number] | null = null;
    let bestD = maxDist * maxDist;
    for (const c of CITIES) {
      const dx = c.x - x;
      const dy = c.y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }
}

/** スクリーン座標がカメラ矩形内か。 */
function inRect(
  px: number,
  py: number,
  c?: Phaser.Cameras.Scene2D.Camera,
): boolean {
  return (
    !!c && px >= c.x && px <= c.x + c.width && py >= c.y && py <= c.y + c.height
  );
}
