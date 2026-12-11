import * as THREE from '../vendor/three/three.module.min.js';

export const TREE = { bottom: -3.0, top: 3.1, R0: 2.75, ground: -3.35 };
export const treeY = (t) => TREE.bottom + t * (TREE.top - TREE.bottom);
/** t∈[0,1] 从树底到树尖,返回该高度的树冠半径(分五层,每层下宽上窄) */
export function treeRadius(t) {
  const tier = (t * 5) % 1;
  return TREE.R0 * Math.pow(1 - t, 0.95) * (0.8 + 0.2 * Math.pow(1 - tier, 0.8));
}

const rnd = Math.random;
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

// ───────── 粒子树 / 星云 ─────────
const VERT = /* glsl */ `
attribute vec3 aNeb;
attribute vec4 aRand;   // x: 延迟/颜色种子  y: 粒径  z: 亮点权重  w: 相位
attribute float aKind;  // 0 树冠  1 彩带  2 树干  3 地面
uniform float uTime, uMix, uScale, uBase, uLit, uPR, uGain;
uniform vec3 uDeep, uMoss, uC1, uC2, uC3, uNebB, uNebA, uAurLo, uAurHi, uVeilA, uVeilB;
varying vec3 vColor;
varying float vAlpha;
varying float vRay;

void main() {
  float m = clamp(uMix * 1.7 - aRand.x * 0.7, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec3 p = mix(position, aNeb, m);
  float ph = aRand.w * 60.0;
  float sv = fract(aRand.x * 91.7 + aRand.w * 53.3); // 粒径档位

  // 变形途中的涡流
  float s = sin(m * 3.14159);
  p += s * 1.5 * vec3(sin(uTime * 0.7 + ph), cos(uTime * 0.5 + ph * 0.7), sin(uTime * 0.6 + ph * 1.3));
  // 树上轻微呼吸 / 星云里缓慢漂移
  p += mix(0.025, 0.22, m) * vec3(sin(uTime + ph), cos(uTime * 1.1 + ph * 0.6), sin(uTime * 0.9 + ph * 1.7));
  // 星云差速旋转
  float r = length(p.xz);
  float ang = uTime * 0.02 * m / (0.7 + r * 0.22);
  float cs = cos(ang), sn = sin(ang);
  p.xz = mat2(cs, -sn, sn, cs) * p.xz;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float hN = clamp((position.y + 3.4) / 6.6, 0.0, 1.0);
  float l = aRand.z;
  // 极光渐变:树脚青绿 → 树尖蓝紫
  vec3 aur = mix(uAurLo, uAurHi, smoothstep(0.2, 0.95, hN));
  vec3 col;
  float bright = 0.85;
  float alphaMul = 1.0;
  if (aKind < 0.5) {
    col = mix(uDeep, uMoss, aRand.x);
    col = mix(col, aur, 0.35);
    col = mix(col, uC1, smoothstep(0.87, 0.9, l));
    col = mix(col, uC2, smoothstep(0.978, 0.985, l));
    bright = 0.4 + 0.65 * fract(aRand.w * 13.0) + 0.7 * step(0.87, l);
  } else if (aKind < 1.5) {
    col = mix(uC1, uC3, aRand.x); bright = 1.3;
  } else if (aKind < 2.5) {
    col = vec3(0.34, 0.2, 0.1); bright = 0.7;
  } else if (aKind < 3.5) {
    col = mix(uC1, aur, 0.5) * 0.6; bright = 0.7;
  } else if (aKind > 4.5) {
    // 外层薄纱:香槟/玫瑰金/薰衣草色的细碎光点,沿树身有一道缓缓上行的流光
    float flow = 0.5 + 0.5 * sin(uTime * 1.1 - hN * 9.0 + aRand.x * 2.0);
    col = mix(uVeilA, uVeilB, smoothstep(0.2, 0.8, fract(aRand.x * 5.0 + hN * 0.6)));
    bright = 0.6 + 0.85 * flow * flow;
    alphaMul = 0.9;
  } else {
    // 柔焦光斑:大而淡的彩色光晕,营造梦幻景深
    col = mix(aur, uC1, aRand.x * 0.55); bright = 0.95; alphaMul = 0.2;
  }
  // 星云:偏冷的青白星尘,夹杂约 12% 的主题色亮点
  float rr = length(aNeb) / 5.0;  // 核心偏亮白,向外渐变到主题色
  vec3 nebCol = mix(uNebA, uNebB, smoothstep(0.1, 0.95, rr + (aRand.x - 0.5) * 0.35));
  nebCol = mix(nebCol, uC1, step(0.88, fract(aRand.w * 7.0)) * 0.7);
  col = mix(col, nebCol, m * 0.9);
  bright = mix(bright, 1.25, m * 0.85) * (0.8 + 0.5 * sv);

  float tw = 0.72 + 0.28 * sin(uTime * (1.4 + aRand.w * 3.0) + ph);
  if (l > 0.87) tw = 0.45 + 0.55 * sin(uTime * (1.8 + aRand.w * 4.0) + ph);

  // 点灯仪式:自下而上扫过
  float lit = uBase + (1.0 - uBase) * smoothstep(hN - 0.07, hN, uLit);
  float wave = exp(-pow((hN - uLit) * 11.0, 2.0)) * 0.7 * step(0.0, uLit) * (1.0 - m);

  // 粒径差异:大量细小星尘 + 少量大而亮的星(幂律分布)
  float sv4 = sv * sv * sv * sv;
  float spread = mix(0.4 + 3.4 * sv4, 0.5 + 2.2 * sv4, m);
  float size = aRand.y * spread * (1.0 + 0.55 * step(0.87, l) * step(aKind, 0.5) + 0.4 * step(0.5, aKind) * step(aKind, 1.5));
  size *= (0.8 + 0.4 * tw) * (1.0 + wave * 0.6);
  size *= mix(1.0, step(3.5, aKind) > 0.5 ? 1.4 : 1.25, m);
  if (aKind > 4.5) size *= (0.7 + 1.2 * sv4) / spread * (1.0 + 0.4 * step(0.92, sv));
  vRay = (aKind > 4.5 && sv > 0.9 && m < 0.5) ? 1.0 : 0.0;
  gl_PointSize = min(size * uScale / -mv.z, 44.0 * uPR) * (1.0 + 0.6 * vRay);

  vColor = col * bright * (lit + wave) * uGain;
  vAlpha = clamp(tw * (0.55 + 0.45 * lit) * mix(1.0, 0.85, m), 0.0, 1.0) * alphaMul;
}`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vRay;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r2 = dot(q, q);
  if (r2 > 0.25) discard;
  float glow = exp(-r2 * 38.0);
  float core = exp(-r2 * 200.0);
  // 少量闪烁的小十字星芒(只在外层薄纱里)
  float ray = vRay * pow(max(0.0, 1.0 - abs(q.x * q.y) * 150.0), 8.0) * max(0.0, 0.5 - length(q)) * 1.6;
  gl_FragColor = vec4(vColor * (glow * 0.8 + core * 1.5 + ray), vAlpha * max(glow, ray));
}`;

export function buildParticles(count) {
  const n = {
    body: Math.round(count * 0.46),
    veil: Math.round(count * 0.22),
    garland: Math.round(count * 0.13),
    bokeh: Math.round(count * 0.04),
    trunk: Math.round(count * 0.02),
  };
  n.ground = count - n.body - n.veil - n.garland - n.trunk - n.bokeh;
  const pos = new Float32Array(count * 3);
  const neb = new Float32Array(count * 3);
  const rand = new Float32Array(count * 4);
  const kind = new Float32Array(count);
  let i = 0;

  const push = (x, y, z, k, size, light) => {
    pos.set([x, y, z], i * 3);
    // 星云:一整团球形星尘,中心略密,外缘有一圈稀薄的壳勾出轮廓
    const gx = gauss(), gy = gauss(), gz = gauss();
    const gl = Math.hypot(gx, gy, gz) || 1;
    const shell = rnd() < 0.1;
    const R = shell ? 5.0 + gauss() * 0.14 : 4.9 * Math.pow(rnd(), 0.46);
    const nx = (gx / gl) * R, ny = (gy / gl) * R * 0.92, nz = (gz / gl) * R;
    neb.set([nx, ny, nz], i * 3);
    rand.set([rnd(), size, light, rnd()], i * 4);
    kind[i] = k;
    i++;
  };

  for (let k = 0; k < n.body; k++) {
    const t = Math.min(0.995, 1 - Math.sqrt(rnd()));
    const th = rnd() * Math.PI * 2;
    // 内层:收在树冠里面的一团绿意(外壳留给下面的薄纱)
    const r = treeRadius(t) * (0.1 + 0.74 * Math.sqrt(rnd()));
    push(Math.cos(th) * r, treeY(t) + gauss() * 0.05, Math.sin(th) * r, 0, 0.055 + rnd() * 0.06, rnd());
  }
  // 外层薄纱:7 层荷叶边一样的裙摆,边缘微微下垂、起伏,像礼服的轻纱
  for (let k = 0; k < n.veil; k++) {
    const tier = Math.min(6, Math.floor(7 * (1 - Math.sqrt(rnd()))));   // 下面的层更宽,点也更多
    const f = Math.pow(rnd(), 2.2);                         // 层内位置:0 = 裙摆边缘(最亮最密),往上渐渐消散
    const t = Math.min(0.995, (tier + f) / 7);
    const th = rnd() * Math.PI * 2;
    const hem = Math.pow(1 - f, 1.6);
    const wave = Math.sin(th * 6 + tier * 1.7);             // 6 瓣荷叶边,每层错开
    const r = TREE.R0 * Math.pow(1 - t, 0.95) * (0.98 + 0.2 * hem) + 0.16 * wave * hem + 0.03 * gauss();
    const y = treeY(t) - 0.3 * hem * (0.5 + 0.5 * wave) + gauss() * 0.015;
    push(Math.cos(th) * r, y, Math.sin(th) * r, 5, 0.04 + rnd() * 0.045, rnd());
  }
  // 灯带:2 条绕在树外一圈圈盘旋而下的细亮线(越往下圈越大)
  const turns = [6.2, 7.4];
  for (let g = 0; g < 2; g++) {
    const per = Math.floor(n.garland / 2);
    for (let k = 0; k < per; k++) {
      const t = 0.04 + 0.92 * (k / per);
      const th = t * turns[g] * Math.PI * 2 + g * 3.1;
      const r = TREE.R0 * Math.pow(1 - t, 0.95) * 1.1 + 0.3 + (1 - t) * 0.32;
      push(Math.cos(th) * r + gauss() * 0.012, treeY(t) + gauss() * 0.012, Math.sin(th) * r + gauss() * 0.012, 1, 0.05 + rnd() * 0.04, rnd());
    }
  }
  while (i < n.body + n.garland) push(0, treeY(0.99), 0, 1, 0.05, 0.5);
  for (let k = 0; k < n.trunk; k++) {
    const y = -3.55 + rnd() * 0.75;
    push(gauss() * 0.16, y, gauss() * 0.16, 2, 0.04 + rnd() * 0.03, 0);
  }
  for (let k = 0; k < n.bokeh; k++) {
    const t = 0.05 + 0.9 * (1 - Math.sqrt(rnd()));
    const th = rnd() * Math.PI * 2;
    const r = treeRadius(t) * (0.5 + 0.75 * rnd());
    push(Math.cos(th) * r, treeY(t) + gauss() * 0.1, Math.sin(th) * r, 4, 0.5 + rnd() * 0.55, rnd());
  }
  const ringR = [4.3, 5.5, 6.9];
  for (let k = 0; k < n.ground; k++) {
    const th = rnd() * Math.PI * 2;
    if (rnd() < 0.45) {
      const r = ringR[k % 3] + gauss() * 0.025;
      push(Math.cos(th) * r, TREE.ground + gauss() * 0.01, Math.sin(th) * r, 3, 0.05 + rnd() * 0.03, rnd());
    } else {
      const r = Math.sqrt(rnd()) * 4.2;
      push(Math.cos(th) * r, TREE.ground + gauss() * 0.05, Math.sin(th) * r, 3, 0.03 + rnd() * 0.04, rnd());
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aNeb', new THREE.BufferAttribute(neb, 3));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
  geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  const uniforms = {
    uTime: { value: 0 }, uMix: { value: 0 }, uScale: { value: 600 }, uPR: { value: 1 },
    uBase: { value: 1 }, uLit: { value: 2 }, uGain: { value: 0.95 * Math.min(1.1, Math.sqrt(30000 / count)) },
    uDeep: { value: new THREE.Color('#117a58') }, uMoss: { value: new THREE.Color('#37d9a0') },
    uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uC3: { value: new THREE.Color() },
    uNebB: { value: new THREE.Color('#5a6cff') }, uNebA: { value: new THREE.Color('#fff0c8') },
    uAurLo: { value: new THREE.Color('#1a9a62') }, uAurHi: { value: new THREE.Color('#e8c874') },
    uVeilA: { value: new THREE.Color('#ffe7b8') }, uVeilB: { value: new THREE.Color('#f7a9b8') },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, uniforms };
}

// ───────── 飘雪 ─────────
export function buildSnow(count) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  for (let k = 0; k < count; k++) {
    pos.set([(rnd() - 0.5) * 26, rnd() * 18, (rnd() - 0.5) * 26], k * 3);
    seed.set([rnd(), 0.5 + rnd() * 1.1, 0.04 + rnd() * 0.07, rnd()], k * 4); // 相位 / 下落速度 / 粒径 / 出现阈值
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const uniforms = { uTime: { value: 0 }, uStrength: { value: 0.3 }, uScale: { value: 600 }, uPR: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uStrength, uScale, uPR;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(p.y - uTime * aSeed.y, 18.0) - 8.0;
        p.x += sin(uTime * 0.45 + aSeed.x * 40.0) * 0.5;
        p.z += cos(uTime * 0.38 + aSeed.x * 33.0) * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float on = step(aSeed.w, uStrength);
        gl_PointSize = on * min(aSeed.z * 1.25 * uScale / -mv.z, 9.0 * uPR);
        vA = 0.8 * smoothstep(-8.0, -6.0, p.y);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), pow(1.0 - d, 1.4) * vA);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, uniforms };
}

// ───────── 贴图 ─────────
export function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function makeStarTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.12, 'rgba(255,255,255,.7)');
  gr.addColorStop(0.5, 'rgba(255,255,255,.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  // 四角星芒
  g.globalCompositeOperation = 'lighter';
  for (const [len, w] of [[126, 5], [78, 9]]) {
    for (let k = 0; k < 4; k++) {
      g.save();
      g.translate(128, 128);
      g.rotate((k * Math.PI) / 2);
      const sg = g.createLinearGradient(0, 0, len, 0);
      sg.addColorStop(0, 'rgba(255,255,255,.95)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sg;
      g.beginPath();
      g.moveTo(0, -w); g.lineTo(len, 0); g.lineTo(0, w); g.closePath();
      g.fill();
      g.restore();
    }
  }
  return new THREE.CanvasTexture(c);
}
