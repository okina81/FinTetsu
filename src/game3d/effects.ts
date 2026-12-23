import * as THREE from 'three';
import type { Assets } from './assets';

const MAX = 3600;

/**
 * 火花（花火・紙ふぶき・砂ぼこり・きらめき）。
 * 発生時に 1 度だけ書き込み、動きは頂点シェーダーが時刻から計算する。
 */
export class Sparks {
  readonly points: THREE.Points;
  private readonly geo = new THREE.BufferGeometry();
  private head = 0;
  private readonly mat: THREE.ShaderMaterial;

  constructor() {
    const a = (n: string, k: number) =>
      this.geo.setAttribute(
        n,
        new THREE.BufferAttribute(new Float32Array(MAX * k), k).setUsage(
          THREE.DynamicDrawUsage,
        ),
      );
    a('position', 3);
    a('vel', 3);
    a('tint', 3);
    a('info', 4); // 発生時刻, 寿命, 大きさ, 重力
    (this.geo.attributes.info.array as Float32Array).fill(-1e3);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uScale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec3 vel, tint; attribute vec4 info; uniform float uT,uScale;
        varying vec3 vC; varying float vA;
        void main(){
          float t=uT-info.x, k=t/info.y;
          vA = (t<0.||k>=1.) ? 0. : pow(1.-k,.7);
          float drag=(1.-exp(-t*1.9))/1.9;
          vec3 p=position+vel*drag+vec3(0.,-.5*info.w*t*t,0.);
          vC=tint*(1.+max(0.,1.-k*3.)*1.4);
          vec4 mv=viewMatrix*vec4(p,1.);
          gl_Position = vA>0. ? projectionMatrix*mv : vec4(2.,2.,2.,1.);
          gl_PointSize=info.z*(1.-k*.5)*uScale/-mv.z;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA;
        void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard;
          gl_FragColor=vec4(vC,vA*smoothstep(.5,.28,d));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 12;
  }

  emit(
    n: number,
    make: (i: number) => {
      p: [number, number, number];
      v: [number, number, number];
      c: THREE.Color;
      life: number;
      size: number;
      g: number;
      delay?: number;
    },
  ): void {
    const A = this.geo.attributes;
    for (let i = 0; i < n; i++) {
      const k = this.head;
      this.head = (this.head + 1) % MAX;
      const o = make(i);
      A.position.setXYZ(k, ...o.p);
      A.vel.setXYZ(k, ...o.v);
      A.tint.setXYZ(k, o.c.r, o.c.g, o.c.b);
      A.info.setXYZW(
        k,
        this.mat.uniforms.uT.value + (o.delay ?? 0),
        o.life,
        o.size,
        o.g,
      );
    }
    for (const n of ['position', 'vel', 'tint', 'info'])
      A[n].needsUpdate = true;
  }

  firework(x: number, y: number, z: number, hue: number, delay = 0): void {
    const c1 = new THREE.Color().setHSL(hue, 0.95, 0.6);
    const c2 = new THREE.Color().setHSL((hue + 0.12) % 1, 1, 0.75);
    this.emit(150, (i) => {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const s = i < 100 ? 6.6 : 3.4;
      return {
        p: [x, y, z],
        v: [Math.cos(a) * r * s, u * s, Math.sin(a) * r * s],
        c: i < 100 ? c1 : c2,
        life: 1.2 + Math.random() * 0.5,
        size: 0.22,
        g: 1.7,
        delay,
      };
    });
    // のぼる火の玉
    this.emit(14, (i) => ({
      p: [x, y - 6 + i * 0.42, z],
      v: [0, 0.6, 0],
      c: c2,
      life: 0.4,
      size: 0.14,
      g: 0,
      delay: delay - 0.55 + i * 0.038,
    }));
  }

  burst(
    x: number,
    y: number,
    z: number,
    colors: string[],
    n = 36,
    power = 3.2,
    g = 7,
    size = 0.16,
  ): void {
    const cs = colors.map((c) => new THREE.Color(c));
    this.emit(n, (i) => {
      const a = Math.random() * Math.PI * 2;
      const s = power * (0.4 + Math.random() * 0.8);
      return {
        p: [x, y, z],
        v: [Math.cos(a) * s, power * (0.5 + Math.random()), Math.sin(a) * s],
        c: cs[i % cs.length],
        life: 0.7 + Math.random() * 0.5,
        size: size * (0.6 + Math.random() * 0.8),
        g,
      };
    });
  }

  dust(x: number, z: number): void {
    const c = new THREE.Color('#efe2c4');
    this.emit(26, (i) => {
      const a = (i / 26) * Math.PI * 2;
      return {
        p: [x + Math.cos(a) * 0.4, 0.15, z + Math.sin(a) * 0.4],
        v: [Math.cos(a) * 2.4, 0.5 + Math.random() * 0.6, Math.sin(a) * 2.4],
        c,
        life: 0.7,
        size: 0.42,
        g: 0,
      };
    });
  }

  update(time: number, height: number): void {
    this.mat.uniforms.uT.value = time;
    this.mat.uniforms.uScale.value = height * 1.7;
  }
  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

type Bit = {
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  life: number;
  /** 飛んでいく先（取引の支払い）。 */
  to?: THREE.Vector3;
  from?: THREE.Vector3;
  t: number;
  delay: number;
};

/** コインとお札の飛び散り。 */
export class Money {
  readonly group = new THREE.Group();
  private readonly kinds: {
    coin: { meshes: THREE.InstancedMesh[]; bits: Bit[] };
    bill: { meshes: THREE.InstancedMesh[]; bits: Bit[] };
  };
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();

  constructor(assets: Assets) {
    const mk = (name: string) => {
      const meshes = assets.pool(name, 64);
      this.group.add(...meshes);
      return { meshes, bits: [] as Bit[] };
    };
    this.kinds = { coin: mk('coin'), bill: mk('bill') };
  }

  private add(kind: 'coin' | 'bill', b: Bit): void {
    const l = this.kinds[kind].bits;
    if (l.length < 64) l.push(b);
  }

  burst(kind: 'coin' | 'bill', x: number, z: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 1.6;
      this.add(kind, {
        p: new THREE.Vector3(x, 1.1, z),
        v: new THREE.Vector3(
          Math.cos(a) * s,
          4.5 + Math.random() * 3,
          Math.sin(a) * s,
        ),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
        life: 1.5,
        t: 0,
        delay: i * 0.025,
      });
    }
  }

  fly(from: THREE.Vector3, to: THREE.Vector3, n: number): void {
    for (let i = 0; i < n; i++)
      this.add('coin', {
        p: from.clone(),
        v: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5),
        r: new THREE.Euler(Math.random() * 6, 0, 0),
        life: 1,
        from,
        to,
        t: 0,
        delay: i * 0.06,
      });
  }

