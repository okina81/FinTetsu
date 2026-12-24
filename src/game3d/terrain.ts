import * as THREE from 'three';
import { COASTLINE, GRID_COLS, GRID_ROWS } from '@/game/boardData';
import { CITIES, NODES, NODE_BY_ID, ROUTES } from '@/game/mapData';
import type { Season } from '@/game/calendar';
import { Assets, place, type BatchItem } from './assets';
import { UNIT, hash2, scatter } from './coords';
import { Relief } from './relief';
import { planSquares, type Nook } from './squarePlan';
import { Squares } from './squares';
import { env, enrich, NOISE } from './shading';

type City = (typeof CITIES)[number];

export const STATION_COLOR = {
  urban: '#7fc4f5',
  agriculture: '#a5dc7a',
  rural: '#f7c079',
} as const;

/** 山を覆う森の色。 */
const FOREST: Record<Season, string> = {
  spring: '#63ad4e',
  summer: '#3f9440',
  autumn: '#c0632a',
  winter: '#6f8f7c',
};
/** 雪線（低いほど山が白い）と、平地に積もる雪。 */
const SNOW: Record<Season, [line: number, frost: number]> = {
  spring: [1.75, 0],
  summer: [2.7, 0],
  autumn: [2.05, 0],
  winter: [0.55, 0.65],
};

const LEAF_COLOR: Record<Season, string> = {
  spring: '#ffa3c4',
  summer: '#4fb545',
  autumn: '#f08a2c',
  winter: '#e8f1f5',
};

/** 名所・名物と、その最寄り駅。 */
const LANDMARKS: [name: string, stations: string[], scale: number][] = [
  ['castle', ['himeji', 'kumamoto', 'nagoya', 'osaka', 'aizu', 'matsue'], 0.85],
  ['tower', ['tokyo'], 1],
  ['clock_tower', ['sapporo'], 0.95],
  ['ferris', ['yokohama'], 0.9],
  ['port_tower', ['kobe'], 0.95],
  ['volcano', ['kagoshima'], 0.72],
  ['shuri', ['naha'], 0.85],
  ['pagoda', ['kyoto', 'yamaguchi'], 0.85],
  ['torii', ['hiroshima', 'ise', 'utsunomiya'], 0.9],
  ['church', ['nagasaki', 'hakodate'], 0.9],
  ['gassho', ['takayama', 'toyama'], 0.95],
  ['deer', ['nara'], 0.95],
  ['dino', ['fukui'], 0.95],
  ['camel', ['tottori'], 0.9],
  ['crab', ['wakkanai', 'kushiro', 'sakata'], 0.85],
  ['ramen', ['fukuoka', 'asahikawa', 'takamatsu', 'morioka'], 0.85],
  ['fugu', ['shimonoseki'], 0.9],
  ['sake', ['niigata', 'akita', 'kochi'], 0.85],
  ['cow', ['obihiro', 'furano', 'miyazaki'], 0.95],
  ['apple', ['aomori', 'hirosaki', 'nagano'], 1],
  ['turbine', ['tomakomai', 'choshi', 'hamada', 'rumoi'], 0.95],
  ['lighthouse', ['choshi', 'wakkanai', 'nemuro', 'shingu', 'tateyama'], 0.85],
  ['onsen', ['shirahama', 'ibusuki', 'oita', 'kanazawa'], 0.85],
  ['snowman', ['sapporo', 'mombetsu'], 0.85],
];

/** 地面テクスチャの 1 マスあたりの画素数。 */
const PX = 32;
const W = GRID_COLS * PX;
const H = GRID_ROWS * PX;

function inRing(x: number, y: number, r: [number, number][]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      c = !c;
  }
  return c;
}
export const isLand = (col: number, row: number): boolean =>
  COASTLINE.some((r) => inRing(col, row, r));

function tracePaths(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  for (const r of COASTLINE) {
    r.forEach(([x, y], i) =>
      i ? ctx.lineTo(x * PX, y * PX) : ctx.moveTo(x * PX, y * PX),
    );
    ctx.closePath();
  }
}

/** この数までの小物は、種類をまたいで一括で描く。 */
const FEW = 240;

