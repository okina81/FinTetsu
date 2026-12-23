import * as THREE from 'three';
import { GRID_COLS, GRID_ROWS } from '@/game/boardData';
import { NODE_BY_ID } from '@/game/mapData';
import type { Assets } from './assets';
import { UNIT, hash2 } from './coords';

/** 海の上の周回路（マス座標）。陸にかからない沖だけを通す。 */
const FERRY_ROUTES: [number, number][][] = [
  [
    [52, 26],
    [56, 34],
    [50, 48],
    [46, 55],
    [52, 40],
  ],
  [
    [20, 34],
    [28, 26],
    [36, 20],
    [40, 14],
    [32, 20],
    [22, 30],
  ],
];
const WHALES: [number, number][] = [
  [49, 49],
  [54, 24],
  [24, 60],
  [30, 27],
];

type Spinner = { g: THREE.Group; speed: number };

/** 雨。カメラの注目点のまわりだけに降らせる。 */
export class Rain {
  readonly lines: THREE.LineSegments;
  private readonly u = {
    uT: { value: 0 },
    uC: { value: new THREE.Vector3() },
    uA: { value: 0 },
  };
  constructor() {
    const N = 900;
    const pos = new Float32Array(N * 6);
    const end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = Math.random() * 44;
      const y = Math.random() * 16;
      const z = Math.random() * 44;
      pos.set([x, y, z, x, y, z], i * 6);
      end[i * 2 + 1] = 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('end', new THREE.BufferAttribute(end, 1));
    this.lines = new THREE.LineSegments(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute float end; uniform float uT; uniform vec3 uC;
          void main(){ vec3 p=position; p.y=mod(p.y-uT*20.,16.);
            p.xz=uC.xz+mod(p.xz-uC.xz,44.)-22.; p.y+=end*.75; p.x+=end*.12+p.y*.12;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
        fragmentShader: `uniform float uA; void main(){ gl_FragColor=vec4(.8,.9,1.,uA*.42); }`,
      }),
    );
    this.lines.frustumCulled = false;
    this.lines.visible = false;
  }
  /** 強さ 0〜1 を返す（空を暗くするのに使う）。 */
  update(dt: number, t: number, on: boolean, focus: THREE.Vector3): number {
    const { uT, uC, uA } = this.u;
    uA.value += ((on ? 1 : 0) - uA.value) * Math.min(1, dt * 0.8);
    uT.value = t;
    uC.value.copy(focus);
    this.lines.visible = uA.value > 0.02;
    return uA.value;
  }
}

/** 景色の中で勝手に動いているもの（鳥・飛行機・気球・船・くじら・雲・湯けむり）。 */
export class Life {
  readonly group = new THREE.Group();
  private readonly spin: Spinner[] = [];
  private readonly ferries: {
    g: THREE.Group;
    curve: THREE.CatmullRomCurve3;
    off: number;
  }[] = [];
  private readonly whale: THREE.Group;
  private readonly plane: THREE.Group;
  private readonly balloons: THREE.Group[] = [];
  private readonly clouds: THREE.Group[] = [];
  private readonly birds: THREE.InstancedMesh[];
  private readonly wings: THREE.InstancedMesh[];
  private readonly steam: THREE.Points;
  private readonly m = new THREE.Matrix4();
  private readonly e = new THREE.Euler();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private splashAt = -1;