  update(dt: number): void {
    for (const kind of ['coin', 'bill'] as const) {
      const { meshes, bits } = this.kinds[kind];
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        if ((b.delay -= dt) > 0) continue;
        if (b.to && b.from) {
          b.t = Math.min(1, b.t + dt * 1.15);
          const e = b.t * b.t * (3 - 2 * b.t);
          b.p.lerpVectors(b.from, b.to, e);
          b.p.y += Math.sin(e * Math.PI) * 3.2 + 0.8;
          b.p.addScaledVector(b.v, Math.sin(e * Math.PI));
          if (b.t >= 1) bits.splice(i, 1);
        } else {
          b.life -= dt;
          b.v.y -= (kind === 'coin' ? 13 : 5) * dt;
          if (kind === 'bill') b.v.multiplyScalar(1 - dt * 1.2);
          b.p.addScaledVector(b.v, dt);
          if (b.p.y < 0.25 && b.v.y < 0) {
            b.v.y *= -0.45;
            b.p.y = 0.25;
          }
          if (b.life <= 0) bits.splice(i, 1);
        }
        b.r.x += dt * 9;
        b.r.z += dt * 5;
      }
      for (const mesh of meshes) {
        let n = 0;
        for (const b of bits) {
          if (b.delay > 0) continue;
          const k = b.to ? 1 : Math.min(1, b.life * 3);
          this.m.compose(
            b.p,
            this.q.setFromEuler(b.r),
            this.s.setScalar(k * (kind === 'coin' ? 1 : 1.25)),
          );
          mesh.setMatrixAt(n++, this.m);
        }
        mesh.count = n;
        mesh.visible = n > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
