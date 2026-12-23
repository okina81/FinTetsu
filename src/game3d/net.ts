import * as THREE from 'three';
import type { Line } from '@/game/domino';
import type { Branch, Player } from '@/game/types';
import type { Flow } from '@/store/viewStore';
import { NODE_BY_ID } from '@/game/mapData';
import type { Assets } from './assets';
import type { Sparks } from './effects';
import { nodeX, nodeZ, hash2 } from './coords';

/** 店の置き場所（マスの右奥）と大きさ。World と共有する。 */
export const SHOP = { dx: 1.02, dz: -0.98, scale: 0.92 };

/** 線 1 本ぶんのデータの並び（float 24 個）。 */
const STRIDE = 24;
const PREVIEW = '(preview)';
const COINS = 40;

/** 線 1 本の見た目の状態。 */
type Wire = {
  id: string;
  from: string;
  to: string;
  credit: boolean;
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** まん中でのふくらみ（横・高さ・横）。 */
  bow: THREE.Vector3;
  len: number;
  ca: THREE.Color;
  cb: THREE.Color;
  seed: number;
  /** 伸びる前の待ち（秒）と、伸び具合 0〜1。 */
  wait: number;
  grow: number;
  /** 消えていく具合 0〜1。 */
  gone: number;
  leaving: boolean;
  danger: boolean;
  /** お金が流れている間の開始時刻（ミリ秒）と長さ。 */
  start: number;
  ms: number;
  run: number;
  back: boolean;
  lit: number;
  /** 切れて落ちた具合。-1 = 切れていない。 */
  snap: number;
  /** 両端の光り（お金が着いた瞬間）。 */
  hitA: number;
  hitB: number;
};

type View = {
  camera: THREE.PerspectiveCamera;
  /** 画面の高さ（CSS ピクセル）。 */
  height: number;
  dist: number;
  calm: boolean;
  /** 締め日の間。切れた線は store に残っていても出さない。 */
  closing: boolean;
};

const col = (c: string) => ({ value: new THREE.Color(c) });