/** 陸・海・線路・マス・景色。季節で塗り替わる。 */
export class Terrain {
  readonly group = new THREE.Group();
  /** 置いた景色の一覧（動く部品を後から重ねるのに使う）。 */
  readonly spots = new Map<string, THREE.Matrix4[]>();
  private readonly relief: Relief;
  private readonly taken = new Set<string>();
  private readonly groundMat: THREE.MeshStandardMaterial;
  private glowPools!: THREE.InstancedMesh;
  private readonly ground = document.createElement('canvas');
  private readonly groundTex: THREE.CanvasTexture;
  private readonly sea: THREE.ShaderMaterial;
  private season: Season | null = null;
  /** マスと、そのまわりの建物・小物。 */
  readonly squares: Squares;
  readonly plan = planSquares();
  /** 空き地に置く小物の場所。 */
  private readonly lots: Nook[] = [];
  /** 数の少ない小物。マスの建物といっしょに一括で描く。 */
  private readonly few: BatchItem[] = [];
  /** 駅・家・ビル。区画ごとに 1 つの形へまとめて描く。 */
  private readonly town: BatchItem[] = [];

  constructor(private readonly assets: Assets) {
    this.ground.width = W;
    this.ground.height = H;
    this.groundTex = new THREE.CanvasTexture(this.ground);
    this.groundTex.colorSpace = THREE.SRGBColorSpace;
    this.groundTex.anisotropy = 4;
    this.groundMat = enrich(
      new THREE.MeshStandardMaterial({ map: this.groundTex, roughness: 1 }),
      { ground: true },
    );
    this.sea = this.buildSea();
    this.buildLand();
    this.buildTracks();
    const flats = this.placeLandmarks();
    this.relief = new Relief(flats);
    this.group.add(
      this.relief.build(
        enrich(
          new THREE.MeshStandardMaterial({ map: this.groundTex, roughness: 1 }),
          { relief: true },
        ),
      ),
    );
    this.buildScenery();
    this.squares = new Squares(
      assets,
      this.plan,
      this.lots,
      {
        isLand,
        height: (c, r) => this.relief.height(c, r),
      },
      this.few,
    );
    this.spots.set('spa_steam', this.squares.steam);
    this.group.add(this.squares.group);
    this.buildGlowPools();
  }

