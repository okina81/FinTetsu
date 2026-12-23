import * as THREE from 'three';

/** すべての材質で共有する、時刻・風・雲・季節の値。 */
export const env = {
  uTime: { value: 0 },
  /** 0 = 昼, 1 = 夜。 */
  uNight: { value: 0 },
  /** 雲の影の濃さ。 */
  uCloud: { value: 0.28 },
  uWind: { value: 1 },
  /** 山の雪線（これより高いと白い）。 */
  uSnow: { value: 1.7 },
  /** 地面と屋根に積もる雪 0〜1。 */
  uFrost: { value: 0 },
  /** 山肌の木の色。 */
  uForest: { value: new THREE.Color('#4f9a45') },
};

export const NOISE = `
  float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ return vnoise(p)*.55+vnoise(p*2.1+7.)*.3+vnoise(p*4.3+13.)*.15; }
  float cloudShade(vec2 p,float t){ return smoothstep(.52,.74,fbm(p*.055+vec2(t*.018,t*.006))); }`;

type Extra = {
  /** 風でゆれる（木の葉）。 */
  sway?: boolean;
  /** 夜に光る（窓・灯り）。 */
  glow?: boolean;
  /** 冬に白くなる度合い。 */
  frost?: number;
  /** 地面：細かなむらを足す。 */
  ground?: boolean;
  /** 山肌：高さと傾きで森・岩・雪に塗り分ける。 */
  relief?: boolean;
};

/** 標準材質に、雲の影・風・夜の灯り・雪を足す。 */
export function enrich<T extends THREE.MeshStandardMaterial>(
  m: T,
  x: Extra = {},
): T {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, env);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWP; varying vec3 vWN; uniform float uTime, uWind;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        mat4 wMat = modelMatrix;
        #ifdef USE_INSTANCING
          wMat = modelMatrix * instanceMatrix;
        #endif
        #ifdef USE_BATCHING
          wMat = modelMatrix * batchingMatrix;
        #endif
        ${
          x.sway
            ? `vec3 wRoot = (wMat * vec4(0.,0.,0.,1.)).xyz;
               float bend = max(0., transformed.y - .15) * .07 * uWind;
               transformed.x += sin(uTime*1.9 + wRoot.x*.7 + wRoot.z*.5) * bend;
               transformed.z += cos(uTime*1.5 + wRoot.x*.4) * bend * .6;`
            : ''
        }
        vWP = (wMat * vec4(transformed, 1.)).xyz;
        vWN = normalize(mat3(wMat) * objectNormal);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWP; varying vec3 vWN;
        uniform float uTime, uNight, uCloud, uSnow, uFrost; uniform vec3 uForest;
        ${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${
          x.ground || x.relief
            ? `float gn = fbm(vWP.xz*1.7);
               diffuseColor.rgb *= .86 + gn*.28;
               diffuseColor.rgb *= .95 + .1*step(.5, vnoise(vWP.xz*9.));`
            : ''
        }
        ${
          x.relief
            ? `float slope = 1. - vWN.y;
               float up = smoothstep(.06,.5,vWP.y);
               vec3 wood = uForest * (.72 + gn*.6);
               diffuseColor.rgb = mix(diffuseColor.rgb, wood, up);
               float rk = smoothstep(.34,.62,slope + (gn-.5)*.35) * smoothstep(.55,1.1,vWP.y);
               diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.36,.33,.34)*(.7+gn*.7), rk*.85);
               float sn = smoothstep(uSnow, uSnow+.35, vWP.y + (gn-.5)*.7 + vWN.y*.2);
               diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.80,.86,.93), sn);`
            : ''
        }
        ${
          x.frost
            ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.80,.86,.93),
                 uFrost * ${x.frost.toFixed(2)} * smoothstep(.25,.7,vWN.y) * smoothstep(.4,.6,vWP.y));`
            : ''
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        ${
          x.glow
            ? `// 窓ごとに点く時刻をずらす
               float lit = smoothstep(.15,.6, uNight + h21(floor(vWP.xz*.7))*.25 - .12);
               totalEmissiveRadiance += mix(vec3(1.,.72,.32), diffuseColor.rgb*vec3(1.,.8,.5), .35) * lit * 1.15;`
            : ''
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `outgoingLight *= 1. - uCloud * (1.-uNight) * cloudShade(vWP.xz, uTime);
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => JSON.stringify(x);
  return m;
}