/** 線・後光・影で同じ形を使うための頂点シェーダー。 */
const VERT = `
  attribute float layer;
  attribute vec4 iA,iB,iN,iCA,iCB,iS;
  uniform vec3 uCam; uniform float uPx,uTime,uZoom,uPulse;
  varying vec4 vP,vS,vCA,vCB,vK; varying vec3 vN,vV;
  vec3 at(float t){
    vec3 p=mix(iA.xyz,iB.xyz,t)+iN.xyz*4.*t*(1.-t);
    if(iCB.w>0.){ // 切れた線：切り口から順に地面へ落ちる
      float u=abs(t-.5)*2.;
      float e=clamp(iCB.w*1.7-u*.7,0.,1.); e*=e*(1.-pow(u,7.));
      p.y=mix(p.y,.16,e);
      vec2 d=normalize(iB.xz-iA.xz);
      p.xz+=vec2(-d.y,d.x)*sin(u*8.+iN.w*6.)*.32*e;
    }
    return p;
  }
  float pulse(float t,float L){
    float n=max(1.,floor(L/(9.*uZoom)));
    float x=fract(t*n-uTime*3.6*uZoom*n/L+iN.w)-.5;
    float d=x*L/n/(.42*uZoom);
    return exp(-d*d)*uPulse;
  }
  void main(){
    float t=position.x, L=length(iB.xz-iA.xz);
    float ghost=step(1.5,iA.w), credit=iA.w-ghost*2.;
    vec3 p=at(t), T=normalize(at(min(1.,t+.01))-at(max(0.,t-.01)));
    vec3 side=normalize(cross(T,vec3(0.,1.,0.))), up=cross(side,T);
    float d=distance(p,uCam)*uPx;
    float r=max(mix(.078,.115,credit),d*mix(1.7,2.4,credit));
    float pul=credit*(1.-ghost)*step(iCB.w,0.)*step(iB.w,.5)*pulse(t,L);
    r*=1.+pul*.35;
    r*=1.-iS.w*.5;
    #ifdef HALO
      r=r*2.4+d*2.5;
      float flatten=1.;
    #else
      r+=layer*max(.032,d*.9);
      float flatten=mix(1.,.62,credit); // 掛けは平たい帯
    #endif
    vec3 n=side*position.y+up*position.z;
    p+=side*position.y*r+up*position.z*r*flatten;
    vP=vec4(t,L,layer,pul); vN=n; vV=normalize(uCam-p);
    vS=iS; vCA=iCA; vCB=iCB; vK=vec4(credit,ghost,iB.w,position.y);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;

/** 見えている部分だけ残す（伸びる途中・切れ目・現金の破線）。 */
const CUT = `
  varying vec4 vP,vS,vCA,vCB,vK; varying vec3 vN,vV;
  uniform float uTime,uZoom,uShow,uBlink,uAlpha,uPeriod;
  uniform vec3 uGold,uCash,uRed,uGoldRim,uCashRim,uRedRim;
  void cut(){
    float t=vP.x,L=vP.y;
    if(t>vCA.w) discard;
    if(abs(t-.5)*2.<vS.w) discard;
    if(vCB.w>0. && abs(t-.5)*L<.15+.5*vCB.w) discard;
    if(vK.x<.5){
      float n=max(3.,floor(L/uPeriod+.5));
      float x=abs(fract(t*n-vK.y*uTime*.8)-.5);
      if(x>.31+vP.z*.05) discard;
    }
  }
  /** 流れている光が通ったあとか。y = 先頭の近さ。 */
  vec2 flow(){
    if(vS.x<0.) return vec2(vS.z,0.);
    float u=vS.y>0.?vP.x:1.-vP.x, d=(vS.x-u)*vP.y/uZoom;
    return vec2(max(vS.z,step(0.,d)),d<0.?exp(d*4.):exp(-d*.75));
  }`;

const FRAG = `${CUT}
  void main(){
    cut();
    float t=vP.x,L=vP.y,credit=vK.x,ghost=vK.y,danger=vK.z,snap=vCB.w;
    float rim=vP.z;
    vec2 f=flow();
    float e=min(t,1.-t)*L, el=min(L*.17,1.15*uZoom);
    float own=1.-smoothstep(el*.94,el,e);
    vec3 oc=t<.5?vCA.rgb:vCB.rgb;
    vec3 c=mix(uCash,uGold,credit);
    vec3 dark=mix(uCashRim,uGoldRim,credit);
    // 危ない線：赤と白のしま
    float band=step(.5,fract(t*L/(.95*uZoom)+vK.w*.12*credit));
    vec3 warn=mix(uRed,vec3(1.,.9,.86),band*credit)*mix(1.,.55+.75*uBlink,.8);
    c=mix(c,warn,danger); dark=mix(dark,uRedRim,danger);
    c=mix(c,oc,own);
    c=mix(c,vec3(1.),credit*step(el*.9,e)*step(e,el*1.06)); // 境目の白い輪
    c*=.66+.5*max(0.,vN.y);
    c+=vec3(1.1,.85,.4)*vP.w*1.3;
    // 締め日の演出中は、まだ流れていない線を沈める
    float l=dot(c,vec3(.21,.72,.07)), dim=uShow*(1.-f.x);
    c=mix(c,vec3(.42,.5,.72)*(l*.7+.08),dim*.62);
    c=mix(c,mix(vec3(2.1,1.35,.36),oc*1.5+.12,own),f.x*.9);
    c+=vec3(3.2,2.7,1.5)*f.y;
    c=mix(c,vec3(1.7,1.55,1.1),ghost*.45*(1.-own));
    float a=uAlpha*mix(1.,.8,ghost);
    if(snap>0.){
      c=mix(vec3(2.4,.16,.1),vec3(.34,.05,.07),smoothstep(0.,1.1,snap));
      dark=vec3(.09,.0,.01);
    }
    c=mix(c,dark*mix(1.,.6,dim),rim);
    #ifdef XRAY
      if(rim>.5) discard;
    #endif
    gl_FragColor=vec4(c,a);
    #include <colorspace_fragment>
  }`;

const HALO = `${CUT}
  void main(){
    float t=vP.x;
    if(vP.z>.5||t>vCA.w) discard;
    if(vCB.w>0. && abs(t-.5)*vP.y<.15+.5*vCB.w) discard;
    vec2 f=flow();
    float k=pow(max(0.,dot(normalize(vN),normalize(vV))),2.6);
    vec3 c=vec3(1.,.6,.14)*(f.x*.55+vP.w*.45+vK.y*.35)+vec3(1.,.85,.5)*f.y*1.5;
    if(vCB.w>0.) c=vec3(1.,.1,.05)*max(0.,1.-vCB.w*1.4);
    c+=vec3(1.,.08,.04)*vK.z*(.15+.45*uBlink)*(1.-uShow);
    c*=k*uAlpha*(1.-vS.w)*mix(1.,.45,smoothstep(3.,7.,uZoom)); // 遠いと光が重なるので弱める
    if(max(c.r,c.g)<.01) discard;
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`;

/**
 * 取引線の網。全部の線を 1 つの形のインスタンスとして描く
 * （線・すけて見える線・後光・両端の玉で、描画は線の数によらず一定）。
 *   掛け … 金色の太い帯。光の粒が走る
 *   現金 … 低くて細い破線
 */
export class Net {
  readonly group = new THREE.Group();
  /** 線が切れたとき（画面を揺らすのは World）。 */
  onSnap: () => void = () => undefined;

  private readonly wires = new Map<string, Wire>();
  private data = new THREE.InstancedInterleavedBuffer(
    new Float32Array(STRIDE * 64),
    STRIDE,
  );
  private readonly uni = {
    uCam: { value: new THREE.Vector3() },
    uPx: { value: 0.001 },
    uTime: { value: 0 },
    uZoom: { value: 1 },
    uPulse: { value: 1 },
    uShow: { value: 0 },
    uBlink: { value: 1 },
    uPeriod: { value: 0.7 },
    uGold: col('#ffb30f'),
    uCash: col('#9fe6ff'),
    uRed: col('#f3121f'),
    uGoldRim: col('#5a2a00'),
    uCashRim: col('#0a3558'),
    uRedRim: col('#43000a'),
  };
  private readonly body: THREE.Mesh;
  private readonly xray: THREE.Mesh;
  private readonly halo: THREE.Mesh;
  private readonly balls: THREE.InstancedMesh;
  private readonly rims: THREE.InstancedMesh;
  private readonly coins: THREE.InstancedMesh[];
  private readonly tops: number[];
  private flow: Flow | null = null;
  private time = 0;

  constructor(
    assets: Assets,
    private readonly sparks: Sparks,
  ) {
    const box = new THREE.Box3();
    this.tops = [1, 2, 3, 4, 5].map(
      (l) => box.setFromObject(assets.make(`shop_${l}`)).max.y * SHOP.scale,
    );

    const mat = (
      frag: string,
      alpha: number,
      o: THREE.ShaderMaterialParameters = {},
    ) =>
      new THREE.ShaderMaterial({
        uniforms: { ...this.uni, uAlpha: { value: alpha } },
        vertexShader: VERT,
        fragmentShader: frag,
        transparent: true,
        ...o,
      });
    const mesh = (m: THREE.Material, order: number) => {
      const x = new THREE.Mesh(new THREE.BufferGeometry(), m);
      x.frustumCulled = false;
      x.renderOrder = order;
      this.group.add(x);
      return x;
    };
    // 山や店のうしろに回った線は、うっすら透かす
    this.xray = mesh(
      mat(FRAG, 0.22, {
        depthFunc: THREE.GreaterDepth,
        depthWrite: false,
        defines: { XRAY: 1 },
      }),
      4,
    );
    this.body = mesh(mat(FRAG, 1), 5);
    this.halo = mesh(
      mat(HALO, 1, {
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        defines: { HALO: 1 },
      }),
      7,
    );
    this.body.customDepthMaterial = mat(
      `${CUT} void main(){ cut(); if(vP.z>.5||vK.y>.5) discard;
        gl_FragColor=vec4(1.); }`,
      1,
      { transparent: false },
    );

    const ball = (c: THREE.Material, order: number) => {
      const m = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 14, 10),
        c,
        128,
      );
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.renderOrder = order;
      this.group.add(m);
      return m;
    };
    this.rims = ball(
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.BackSide }),
      5,
    );
    this.balls = ball(new THREE.MeshBasicMaterial(), 5);
    this.coins = assets.pool('coin', COINS);
    for (const c of this.coins) c.count = 0;
    this.group.add(...this.coins);
    this.setQuality(false);
  }

  /** 軽い画質では形を粗くして、影も落とさない。 */
  setQuality(light: boolean): void {
    this.body.geometry.dispose();
    const g = tube(light ? 26 : 48, light ? 5 : 8);
    this.bind(g);
    for (const m of [this.body, this.xray, this.halo]) m.geometry = g;
    this.body.castShadow = !light;
  }

  private bind(g: THREE.InstancedBufferGeometry): void {
    this.data.setUsage(THREE.DynamicDrawUsage);
    ['iA', 'iB', 'iN', 'iCA', 'iCB', 'iS'].forEach((n, i) =>
      g.setAttribute(
        n,
        new THREE.InterleavedBufferAttribute(this.data, 4, i * 4),
      ),
    );
  }

  // ============================================================ 状態の反映
  sync(
    lines: Line[],
    branches: Record<string, Branch>,
    players: Player[],
    first: boolean,
  ): void {
    const colors = new Map(players.map((p) => [p.id, p.color]));
    const alive = new Set<string>();
    let added = 0;
    for (const l of lines) {
      if (!branches[l.a] || !branches[l.b]) continue;
      if (!NODE_BY_ID[l.a] || !NODE_BY_ID[l.b]) continue;
      alive.add(l.id);
      let w = this.wires.get(l.id);
      if (!w || w.leaving || w.credit !== l.credit) {
        w = this.make(l.id, l);
        if (first) w.grow = 1;
        else w.wait = Math.min(1.2, added++ * 0.09);
      }
      this.fit(w, branches, colors);
    }
    for (const w of this.wires.values())
      if (w.id !== PREVIEW && !alive.has(w.id)) w.leaving = true;
  }

  setDanger(ids: Set<string>): void {
    for (const w of this.wires.values()) w.danger = ids.has(w.id);
  }

  setPreview(
    p: { a: string; b: string; credit: boolean } | null,
    branches: Record<string, Branch>,
    players: Player[],
  ): void {
    const w = this.wires.get(PREVIEW);
    if (!p || !branches[p.a] || !branches[p.b]) {
      if (w) w.leaving = true;
      return;
    }
    const same = w && !w.leaving && w.from === p.a && w.to === p.b;
    const n = this.make(PREVIEW, p);
    if (same) n.grow = w.grow; // 掛け・現金だけを切りかえた
    this.fit(n, branches, new Map(players.map((q) => [q.id, q.color])));
  }

  setFlow(f: Flow | null): void {
    const p = this.flow;
    this.flow = f;
    if (!f) return;
    if (f.now && f.now !== p?.now) {
      const w = this.wires.get(f.now);
      if (w) {
        w.start = performance.now();
        w.ms = Math.max(60, f.ms);
        w.run = 0;
        // もう光っている店のほうから流す
        const lit = (city: string) =>
          f.lit.some((id) => {
            const x = this.wires.get(id);
            return !!x && id !== w.id && (x.from === city || x.to === city);
          });
        w.back = lit(w.to) && !lit(w.from);
        if (w.back) w.hitB = 0.6;
        else w.hitA = 0.6;
      }
    }
    let n = 0;
    for (const id of f.broken) {
      const w = this.wires.get(id);
      if (!w || w.snap >= 0) continue;
      w.snap = 0;
      w.lit = 0;
      w.run = -1;
      this.shatter(w);
      n++;
    }
    if (n > 0) this.onSnap();
  }

  private make(id: string, l: { a: string; b: string; credit: boolean }): Wire {
    const w: Wire = {
      id,
      from: l.a,
      to: l.b,
      credit: l.credit,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      bow: new THREE.Vector3(),
      len: 1,
      ca: new THREE.Color(),
      cb: new THREE.Color(),
      seed: hash2(l.a.length * 31 + l.a.charCodeAt(0), l.b.charCodeAt(1), 5),
      wait: 0,
      grow: 0,
      gone: 0,
      leaving: false,
      danger: false,
      start: 0,
      ms: 1,
      run: -1,
      back: false,
      lit: 0,
      snap: -1,
      hitA: 0,
      hitB: 0,
    };
    this.wires.set(id, w);
    return w;
  }

  /** 両端を店の屋根に合わせ、持ち主の色を塗る。 */
  private fit(
    w: Wire,
    branches: Record<string, Branch>,
    colors: Map<string, string>,
  ): void {
    const end = (v: THREE.Vector3, c: THREE.Color, city: string) => {
      const b = branches[city];
      v.set(
        nodeX(city) + SHOP.dx,
        this.tops[b.level - 1] + 0.08,
        nodeZ(city) + SHOP.dz,
      );
      c.set(colors.get(b.ownerId) ?? '#ffffff');
    };
    end(w.a, w.ca, w.from);
    end(w.b, w.cb, w.to);
    const dx = w.b.x - w.a.x;
    const dz = w.b.z - w.a.z;
    w.len = Math.hypot(dx, dz) || 1;
    // 南北の線も弓なりに見えるよう、横にも少しふくらませる
    const side = (w.credit ? 0.09 : 0.045) * (dx < 0 ? -1 : 1);
    w.bow.set(
      dz * side,
      w.credit
        ? Math.min(4, 0.9 + w.len * 0.15)
        : Math.min(1.7, 0.45 + w.len * 0.06),
      -dx * side,
    );
  }

  /** 線の上の位置（シェーダーの at() と同じ式）。 */
  private at(w: Wire, t: number, out: THREE.Vector3): THREE.Vector3 {
    return out.lerpVectors(w.a, w.b, t).addScaledVector(w.bow, 4 * t * (1 - t));
  }

  /** カメラに収めたい点（線の途中と、店の足もと）。 */
  pointsOf(ids: string[]): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const id of ids) {
      const w = this.wires.get(id);
      if (!w) continue;
      for (const t of [0, 0.25, 0.5, 0.75, 1])
        out.push(this.at(w, t, new THREE.Vector3()));
      for (const v of [w.a, w.b])
        out.push(new THREE.Vector3(v.x, 0, v.z + 1.6));
    }
    return out;
  }
  previewPoints(): THREE.Vector3[] {
    return this.pointsOf([PREVIEW]);
  }

  private shatter(w: Wire): void {
    const p = new THREE.Vector3();
    const cs = ['#ff2a1c', '#ff8a5a', '#7a0a12'].map((c) => new THREE.Color(c));
    const k = this.uni.uZoom.value;
    this.sparks.emit(46, (i) => {
      // まん中ほど多く散る
      const t = 0.5 + (Math.random() - 0.5) * (i < 26 ? 0.12 : 0.8);
      this.at(w, t, p);
      const a = Math.random() * Math.PI * 2;
      const s = (i < 26 ? 3.2 : 1.4) * (0.4 + Math.random()) * Math.sqrt(k);
      return {
        p: [p.x, p.y, p.z],
        v: [Math.cos(a) * s, 1 + Math.random() * 2.6, Math.sin(a) * s],
        c: cs[i % 3],
        life: 0.7 + Math.random() * 0.6,
        size: (0.12 + Math.random() * 0.16) * k,
        g: 8,
      };
    });
  }

  private arrive(w: Wire): void {
    const e = w.back ? w.a : w.b;
    if (w.back) w.hitA = 1;
    else w.hitB = 1;
    const k = this.uni.uZoom.value;
    this.sparks.burst(
      e.x,
      e.y + 0.1,
      e.z,
      ['#ffe36b', '#ffffff', '#ffb020'],
      34,
      2.6 * Math.sqrt(k),
      6,
      0.17 * k,
    );
  }

  // ============================================================ 毎フレーム
  update(dt: number, now: number, v: View): void {
    this.time += dt;
    const u = this.uni;
    u.uCam.value.copy(v.camera.position);
    u.uPx.value =
      (2 * Math.tan((v.camera.fov * Math.PI) / 360)) / Math.max(1, v.height);
    u.uTime.value = v.calm ? 0 : this.time;
    u.uPulse.value = v.calm ? 0 : 1 - u.uShow.value;
    // 引いたときも粒やしまが見えるように大きくする
    u.uZoom.value = THREE.MathUtils.clamp(v.dist / 22, 1, 8);
    // 破線の数が細かく変わってちらつかないよう、倍々で切りかえる
    u.uPeriod.value = 0.72 * 2 ** Math.round(Math.log2(u.uZoom.value));
    u.uBlink.value = v.calm ? 0.6 : 0.5 + 0.5 * Math.sin(this.time * 5.2);
    u.uShow.value += ((this.flow ? 1 : 0) - u.uShow.value) * ease(dt, 5);

    for (const w of this.wires.values()) this.step(w, dt, now, v.closing);
    this.write(v);
    this.writeCoins(v);
  }

  private step(w: Wire, dt: number, now: number, closing: boolean): void {
    const f = this.flow;
    if ((w.wait -= dt) <= 0 && w.grow < 1)
      w.grow = Math.min(1, w.grow + dt / (w.id === PREVIEW ? 0.35 : 0.7));
    w.hitA = Math.max(0, w.hitA - dt * 2.2);
    w.hitB = Math.max(0, w.hitB - dt * 2.2);
    if (w.snap >= 0) w.snap = Math.min(1, w.snap + dt * 1.25);

    // お金の流れ
    if (w.run >= 0) {
      const p = (now - w.start) / w.ms;
      const next = f?.now !== w.id;
      if (w.run < 1 && (p >= 1 || next)) {
        w.run = 1;
        this.arrive(w);
      } else w.run = Math.max(w.run, Math.min(1, p));
      if (w.run >= 1) {
        w.run = -1;
        w.lit = 1;
      }
    }
    const lit =
      w.snap < 0 &&
      !!f &&
      (f.lit.includes(w.id) || (f.now === w.id && w.run < 0));
    w.lit += ((lit ? 1 : 0) - w.lit) * ease(dt, lit ? 14 : 3);

    // 切れた線は、演出が終わったら片づける
    if (!w.leaving && !(w.snap >= 0 && !f)) return;
    w.gone = Math.min(1, w.gone + dt * (w.id === PREVIEW ? 6 : 1.8));
    if (w.gone < 1) return;
    if (w.leaving) this.wires.delete(w.id);
    else if (!closing) Object.assign(w, { gone: 0, snap: -1, grow: 0 });
  }

  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly c = new THREE.Color();

  private write(v: View): void {
    const n = this.wires.size;
    if (n > this.data.count) {
      // 足りなくなったら倍に広げて作り直す
      this.data = new THREE.InstancedInterleavedBuffer(
        new Float32Array(STRIDE * n * 2),
        STRIDE,
      );
      const light = !this.body.castShadow;
      this.setQuality(light);
    }
    const a = this.data.array as Float32Array;
    let i = 0;
    let k = 0;
    for (const w of this.wires.values()) {
      if (w.grow <= 0 || w.gone >= 1) continue;
      const ghost = w.id === PREVIEW;
      const g = 1 - (1 - w.grow) ** 2;
      w.a.toArray(a, i);
      a[i + 3] = +w.credit + (ghost ? 2 : 0);
      w.b.toArray(a, i + 4);
      a[i + 7] = w.danger && !this.flow ? 1 : 0;
      w.bow.toArray(a, i + 8);
      a[i + 11] = w.seed;
      w.ca.toArray(a, i + 12);
      a[i + 15] = g >= 1 ? 2 : g;
      w.cb.toArray(a, i + 16);
      a[i + 19] = Math.max(0, w.snap);
      a[i + 20] = w.run;
      a[i + 21] = w.back ? -1 : 1;
      a[i + 22] = w.lit;
      a[i + 23] = w.gone;
      i += STRIDE;

      // 両端の玉（コンセントのように店に刺さる）
      if (k + 2 > this.balls.instanceMatrix.count) continue;
      for (const [pos, color, on, hit] of [
        [w.a, w.ca, Math.min(1, g * 5), w.hitA],
        [w.b, w.cb, Math.max(0, g * 5 - 4), w.hitB],
      ] as const) {
        const px = this.p.copy(pos).distanceTo(v.camera.position);
        const unit = px * this.uni.uPx.value;
        const size = w.credit ? 1 : 0.78;
        const r =
          Math.max(0.19, unit * 3.6) *
          size *
          on *
          (1 - w.gone) *
          (1 + hit * 1.1);
        this.q.identity();
        this.balls.setMatrixAt(
          k,
          this.m.compose(this.p, this.q, this.s.setScalar(r)),
        );
        this.rims.setMatrixAt(
          k,
          this.m.compose(
            this.p,
            this.q,
            this.s.setScalar(
              r + Math.max(0.045, unit * 1.3) * on * (1 - w.gone),
            ),
          ),
        );
        this.c.copy(color).multiplyScalar(1 + w.lit * 0.5 + hit * 2.5);
        if (this.flow && w.lit < 0.5 && hit <= 0) this.c.multiplyScalar(0.7);
        this.balls.setColorAt(k, this.c);
        k++;
      }
    }
    this.data.needsUpdate = true;
    const count = i / STRIDE;
    (this.body.geometry as THREE.InstancedBufferGeometry).instanceCount = count;
    this.group.visible = count > 0;
    this.balls.count = this.rims.count = k;
    this.balls.instanceMatrix.needsUpdate = true;
    this.rims.instanceMatrix.needsUpdate = true;
    if (this.balls.instanceColor) this.balls.instanceColor.needsUpdate = true;
  }

  /** 流れる光に乗って走るコインの列。 */
  private writeCoins(v: View): void {
    let n = 0;
    const k = THREE.MathUtils.clamp(v.dist / 22, 1, 4);
    for (const w of this.wires.values()) {
      if (w.run < 0 || w.run >= 1) continue;
      for (let i = 0; i < 9 && n < COINS; i++) {
        const u = w.run - (i * 0.5 * k) / w.len;
        if (u <= 0.01) break;
        this.at(w, w.back ? 1 - u : u, this.p);
        this.p.y += 0.22 * k + Math.sin(i * 1.7 + this.time * 9) * 0.07 * k;
        this.q.setFromEuler(
          this.r.set(Math.PI / 2 - 0.5, this.time * 9 + i * 0.8, 0, 'YXZ'),
        );
        this.m.compose(this.p, this.q, this.s.setScalar(k * (1 - i * 0.06)));
        for (const c of this.coins) c.setMatrixAt(n, this.m);
        n++;
      }
    }
    for (const c of this.coins) {
      c.count = n;
      c.visible = n > 0;
      c.instanceMatrix.needsUpdate = true;
    }
  }
  private readonly r = new THREE.Euler();

  dispose(): void {
    this.body.geometry.dispose();
    for (const m of [this.body, this.xray, this.halo])
      (m.material as THREE.Material).dispose();
    this.body.customDepthMaterial?.dispose();
    for (const m of [this.balls, this.rims]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    for (const c of this.coins) c.dispose();
  }
}

const ease = (dt: number, k: number) => 1 - Math.exp(-dt * k);

/**
 * 線の素の形。position = (線に沿った位置 0〜1, 断面の cos, sin)。
 * 内側の筒と、裏返しの外側の筒（ふちどり）を 1 つにまとめてある。
 */
function tube(segs: number, sides: number): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const layer: number[] = [];
  const index: number[] = [];
  for (const l of [0, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= segs; i++)
      for (let j = 0; j < sides; j++) {
        const a = ((j + 0.5) / sides) * Math.PI * 2;
        pos.push(i / segs, Math.cos(a), Math.sin(a));
        layer.push(l);
      }
    for (let i = 0; i < segs; i++)
      for (let j = 0; j < sides; j++) {
        const a = base + i * sides + j;
        const b = base + i * sides + ((j + 1) % sides);
        const c = a + sides;
        const d = b + sides;
        if (l === 0) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('layer', new THREE.Float32BufferAttribute(layer, 1));
  g.setIndex(index);
  return g;
}