  // ------------------------------------------------------------ 陸
  private buildLand(): void {
    const shapes = COASTLINE.map(
      (r) => new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y))),
    );
    const geo = new THREE.ExtrudeGeometry(shapes, {
      depth: 0.5,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    // 押し出し（+z）を下向きに倒し、上面を y=0 に合わせる
    geo.rotateX(Math.PI / 2);
    geo.scale(UNIT, UNIT * 0.5, UNIT);
    geo.computeBoundingBox();
    geo.translate(0, -geo.boundingBox!.max.y, 0);
    const pos = geo.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) / (GRID_COLS * UNIT);
      uv[i * 2 + 1] = 1 - pos.getZ(i) / (GRID_ROWS * UNIT);
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const land = new THREE.Mesh(geo, [
      this.groundMat,
      enrich(
        new THREE.MeshStandardMaterial({ color: '#e3c88d', roughness: 1 }),
      ),
    ]);
    land.receiveShadow = true;
    this.group.add(land);
  }

  /** 地面を塗る：草地のむら → 畑の区画 → 砂浜 → 冬は北と日本海側から雪。 */
  private paintGround(season: Season): void {
    const ctx = this.ground.getContext('2d')!;
    const base = {
      spring: ['#a6cf7c', '#98c56f', '#b4d88c'],
      summer: ['#8bc068', '#7eb55c', '#9acb77'],
      autumn: ['#cfc765', '#c2b154', '#ddd37b'],
      winter: ['#a9bd8a', '#99b07e', '#b8c99a'],
    }[season];
    ctx.fillStyle = base[0];
    ctx.fillRect(0, 0, W, H);
    for (let r = 0; r < GRID_ROWS; r++)
      for (let c = 0; c < GRID_COLS; c++) {
        const h = hash2(c, r, 3);
        ctx.fillStyle = base[h < 0.5 ? 1 : 2];
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.ellipse(
          (c + h) * PX,
          (r + hash2(c, r, 4)) * PX,
          PX * (0.4 + h * 0.6),
          PX * (0.3 + hash2(c, r, 5) * 0.5),
          h * 3,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    ctx.globalAlpha = 1;
    if (season === 'winter') {
      const snow = ctx.createLinearGradient(
        W * 0.25,
        H * 0.28,
        W * 0.62,
        H * 0.75,
      );
      snow.addColorStop(0, 'rgba(226,236,246,0.97)');
      snow.addColorStop(0.45, 'rgba(226,236,246,0.8)');
      snow.addColorStop(1, 'rgba(226,236,246,0.12)');
      ctx.fillStyle = snow;
      ctx.fillRect(0, 0, W, H);
    }
    // 線路とマスの足もとは明るい土にして、マスを景色から浮かせる
    ctx.lineCap = 'round';
    ctx.strokeStyle = ctx.fillStyle =
      season === 'winter' ? '#e9e6da' : '#ecdfb4';
    ctx.lineWidth = PX * 0.44;
    ctx.beginPath();
    for (const { from, to } of ROUTES) {
      const [a, b] = [NODE_BY_ID[from], NODE_BY_ID[to]];
      ctx.moveTo(a.col * PX, a.row * PX);
      ctx.lineTo(b.col * PX, b.row * PX);
    }
    ctx.stroke();
    for (const n of NODES) {
      ctx.beginPath();
      ctx.arc(n.col * PX, n.row * PX, PX * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineJoin = 'round';
    tracePaths(ctx);
    ctx.strokeStyle = '#f6e3ab';
    ctx.lineWidth = PX * 0.5;
    ctx.stroke();
    ctx.strokeStyle = '#fff3cd';
    ctx.lineWidth = PX * 0.22;
    ctx.stroke();
    this.groundTex.needsUpdate = true;
  }

  // ------------------------------------------------------------ 海
  private buildSea(): THREE.ShaderMaterial {
    // 海岸からの近さをぼかしで作り、浅瀬の色と波打ちぎわに使う
    const PAD = 40;
    /** 引いたカメラで海の切れ目が見えないように、海だけ広げる倍率。 */
    const SEA = 2.4;
    const S = 8;
    const cv = document.createElement('canvas');
    cv.width = (GRID_COLS + PAD * 2) * S;
    cv.height = (GRID_ROWS + PAD * 2) * S;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.translate(PAD * S, PAD * S);
    ctx.scale(S / PX, S / PX);
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgb(9,9,9)';
    // 太さを変えて重ね描き＝簡易の距離場（ブラウザ差のある filter を避ける）
    for (let i = 1; i <= 26; i++) {
      tracePaths(ctx);
      ctx.lineWidth = i * PX * 0.17;
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...env,
        uShore: { value: tex },
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uSunC: { value: new THREE.Color() },
        uSky: { value: new THREE.Color() },
        uLight: { value: 1 },
        uFog: { value: new THREE.Vector2(100, 300) },
      },
      vertexShader: `
        varying vec2 vUv; varying vec3 vW;
        void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz;
          gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `
        uniform sampler2D uShore; uniform float uTime,uNight,uCloud,uLight; uniform vec2 uFog;
        uniform vec3 uSun,uSunC,uSky; varying vec2 vUv; varying vec3 vW;
        ${NOISE}
        float wave(vec2 p){ float t=uTime;
          return sin(dot(p,vec2(.9,.4))*1.3+t*1.1)*.30 + sin(dot(p,vec2(-.5,1.))*2.1+t*1.5)*.16
               + vnoise(p*1.6+vec2(t*.35,-t*.25))*.55 + vnoise(p*4.2-vec2(t*.6,t*.4))*.22; }
        void main(){
          float s=texture2D(uShore,vUv).r; vec2 p=vW.xz;
          float e=.08, w0=wave(p);
          vec3 n=normalize(vec3((w0-wave(p+vec2(e,0.)))*.55, e*3.2, (w0-wave(p+vec2(0.,e)))*.55));
          vec3 v=normalize(cameraPosition-vW);
          vec3 deep=vec3(.02,.21,.50), mid=vec3(.03,.38,.70), shoal=vec3(.13,.66,.72);
          vec3 col=mix(deep,mid,smoothstep(0.,.45,s)+.12*vnoise(p*.12));
          col=mix(col,shoal,smoothstep(.4,.95,s));
          // 浅瀬の底に落ちる光の網目
          float c1=vnoise(p*1.1+vec2(uTime*.22,uTime*.13)), c2=vnoise(p*1.4-vec2(uTime*.17,uTime*.2));
          col+=smoothstep(.07,0.,abs(c1-c2))*mix(.03,.14,smoothstep(.2,.8,s));
          col*=uLight*(.82+.36*n.y*max(0.,dot(n,uSun)));
          // 空の映り込みと日差しのきらめき
          float fr=pow(1.-max(0.,dot(n,v)),4.);
          col=mix(col,uSky,.10+fr*.6);
          float sp=pow(max(0.,dot(n,normalize(uSun+v))),220.);
          col+=uSunC*sp*1.8;
          col+=uSunC*step(.985,h21(floor(p*5.)+floor(uTime*2.)))*smoothstep(.45,.75,w0)*.25*(1.-uNight*.6);
          // 岸へ寄せる白波
          float w=fract(s*2.4-uTime*.12+vnoise(p*.9)*.25);
          float foam=smoothstep(.0,.05,w)*smoothstep(.2,.08,w)*smoothstep(.38,.8,s);
          foam=max(foam*(.6+.4*vnoise(p*7.)), smoothstep(.93,.99,s)*.8);
          col=mix(col,vec3(.95,.99,1.)*max(uLight,.25),foam*.8);
          col*=1.-uCloud*(1.-uNight)*cloudShade(p,uTime);
          col=mix(col,uSky,smoothstep(uFog.x,uFog.y,distance(cameraPosition,vW)));
          gl_FragColor=vec4(col,1.);
          #include <colorspace_fragment>
        }`,
    });
    const geo = new THREE.PlaneGeometry(
      (GRID_COLS + PAD * 2) * UNIT * SEA,
      (GRID_ROWS + PAD * 2) * UNIT * SEA,
    );
    // 海岸の絵は元の広さのまま。その外は、はしの色（沖）がのびる
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(
        i,
        (uv.getX(i) - 0.5) * SEA + 0.5,
        (uv.getY(i) - 0.5) * SEA + 0.5,
      );
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.set((GRID_COLS * UNIT) / 2, -0.34, (GRID_ROWS * UNIT) / 2);
    this.group.add(m);
    return mat;
  }

  // ------------------------------------------------------------ 線路とマス
  private buildTracks(): void {
    const tracks: THREE.Matrix4[] = [];
    const piers: THREE.Matrix4[] = [];
    for (const r of ROUTES) {
      const a = NODE_BY_ID[r.from];
      const b = NODE_BY_ID[r.to];
      const c = (a.col + b.col) / 2;
      const w = (a.row + b.row) / 2;
      const rot = a.row === b.row ? 0 : Math.PI / 2;
      tracks.push(place(c * UNIT, 0, w * UNIT, rot));
      for (const [pc, pr] of [
        [c, w],
        [a.col, a.row],
        [b.col, b.row],
      ])
        if (!isLand(pc, pr)) piers.push(place(pc * UNIT, 0, pr * UNIT, rot));
    }
    this.group.add(this.assets.instanced('track', tracks, { cast: false }));
    this.group.add(this.assets.instanced('pier', piers, { cast: false }));

    // 駅舎は土地がらで 4 種類：大都市・街・農村・山里
    const kinds = {
      station_grand: (c: City) => c.type === 'urban' && c.population > 75,
      station_urban: (c: City) => c.type === 'urban' && c.population <= 75,
      station_farm: (c: City) => c.type === 'agriculture',
      station_rural: (c: City) => c.type === 'rural',
    };
    for (const c of CITIES) {
      const kind = Object.entries(kinds).find(([, is]) => is(c))!;
      this.town.push({
        name: kind[0],
        m: place(c.x * UNIT, 0, c.y * UNIT),
        color: STATION_COLOR[c.type],
      });
    }
  }

  // ------------------------------------------------------------ 景色
  private put(name: string, m: THREE.Matrix4): void {
    const l = this.spots.get(name);
    if (l) l.push(m);
    else this.spots.set(name, [m]);
  }

  /** 名所と名物。駅のすぐ近くの空きマスに置き、そのまわりを平らにする。 */
  private placeLandmarks(): { col: number; row: number; r: number }[] {
    const { taken } = this;
    for (const n of NODES) taken.add(`${n.col},${n.row}`);
    const flats: { col: number; row: number; r: number }[] = [];
    for (const { at } of this.plan.special)
      taken.add(`${Math.round(at.col)},${Math.round(at.row)}`);
    taken.add('37,41'); // 富士山（実際の緯度経度に一番近いマス）
    this.put('fuji', place(37 * UNIT, 0, 41.1 * UNIT, 0, 0.68));
    flats.push({ col: 37, row: 41.1, r: 0.75 });
    for (const [name, ids, scale] of LANDMARKS)
      for (const id of ids) {
        const s = NODE_BY_ID[id];
        let best: { c: number; r: number; d: number } | null = null;
        for (let dr = -3; dr <= 3; dr++)
          for (let dc = -3; dc <= 3; dc++) {
            const c = s.col + dc;
            const r = s.row + dr;
            if (taken.has(`${c},${r}`) || !isLand(c, r)) continue;
            const d = Math.hypot(dc, dr) + (dr > 0 ? 0.3 : 0);
            if (!best || d < best.d) best = { c, r, d };
          }
        if (!best) continue;
        taken.add(`${best.c},${best.r}`);
        this.put(name, place(best.c * UNIT, 0, best.r * UNIT, 0, scale));
        flats.push({ col: best.c, row: best.r, r: 0.52 });
      }
    // 大きな町のまわりは家やビルを建てるので平らに
    for (const c of CITIES)
      if (c.type === 'urban') flats.push({ col: c.x, row: c.y, r: 1.35 });
    // 特別なマスの建物と、マスのわきの小物の足もと
    for (const { at } of this.plan.special) flats.push({ ...at, r: 0.42 });
    for (const { main } of this.plan.plain) flats.push({ ...main, r: 0.16 });
    return flats;
  }

  private buildScenery(): void {
    const { taken, relief } = this;
    const at = (name: string, c: number, r: number, rot: number, k: number) =>
      this.put(
        name,
        place(c * UNIT, relief.height(c, r) - 0.02, r * UNIT, rot, k),
      );
    const free = (c: number, r: number, gap: number) =>
      relief.clear(c, r) > gap && relief.inland(c, r) > 0.22;

    // ---- 街並み：都市ほど密に、中心ほど高く
    const built: [number, number][] = [];
    const roomy = (c: number, r: number, d: number) =>
      built.every(([x, y]) => Math.hypot(x - c, y - r) > d);
    for (const [i, city] of CITIES.entries()) {
      const urban = city.type === 'urban';
      const want = urban ? 7 + Math.round(city.population / 13) : 4;
      let n = 0;
      for (let k = 0; k < 90 && n < want; k++) {
        const a = hash2(i, k, 50) * Math.PI * 2;
        const d = 0.5 + hash2(i, k, 51) * (urban ? 1.25 : 0.9);
        const c = city.x + Math.cos(a) * d;
        const r = city.y + Math.sin(a) * d;
        if (this.onTrack(c, r) || !isLand(c, r)) continue;
        if (relief.inland(c, r) < 0.2 || relief.height(c, r) > 0.12) continue;
        if (!roomy(c, r, 0.24) || this.nearLandmark(c, r)) continue;
        // 手前（南）に高い建物を置くとマスが隠れるので、低い家だけ
        const south = this.onTrack(c, r - 0.45);
        const big = urban && !south && d < 1.1;
        const h = hash2(i, k, 52);
        const rich = city.population > 75;
        const name = big
          ? rich && h < 0.4
            ? 'bldg_c'
            : h < 0.62
              ? 'bldg_b'
              : h < 0.82
                ? 'bldg_a'
                : 'bldg_d'
          : `house_${'abcd'[Math.floor(h * 4)]}`;
        at(name, c, r, 0, big ? 0.72 + h * 0.25 : 0.8);
        built.push([c, r]);
        n++;
      }
      // 駅前の街灯
      for (const s of [-1, 1])
        this.put(
          'lamp_post',
          place((city.x + s * 0.43) * UNIT, 0, (city.y + 0.42) * UNIT, 0, 0.8),
        );
    }

    // ---- 線路ぞいの空き地に、低い小物をぽつぽつと
    for (const n of NODES)
      for (let k = 0, put = 0; k < 14 && put < 1; k++) {
        const c = n.col + (scatter(n.col, n.row, k + 60) - 0.5) * 2.2;
        const r = n.row + (scatter(n.col, n.row, k + 80) - 0.5) * 2.2;
        if (this.onTrack(c, r) || !isLand(c, r)) continue;
        if (relief.inland(c, r) < 0.25 || relief.height(c, r) > 0.13) continue;
        if (!roomy(c, r, 0.36) || this.nearLandmark(c, r)) continue;
        this.lots.push({ col: c, row: r });
        built.push([c, r]);
        put++;
      }

    for (let r = 0; r < GRID_ROWS; r++)
      for (let c = 0; c < GRID_COLS; c++) {
        const h = hash2(c, r);
        if (!isLand(c, r)) {
          const nearLand = isLand(c + 2, r) || isLand(c - 2, r);
          if (nearLand && !isLand(c + 1, r) && !isLand(c - 1, r) && h < 0.1)
            this.put('boat', place(c * UNIT, -0.28, r * UNIT, h * 60, 0.8));
          continue;
        }
        // 田畑：平らで広いところ
        if (
          !taken.has(`${c},${r}`) &&
          h > 0.5 &&
          relief.height(c, r) < 0.16 &&
          relief.clear(c, r) > 0.28 &&
          relief.inland(c, r) > 0.6 &&
          roomy(c, r, 0.5)
        ) {
          at(
            r > 38 && r < 46 && h > 0.7 ? 'tea' : 'field',
            c,
            r,
            h > 0.75 ? Math.PI / 2 : 0,
            0.8,
          );
          built.push([c, r]);
          continue;
        }
        // 木：山肌は軽い木で埋め、平地には形のよい木を少し
        for (let i = 0; i < 13; i++) {
          const x = c + scatter(c, r, i + 10) - 0.5;
          const z = r + scatter(c, r, i + 20) - 0.5;
          if (!free(x, z, 0.1) || !isLand(x, z)) continue;
          const y = relief.height(x, z);
          const rot = i * 1.7;
          const k = scatter(c, r, i + 40);
          const cold = scatter(c, r, i + 30) < (r < 22 ? 0.72 : 0.38);
          if (y > 1.75) continue; // 森林限界
          if (y > 0.16) {
            at(cold ? 'pine_s' : 'bush', x, z, rot, 0.75 + k * 0.6);
            continue;
          }
          if (this.nearLandmark(x, z) || !roomy(x, z, 0.3)) continue;
          if (relief.inland(x, z) < 0.45) {
            if (k < 0.16) at('rock', x, z, rot * 2, 0.7 + k);
            else if (k > 0.8 && r > 44) at('palm', x, z, rot, 0.8);
            else if (k > 0.72 && r > 28) at('parasol', x, z, rot, 0.7);
          } else if (i < 6)
            at(cold ? 'tree_pine' : 'tree_round', x, z, rot, 0.55 + k * 0.4);
          else if (i < 9 && k > 0.45) at('flowers', x, z, rot, 0.9);
        }
      }
    const hue = ['#ff6f91', '#ffd23a', '#a77bff', '#ff8a3a'];
    for (const [name, ms] of this.spots)
      if (/^(house|bldg|lamp)_/.test(name))
        this.town.push(...ms.map((m) => ({ name, m })));
      else if (ms.length <= FEW && name !== 'parasol' && name !== 'flowers')
        this.few.push(...ms.map((m) => ({ name, m })));
      else
        this.group.add(
          this.assets.instanced(name, ms, {
            cast: name !== 'flowers',
            colors:
              name === 'flowers' || name === 'parasol'
                ? ms.map((_, i) => hue[i % 4])
                : undefined,
          }),
        );
    this.group.add(this.assets.baked(this.town));
  }

  /** 線路・マス・駅の施設にかかるか。 */
  private onTrack(c: number, r: number): boolean {
    const near = (x: number, y: number, d: number) =>
      Math.abs(c - x) < d && Math.abs(r - y) < d;
    for (let y = Math.floor(r - 1); y <= Math.ceil(r + 1); y++)
      for (let x = Math.floor(c - 1); x <= Math.ceil(c + 1); x++) {
        const n = this.nodeKind.get(`${x},${y}`);
        if (!n) continue;
        if (near(x, y, 0.52)) return true;
        if (
          n === 'station' &&
          (near(x - 0.5, y - 0.52, 0.42) ||
            near(x + 0.51, y - 0.49, 0.4) ||
            near(x, y + 0.6, 0.4))
        )
          return true;
      }
    if (this.plan.special.some(({ at }) => near(at.col, at.row, 0.42)))
      return true;
    if (this.plan.plain.some(({ main }) => near(main.col, main.row, 0.2)))
      return true;
    return this.railCells.some(
      ([x1, y1, x2, y2]) =>
        c > x1 - 0.32 && c < x2 + 0.32 && r > y1 - 0.32 && r < y2 + 0.32,
    );
  }
  private readonly nodeKind = new Map(
    NODES.map((n) => [`${n.col},${n.row}`, n.kind]),
  );
  private readonly railCells = ROUTES.map((e) => {
    const a = NODE_BY_ID[e.from];
    const b = NODE_BY_ID[e.to];
    return [
      Math.min(a.col, b.col),
      Math.min(a.row, b.row),
      Math.max(a.col, b.col),
      Math.max(a.row, b.row),
    ];
  });
  private nearLandmark(c: number, r: number): boolean {
    const k = `${Math.round(c)},${Math.round(r)}`;
    return this.taken.has(k) && !this.nodeKind.has(k);
  }

  /** 夜、駅と店のまわりの地面に落ちる灯り。 */
  private buildGlowPools(): void {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const x = cv.getContext('2d')!;
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,190,96,1)');
    g.addColorStop(0.4, 'rgba(255,160,70,.38)');
    g.addColorStop(1, 'rgba(255,140,60,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    const geo = new THREE.PlaneGeometry(5.2, 5.2).rotateX(-Math.PI / 2);
    this.glowPools = new THREE.InstancedMesh(
      geo,
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(cv),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      CITIES.length,
    );
    CITIES.forEach((c, i) =>
      this.glowPools.setMatrixAt(
        i,
        place(c.x * UNIT, 0.27, c.y * UNIT, 0, c.type === 'urban' ? 1.35 : 1),
      ),
    );
    this.glowPools.frustumCulled = false;
    this.glowPools.renderOrder = 2;
    this.group.add(this.glowPools);
  }

  setSeason(season: Season): void {
    if (season === this.season) return;
    this.season = season;
    this.assets.leaf.color.set(LEAF_COLOR[season]);
    env.uForest.value.set(FOREST[season]);
    [env.uSnow.value, env.uFrost.value] = SNOW[season];
    this.paintGround(season);
    this.squares.setSeason(season);
  }

  update(o: {
    sun: THREE.Vector3;
    sunColor: THREE.Color;
    sky: THREE.Color;
    light: number;
    night: number;
    fog: [number, number];
  }): void {
    const u = this.sea.uniforms;
    u.uSun.value.copy(o.sun);
    u.uSunC.value.copy(o.sunColor);
    u.uSky.value.copy(o.sky);
    u.uLight.value = o.light;
    u.uFog.value.set(...o.fog);
    const m = this.glowPools.material as THREE.MeshBasicMaterial;
    m.opacity = o.night * 0.3;
    this.glowPools.visible = o.night > 0.05;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.squares.dispose();
    this.groundTex.dispose();
    (this.sea.uniforms.uShore.value as THREE.Texture).dispose();
    this.sea.dispose();
  }
}
