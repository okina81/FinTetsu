import * as THREE from 'three';

/** 縁取り文字のスプライト（駅名札・残りマス数）。 */
export class TextSprite {
  readonly sprite: THREE.Sprite;
  private readonly canvas = document.createElement('canvas');
  private readonly tex: THREE.CanvasTexture;
  private text = '';

  constructor(
    private readonly style: {
      px: number;
      /** ワールドでの高さ。 */
      height: number;
      color: string;
      stroke?: string;
      /** 角丸の札の背景色。 */
      plate?: string;
      font?: string;
      /** 札のふちの色（なければ白）。 */
      rim?: string;
    },
  ) {
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.tex,
        transparent: true,
        depthTest: false,
      }),
    );
    this.sprite.renderOrder = 10;
  }

  /** 描いた絵（ほかの絵にまとめるとき用）。 */
  get image(): HTMLCanvasElement {
    return this.canvas;
  }

  set(text: string): this {
    if (text === this.text) return this;
    this.text = text;
    const { px, height, color, stroke, plate } = this.style;
    const font = `800 ${px}px ${this.style.font ?? '"M PLUS Rounded 1c", sans-serif'}`;
    const ctx = this.canvas.getContext('2d')!;
    ctx.font = font;
    const padX = px * (plate ? 0.5 : 0.25);
    this.canvas.width = Math.ceil(ctx.measureText(text).width + padX * 2);
    this.canvas.height = Math.ceil(px * 1.45);
    const { width: w, height: h } = this.canvas;
    if (plate) {
      ctx.fillStyle = this.style.rim ?? '#ffffff';
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, h * 0.32);
      ctx.fill();
      ctx.fillStyle = plate;
      ctx.beginPath();
      ctx.roundRect(
        px * 0.09,
        px * 0.09,
        w - px * 0.18,
        h - px * 0.18,
        h * 0.26,
      );
      ctx.fill();
    }
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = px * 0.24;
      ctx.strokeText(text, w / 2, h * 0.53);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, w / 2, h * 0.53);
    // 大きさが変わったテクスチャは作り直させる
    this.tex.dispose();
    this.tex.needsUpdate = true;
    this.sprite.scale.set((height * w) / h, height, 1);
    return this;
  }

  dispose(): void {
    this.tex.dispose();
    this.sprite.material.dispose();
  }
}

/**
 * 動かない札を 1 枚の絵にまとめ、1 回で描く。いつもカメラの方を向く。
 * 元の札は、絵を写したら捨てる。
 */
export function mergeLabels(list: TextSprite[]): THREE.Mesh {
  const W = 2048;
  const GAP = 8;
  let x = 0;
  let y = 0;
  let row = 0;
  const spots = list.map((l) => {
    const { width: w, height: h } = l.image;
    if (x + w > W) [x, y, row] = [0, y + row + GAP, 0];
    const at = { x, y, w, h };
    x += w + GAP;
    row = Math.max(row, h);
    return at;
  });
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = y + row;
  const ctx = canvas.getContext('2d')!;
  const pos: number[] = [];
  const off: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  list.forEach((l, i) => {
    const s = spots[i];
    ctx.drawImage(l.image, s.x, s.y);
    const { position: p, scale } = l.sprite;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      pos.push(p.x, p.y, p.z);
      off.push((u - 0.5) * scale.x, (v - 0.5) * scale.y);
      uv.push((s.x + u * s.w) / W, 1 - (s.y + (1 - v) * s.h) / canvas.height);
    }
    const k = i * 4;
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    l.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('off', new THREE.Float32BufferAttribute(off, 2));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 off;')
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.);
        mvPosition.xy += off;
        gl_Position = projectionMatrix * mvPosition;`,
      );
  };
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}