  constructor(
    assets: Assets,
    spots: Map<string, THREE.Matrix4[]>,
    private readonly onSplash: (x: number, z: number) => void,
  ) {
    const rotor = (
      at: string,
      name: string,
      y: number,
      z: number,
      speed: number,
    ) => {
      for (const m of spots.get(at) ?? []) {
        const g = assets.make(name);
        g.applyMatrix4(m);
        g.position.y += y * g.scale.y;
        g.position.z += z * g.scale.z;
        this.spin.push({ g, speed });
        this.group.add(g);
      }
    };
    rotor('ferris', 'ferris_wheel', 1.15, 0, 0.35);
    rotor('turbine', 'turbine_rotor', 1.72, 0.2, 1.6);

    for (const [i, r] of FERRY_ROUTES.entries()) {
      const g = assets.make('ferry');
      this.group.add(g);
      this.ferries.push({
        g,
        curve: new THREE.CatmullRomCurve3(
          r.map(([c, w]) => new THREE.Vector3(c * UNIT, -0.2, w * UNIT)),
          true,
        ),
        off: i * 0.4,
      });
    }
    this.whale = assets.make('whale');
    this.whale.visible = false;
    this.plane = assets.make('plane', '#1f86e0');
    this.plane.scale.setScalar(1.5);
    this.group.add(this.whale, this.plane);
    for (const [i, id] of [
      'furano',
      'saga',
      'hamamatsu',
      'morioka',
    ].entries()) {
      const g = assets.make(
        'balloon',
        ['#f0476a', '#2f86f6', '#f79a1e', '#8a5be0'][i],
      );
      g.userData.home = NODE_BY_ID[id];
      this.balloons.push(g);
      this.group.add(g);
    }
    for (let i = 0; i < 16; i++) {
      const g = assets.make('cloud');
      g.scale.setScalar(1.6 + hash2(i, 1) * 2.4);
      g.position.set(
        hash2(i, 2) * GRID_COLS * UNIT,
        9 + hash2(i, 3) * 4,
        hash2(i, 4) * GRID_ROWS * UNIT,
      );
      g.traverse((o) => (o.castShadow = false));
      this.clouds.push(g);
      this.group.add(g);
    }
    this.birds = assets.pool('bird', 21);
    this.wings = assets.pool('wing', 42);
    this.group.add(...this.birds, ...this.wings);
    this.steam = this.buildSteam(spots);
    this.group.add(this.steam);
  }

