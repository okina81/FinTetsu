import * as THREE from 'three';
import { enrich } from './shading';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Blender 製アセット（public/models/board.glb）の読み込みと取り出し。
 * 色と陰影は頂点カラーに焼いてあり、材質は次の 7 つだけ：
 *   Vtx  … そのまま表示
 *   Pine … 針葉樹。冬に雪をかぶる
 *   Gloss … 映り込みのある金属・ガラス
 *   Glow … 夜に灯る窓と灯り
 *   Team … 会社カラーを掛ける
 *   Leaf … 季節の色を掛ける
 *   Tint … マスの種類の色を掛ける
 */
/** インスタンスを分ける区画の一辺（ワールド長）。 */
const CHUNK = 28;
/** 焼きこむときの区画の一辺。 */
const BAKE = 20;

type Slot = 'Vtx' | 'Team' | 'Leaf' | 'Tint' | 'Pine' | 'Gloss' | 'Glow';

export class Assets {
  private readonly parts = new Map<
    string,
    { geometry: THREE.BufferGeometry; slot: Slot }[]
  >();
  readonly vtx = enrich(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
    { frost: 1.3 },
  );
  /** 季節で color を塗り替える共有材質。 */
  readonly leaf = enrich(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    { sway: true },
  );
  private readonly pine = enrich(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    { sway: true, frost: 0.9 },
  );
  private readonly gloss = enrich(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.2,
      metalness: 0.62,
    }),
  );
  private readonly glow = enrich(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.25,
    }),
    { glow: true },
  );
  /** 映り込みを強めた材質と、昼の強さ。 */
  private readonly shiny: [THREE.MeshStandardMaterial, number][] = [];
  private env: THREE.Texture | null = null;
  private dim = 1;
  private readonly tinted = new Map<string, THREE.MeshStandardMaterial>();

  static async load(): Promise<Assets> {
    const url = `${import.meta.env.BASE_URL}models/board.glb`;
    const gltf = await new GLTFLoader().loadAsync(url);
    const a = new Assets();
    for (const root of gltf.scene.children) {
      const list: { geometry: THREE.BufferGeometry; slot: Slot }[] = [];
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          list.push({
            geometry: o.geometry,
            slot: (o.material as THREE.Material).name as Slot,
          });
        }
      });
      a.parts.set(root.name, list);
    }
    return a;
  }

  private materialFor(slot: Slot, color?: string): THREE.Material {
    if (slot === 'Vtx') return this.vtx;
    if (slot === 'Leaf') return this.leaf;
    if (slot === 'Pine') return this.pine;
    if (slot === 'Gloss') return this.gloss;
    if (slot === 'Glow') return this.glow;
    const key = `${slot}:${color ?? '#ffffff'}`;
    let m = this.tinted.get(key);
    if (!m) {
      const team = slot === 'Team';
      const look = {
        vertexColors: true,
        roughness: team ? 0.34 : 0.45,
        color: color ?? '#ffffff',
      };
      // 会社の色は、つやのある塗装に見せる
      m = enrich(
        team
          ? new THREE.MeshPhysicalMaterial({
              ...look,
              clearcoat: 0.8,
              clearcoatRoughness: 0.12,
            })
          : new THREE.MeshStandardMaterial(look),
      );
      if (team) this.polish(m, 0.26);
      this.tinted.set(key, m);
    }
    return m;
  }

  private polish(m: THREE.MeshStandardMaterial, k: number): void {
    m.envMap = this.env;
    m.envMapIntensity = k * this.dim;
    this.shiny.push([m, k]);
  }

  /** 金属・ガラス・塗装に、まわりの景色を映す。 */
  reflect(env: THREE.Texture): void {
    this.env = env;
    this.polish(this.gloss, 0.95);
    this.polish(this.glow, 0.6);
  }

  /** 夜は映り込みを弱める。 */
  setNight(night: number): void {
    this.dim = 1 - night * 0.68;
    for (const [m, k] of this.shiny) m.envMapIntensity = k * this.dim;
  }

  private partsOf(name: string) {
    const p = this.parts.get(name);
    if (!p) throw new Error(`アセットが見つかりません: ${name}`);
    return p;
  }

  /** 1 体ぶんのメッシュを作る（ジオメトリ・材質は共有）。 */
  make(name: string, color?: string): THREE.Group {
    const g = new THREE.Group();
    for (const p of this.partsOf(name)) {
      const m = new THREE.Mesh(p.geometry, this.materialFor(p.slot, color));
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }

  /** 毎フレーム動かす小物用の、まとめ描きメッシュ（部品ごとに 1 つ）。 */
  pool(name: string, n: number): THREE.InstancedMesh[] {
    return this.partsOf(name).map((p) => {
      const m = new THREE.InstancedMesh(
        p.geometry,
        this.materialFor(p.slot),
        n,
      );
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      return m;
    });
  }

  /** 同じ形を大量に置く。colors を渡すと Tint / Team 部分を 1 体ずつ塗る。 */
  instanced(
    name: string,
    matrices: THREE.Matrix4[],
    opts: { colors?: string[]; cast?: boolean } = {},
  ): THREE.Group {
    const g = new THREE.Group();
    // 区画ごとに分けておくと、画面外の区画がまるごと描画対象から外れる
    const chunks = new Map<string, number[]>();
    matrices.forEach((m, i) => {
      const k = `${Math.floor(m.elements[12] / CHUNK)},${Math.floor(m.elements[14] / CHUNK)}`;
      const l = chunks.get(k);
      if (l) l.push(i);
      else chunks.set(k, [i]);
    });
    const c = new THREE.Color();
    for (const p of this.partsOf(name)) {
      const paint =
        opts.colors && (p.slot === 'Tint' || p.slot === 'Team')
          ? opts.colors
          : null;
      for (const ids of chunks.values()) {
        const m = new THREE.InstancedMesh(
          p.geometry,
          this.materialFor(p.slot),
          ids.length,
        );
        ids.forEach((id, i) => {
          m.setMatrixAt(i, matrices[id]);
          if (paint) m.setColorAt(i, c.set(paint[id]));
        });
        m.computeBoundingSphere();
        m.castShadow = opts.cast ?? true;
        m.receiveShadow = true;
        g.add(m);
      }
    }
    return g;
  }

  /**
   * 動かない品物を、区画と材質ごとに 1 つの形へ焼きこむ。種類がいくら
   * 多くても描画回数が増えず、画面の外の区画はまるごと省かれる。
   */
  baked(items: BatchItem[], cast = true): THREE.Group {
    const group = new THREE.Group();
    const bins = new Map<
      string,
      { slot: Slot; at: [number, number]; list: Baked[] }
    >();
    for (const it of items) {
      const cx = Math.floor(it.m.elements[12] / BAKE);
      const cz = Math.floor(it.m.elements[14] / BAKE);
      for (const p of this.partsOf(it.name)) {
        const key = `${p.slot},${cx},${cz}`;
        let bin = bins.get(key);
        if (!bin) {
          const at: [number, number] = [(cx + 0.5) * BAKE, (cz + 0.5) * BAKE];
          bins.set(key, (bin = { slot: p.slot, at, list: [] }));
        }
        const paint = p.slot === 'Tint' || p.slot === 'Team';
        bin.list.push({
          geometry: p.geometry,
          m: it.m,
          color: paint ? it.color : undefined,
        });
      }
    }
    for (const { slot, at, list } of bins.values()) {
      const mesh = new THREE.Mesh(bake(list, at), this.materialFor(slot));
      mesh.position.set(at[0], 0, at[1]);
      // 窓や金具の影は、本体の影に隠れて見えない
      mesh.castShadow = cast && slot !== 'Glow' && slot !== 'Gloss';
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  /** ちがう形をまとめて描く（材質ごとに 1 ドロー）。 */
  batch(items: BatchItem[], cast = true): Batch {
    return new Batch(
      items,
      (n) => this.partsOf(n),
      (s) => this.materialFor(s),
      cast,
    );
  }

  dispose(): void {
    for (const list of this.parts.values())
      for (const p of list) p.geometry.dispose();
    this.vtx.dispose();
    for (const m of [this.leaf, this.pine, this.gloss, this.glow]) m.dispose();
    for (const m of this.tinted.values()) m.dispose();
  }
}

type Baked = {
  geometry: THREE.BufferGeometry;
  m: THREE.Matrix4;
  color?: string;
};

/** 置き場所と色を頂点に書きこんで、1 つの形にする。 */
function bake(list: Baked[], [ox, oz]: [number, number]): THREE.BufferGeometry {
  const n = list.reduce((k, b) => k + b.geometry.attributes.position.count, 0);
  const pos = new Float32Array(n * 3);
  const nor = new Int8Array(n * 4);
  const col = new Uint16Array(n * 4).fill(65535);
  const idx = new Uint32Array(
    list.reduce((k, b) => k + b.geometry.index!.count, 0),
  );
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const c = new THREE.Color();
  let at = 0;
  let k = 0;
  for (const b of list) {
    const { position, normal, color } = b.geometry.attributes;
    nm.getNormalMatrix(b.m);
    c.set(b.color ?? '#ffffff');
    for (let i = 0; i < position.count; i++) {
      const o = at + i;
      v.fromBufferAttribute(position, i).applyMatrix4(b.m);
      pos.set([v.x - ox, v.y, v.z - oz], o * 3);
      v.fromBufferAttribute(normal, i).applyNormalMatrix(nm);
      nor.set([v.x * 127, v.y * 127, v.z * 127], o * 4);
      col[o * 4] = color.getX(i) * c.r * 65535;
      col[o * 4 + 1] = color.getY(i) * c.g * 65535;
      col[o * 4 + 2] = color.getZ(i) * c.b * 65535;
    }
    const src = b.geometry.index!;
    for (let i = 0; i < src.count; i++) idx[k++] = src.getX(i) + at;
    at += position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

export type BatchItem = { name: string; m: THREE.Matrix4; color?: string };
type Part = { geometry: THREE.BufferGeometry; slot: Slot };

/**
 * 種類の多い小物の一括描画。形がちがっても材質が同じなら 1 ドローにまとまり、
 * 画面の外のものは 1 つずつ省かれる。
 */
export class Batch {
  readonly group = new THREE.Group();
  /** 品物ごとの、描画メッシュと中での番号。 */
  private readonly refs: [THREE.BatchedMesh, number][][];

  constructor(
    items: BatchItem[],
    partsOf: (name: string) => Part[],
    material: (slot: Slot) => THREE.Material,
    cast: boolean,
  ) {
    this.refs = items.map(() => []);
    const names = [...new Set(items.map((i) => i.name))];
    const slots = new Set(names.flatMap((n) => partsOf(n).map((p) => p.slot)));
    const c = new THREE.Color();
    for (const slot of slots) {
      const own = (n: string) => partsOf(n).filter((p) => p.slot === slot);
      const geos = names.flatMap(own).map((p) => p.geometry);
      const count = items.reduce((k, i) => k + own(i.name).length, 0);
      const mesh = new THREE.BatchedMesh(
        count,
        geos.reduce((k, g) => k + g.attributes.position.count, 0),
        geos.reduce((k, g) => k + g.index!.count, 0),
        material(slot),
      );
      mesh.sortObjects = false;
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      const ids = new Map(geos.map((g) => [g, mesh.addGeometry(g)]));
      items.forEach((it, i) => {
        for (const p of own(it.name)) {
          const id = mesh.addInstance(ids.get(p.geometry)!);
          mesh.setMatrixAt(id, it.m);
          if (slot === 'Tint' || slot === 'Team')
            mesh.setColorAt(id, c.set(it.color ?? '#ffffff'));
          this.refs[i].push([mesh, id]);
        }
      });
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
  }

  /** i 番めの品物を出し入れする。 */
  show(i: number, on: boolean): void {
    for (const [mesh, id] of this.refs[i]) mesh.setVisibleAt(id, on);
  }

  /** i 番めの品物を動かす。 */
  move(i: number, m: THREE.Matrix4): void {
    for (const [mesh, id] of this.refs[i]) mesh.setMatrixAt(id, m);
  }

  dispose(): void {
    for (const o of this.group.children) (o as THREE.BatchedMesh).dispose();
  }
}

/** 位置・向き・大きさから行列を作る。 */
export function place(
  x: number,
  y: number,
  z: number,
  rotY = 0,
  scale = 1,
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(scale, scale, scale),
  );
}
