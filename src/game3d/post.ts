import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** 仕上げ：ミニチュア風のぼけ・色調整・周辺減光・画面効果をまとめて 1 回で。 */
const FINISH = {
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTilt: { value: 1 },
    uSat: { value: 1.08 },
    uVig: { value: 0.2 },
    uFlash: { value: new THREE.Vector4(1, 1, 1, 0) },
    uGray: { value: 0 },
  },
  vertexShader: `varying vec2 vUv;
    void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTilt,uSat,uVig,uGray; uniform vec4 uFlash;
    varying vec2 vUv;
    vec3 shoulder(vec3 c){ return mix(c, 1.-exp(-(c-.72)/.42)*.28, step(.72,c)); }
    void main(){
      float d=abs(vUv.y-.5)*2.;
      float r=uTilt*smoothstep(.5,1.05,d)*uRes.y*.0068;
      vec3 c=texture2D(tDiffuse,vUv).rgb;
      if(r>.4){
        float w=1.;
        for(int i=1;i<=18;i++){ float f=float(i); float a=f*2.39996;
          vec2 o=vec2(cos(a),sin(a))*sqrt(f/18.)*r/uRes;
          c+=min(texture2D(tDiffuse,vUv+o).rgb,vec3(3.)); w+=1.; }
        c/=w;
      }
      c=shoulder(max(c,0.));
      float l=dot(c,vec3(.2126,.7152,.0722));
      c=mix(vec3(l),c,uSat*(1.-uGray));
      // 影は青く、明るい所は暖かく
      c+=mix(vec3(-.006,0.,.018),vec3(.014,.006,-.012),smoothstep(.05,.75,l));
      vec2 q=vUv-.5; c*=1.-uVig*smoothstep(.25,.95,dot(q,q)*2.);
      c=mix(c,uFlash.rgb,uFlash.a);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
};

export class Post {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly finish: ShaderPass;
  /** 画面全体を一瞬染める強さ（自然に消える）。 */
  private flashA = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    samples: number,
  ) {
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.5, 1.3);
    this.composer.addPass(this.bloom);
    this.finish = new ShaderPass(FINISH);
    this.composer.addPass(this.finish);
  }

  resize(w: number, h: number, ratio: number): void {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
    this.finish.uniforms.uRes.value.set(w * ratio, h * ratio);
  }

  flash(color: string, a: number): void {
    const c = new THREE.Color(color);
    this.finish.uniforms.uFlash.value.set(c.r, c.g, c.b, a);
    this.flashA = a;
  }

  render(dt: number, o: { night: number; tilt: number; gray: number }): void {
    const u = this.finish.uniforms;
    this.flashA = Math.max(0, this.flashA - dt * 1.4);
    u.uFlash.value.w = this.flashA;
    u.uTilt.value += (o.tilt - u.uTilt.value) * Math.min(1, dt * 4);
    u.uGray.value += (o.gray - u.uGray.value) * Math.min(1, dt * 5);
    this.bloom.strength = 0.18 + o.night * 0.4;
    this.composer.render(dt);
  }

  dispose(): void {
    this.bloom.dispose();
    this.finish.dispose();
    this.composer.dispose();
  }
}