  private buildSteam(spots: Map<string, THREE.Matrix4[]>): THREE.Points {
    const org: number[] = [];
    const info: number[] = [];
    const add = (
      name: string,
      y: number,
      size: number,
      rise: number,
      dark: number,
      n: number,
    ) => {
      for (const m of spots.get(name) ?? [])
        for (let i = 0; i < n; i++) {
          org.push(
            m.elements[12] + (Math.random() - 0.5) * size,
            y,
            m.elements[14] + (Math.random() - 0.5) * size,
          );
          info.push(i / n, size, rise, dark);
        }
    };
    add('onsen', 0.3, 0.8, 1.9, 0, 12);
    add('spa_steam', 0.1, 0.5, 1.35, 0, 9);
    add('ramen', 0.6, 0.5, 1.3, 0, 8);
    add('volcano', 1.35, 1.2, 4.2, 1, 26);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(org, 3));
    geo.setAttribute('info', new THREE.Float32BufferAttribute(info, 4));
    const p = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 }, uS: { value: 600 }, uL: { value: 1 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `
          attribute vec4 info; uniform float uT,uS; varying float vA,vD;
          void main(){ float k=fract(uT*.22+info.x); vD=info.w;
            vec3 p=position+vec3(sin(uT+info.x*20.)*.15+k*k*info.z*.35, k*info.z, 0.);
            vA=smoothstep(0.,.15,k)*(1.-k)*.6;
            vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
            gl_PointSize=(.45+k*1.1)*info.y*uS/-mv.z; }`,
        fragmentShader: `
          uniform float uL; varying float vA,vD;
          void main(){ float d=length(gl_PointCoord-.5);
            gl_FragColor=vec4(mix(vec3(1.),vec3(.42,.38,.4),vD)*uL,vA*smoothstep(.5,.05,d));
            #include <colorspace_fragment>
          }`,
      }),
    );
    p.frustumCulled = false;
    return p;
  }

  update(
    dt: number,
    t: number,
    o: { focus: THREE.Vector3; dist: number; night: number; height: number },
  ): void {
    for (const s of this.spin) s.g.rotation.z += dt * s.speed;

    const tan = this.p;
    for (const f of this.ferries) {
      const k = (t / 170 + f.off) % 1;
      f.curve.getPointAt(k, f.g.position);
      f.g.position.y = -0.2 + Math.sin(t * 1.3 + f.off * 9) * 0.04;
      f.curve.getTangentAt(k, tan);
      f.g.rotation.set(Math.sin(t * 0.9) * 0.03, Math.atan2(-tan.z, tan.x), 0);
    }

    // くじら：17 秒ごとに場所を変えて跳ねる
    const cyc = t % 17;
    const w = WHALES[Math.floor(t / 17) % WHALES.length];
    const jump = cyc / 2.6;
    this.whale.visible = jump < 1;
    if (jump < 1) {
      this.whale.position.set(
        w[0] * UNIT + (jump - 0.5) * 4,
        -1.3 + Math.sin(jump * Math.PI) * 2.3,
        w[1] * UNIT,
      );
      this.whale.rotation.z = Math.cos(jump * Math.PI) * 1.0;
      const beat = jump < 0.16 ? 0 : jump > 0.84 ? 1 : -1;
      const id = Math.floor(t / 17) * 2 + beat;
      if (beat >= 0 && id !== this.splashAt) {
        this.splashAt = id;
        this.onSplash(this.whale.position.x, this.whale.position.z);
      }
    }

    // 飛行機：日本を斜めに横切る
    const a = (t % 46) / 46;
    const lane = Math.floor(t / 46) % 3;
    this.plane.position.set(
      -20 + a * (GRID_COLS * UNIT + 50),
      7.5,
      GRID_ROWS * UNIT * (0.95 - a * 0.85) + (lane - 1) * 16,
    );
    this.plane.rotation.set(0, 0.72, 0);
    this.plane.visible = o.dist > 14;

    for (const [i, b] of this.balloons.entries()) {
      const h = b.userData.home as { col: number; row: number };
      b.position.set(
        h.col * UNIT + 3 + Math.sin(t * 0.07 + i * 2) * 3.5,
        3.2 + Math.sin(t * 0.4 + i) * 0.4,
        h.row * UNIT - 3 + Math.cos(t * 0.06 + i) * 2.5,
      );
      b.rotation.y = t * 0.1;
    }

    // 雲は引いたときだけ。近くでは視界をふさぐので地面の影だけにする
    const show = o.dist > 30;
    for (const c of this.clouds) {
      c.visible = show;
      c.position.x += dt * 0.7;
      if (c.position.x > GRID_COLS * UNIT + 14) c.position.x = -14;
    }

    // 鳥の群れ：注目点のまわりを大きく回る。夜はねぐらへ
    const seen = o.night < 0.6 && o.dist < 45;
    for (const l of [this.birds, this.wings])
      for (const x of l) x.visible = seen;
    if (seen) this.flock(t, o.focus);

    const u = (this.steam.material as THREE.ShaderMaterial).uniforms;
    u.uT.value = t;
    u.uS.value = o.height * 1.7;
    u.uL.value = 1 - o.night * 0.55;
  }

  private flock(t: number, focus: THREE.Vector3): void {
    for (let f = 0; f < 3; f++) {
      const ph = t * (0.11 + f * 0.02) + f * 2.1;
      const r = 10 + f * 3;
      const cx = Math.round(focus.x / 24) * 24 + Math.cos(ph) * r;
      const cz = Math.round(focus.z / 24) * 24 + Math.sin(ph) * r * 0.8;
      const yaw = Math.atan2(-Math.cos(ph) * 0.8, -Math.sin(ph));
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      for (let i = 0; i < 7; i++) {
        const k = f * 7 + i;
        const side = (i % 2 ? 1 : -1) * Math.ceil(i / 2);
        const lx = -Math.abs(side) * 0.55;
        const lz = side * 0.5;
        const x = cx + lx * cos + lz * sin;
        const z = cz - lx * sin + lz * cos;
        const y = 5 + f * 0.7 + Math.sin(t * 1.2 + k) * 0.15;
        this.p.set(x, y, z);
        this.m.compose(
          this.p,
          this.q.setFromEuler(this.e.set(0, yaw, 0)),
          this.one,
        );
        for (const b of this.birds) b.setMatrixAt(k, this.m);
        const flap = Math.sin(t * 9 + k * 1.3) * 0.7;
        for (const s of [0, 1]) {
          // Blender の +Y は three の -z。右翼は半回転で作る
          this.e.set(s ? flap : flap, yaw + (s ? Math.PI : 0), 0, 'YXZ');
          this.m.compose(this.p, this.q.setFromEuler(this.e), this.one);
          for (const w of this.wings) w.setMatrixAt(k * 2 + s, this.m);
        }
      }
      this.e.order = 'XYZ';
    }
    for (const l of [this.birds, this.wings])
      for (const x of l) x.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.steam.geometry.dispose();
    (this.steam.material as THREE.Material).dispose();
  }
}
