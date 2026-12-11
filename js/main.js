import * as THREE from '../vendor/three/three.module.min.js';
import { EffectComposer } from '../vendor/three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/three/examples/jsm/postprocessing/UnrealBloomPass.js';
import config from '../config.js';
import { buildBaubles } from './baubles.js';
import { buildParticles, buildSnow, makeGlowTexture, makeStarTexture, TREE, treeY, treeRadius } from './tree.js';
import { MusicBox } from './music.js';
import { GestureEngine, GESTURE_LABEL } from './gesture-logic.js';
import { listPhotos, addPhotos, removePhoto } from './photostore.js';

THREE.ColorManagement.enabled = false; // 着色器里的颜色按「所见即所得」处理

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (x) => x * x * (3 - 2 * x);
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const rndSeed = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

// ───────────────────────── 渲染器 ─────────────────────────
const sceneEl = $('scene');
let renderer;
try {
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) throw new Error('no webgl2');
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: true });
} catch (e) {
  $('loading').classList.add('done');
  $('error-dialog').showModal();
  throw e;
}
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setClearColor(0x000000, 1);
sceneEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const root = new THREE.Group();
scene.add(root);

const qp = new URLSearchParams(location.search);
// 泛光:让亮点有柔和的光晕,是「星空梦幻感」的关键。?bloom=0 可关闭(低端设备)
let composer = null, bloomPass = null;
if (qp.get('bloom') !== '0') {
  try {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.4, 0.5, 1.0);
    // 最后一步把结果按「预乘透明度」贴到画布上,保留透明背景(否则页面背后的星云渐变会被盖成纯黑)
    const out = bloomPass.basic;
    out.transparent = true; out.blending = THREE.CustomBlending;
    out.blendSrc = THREE.OneFactor; out.blendDst = THREE.OneMinusSrcAlphaFactor;
    out.blendSrcAlpha = THREE.OneFactor; out.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    composer.addPass(bloomPass);
  } catch (e) { console.warn('泛光不可用,已降级', e); composer = null; }
}
const wide = innerWidth > 900 && matchMedia('(pointer:fine)').matches;
const COUNT = Number(qp.get('n')) || (wide ? 15000 : 8500);

const { points: tree, uniforms: U } = buildParticles(COUNT);
root.add(tree);
const baubles = buildBaubles(wide ? 40 : 24);
root.add(baubles.group);
scene.add(baubles.lights);
const { points: snow, uniforms: SU } = buildSnow(wide ? 1400 : 700);
scene.add(snow);

// 背景:原来由 CSS 的几团光晕提供,开了泛光后画布要整幅不透明,所以改成在 WebGL 里画同样的渐变,并随主题染色
const backdropU = { uHalo: { value: new THREE.Color('#0d3a2e') } };
{
  const mat = new THREE.ShaderMaterial({
    uniforms: backdropU, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform vec3 uHalo;
      vec3 blob(vec2 c, vec2 rad, vec3 c0, vec3 c1, float a0, float a1, float mid, float end) {
        float d = length((vUv - c) / rad);
        float a = mix(a0, a1, smoothstep(0.0, mid, d)) * (1.0 - smoothstep(mid, end, d));
        return mix(c0, c1, smoothstep(0.0, mid, d)) * a;
      }
      void main() {
        vec3 col = vec3(0.027, 0.051, 0.071);
        col += blob(vec2(0.5, 0.66), vec2(0.495, 0.566), vec3(0.086, 0.306, 0.36), vec3(0.157, 0.157, 0.43), 0.32, 0.12, 0.45, 0.68);
        col += blob(vec2(0.82, 0.145), vec2(0.42, 0.53), vec3(0.376, 0.204, 0.47), vec3(0.376, 0.204, 0.47), 0.26, 0.2, 0.3, 0.65);
        col += blob(vec2(0.135, 0.10), vec2(0.39, 0.42), vec3(0.118, 0.353, 0.43), vec3(0.118, 0.353, 0.43), 0.2, 0.15, 0.3, 0.65);
        col += uHalo * 0.7 * exp(-length((vUv - vec2(0.5, 0.5)) * vec2(1.5, 1.0)) * 3.4);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false; quad.renderOrder = -1000;
  scene.add(quad);
}

// 远景星空:大小、色温各不相同,并且各自闪烁
const bgStarU = { uTime: { value: 0 }, uPR: { value: 1 } };
{
  const n = 1400;
  const p = new Float32Array(n * 3), sd = new Float32Array(n * 4);
  const r = rndSeed(11);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, b = Math.acos(2 * r() - 1), d = 60 + r() * 30;
    p.set([d * Math.sin(b) * Math.cos(a), Math.abs(d * Math.cos(b)) * 0.8 - 8, d * Math.sin(b) * Math.sin(a)], i * 3);
    sd.set([r(), r(), r(), r()], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: bgStarU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 aSeed; uniform float uTime, uPR; varying vec3 vC; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.5 + 0.5 * sin(uTime * (0.6 + aSeed.x * 2.2) + aSeed.y * 40.0);
        float big = step(0.93, aSeed.z);
        gl_PointSize = uPR * (1.4 + aSeed.w * 1.6 + big * 3.6) * (0.75 + 0.5 * tw);
        vC = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.92, 0.72), step(0.7, aSeed.y)) * (0.45 + 0.7 * tw + big * 0.6);
        vA = 0.8;
      }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ vec2 q = gl_PointCoord - 0.5; float r2 = dot(q, q); if (r2 > 0.25) discard;
        float a = exp(-r2 * 18.0); gl_FragColor = vec4(vC * (a + exp(-r2 * 120.0)), vA * a); }`,
  });
  const stars = new THREE.Points(g, mat);
  stars.name = 'bgstars';
  stars.frustumCulled = false;
  scene.add(stars);
}

// 树顶星
const starMat = new THREE.SpriteMaterial({ map: makeStarTexture(), color: 0xffe3a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
const topStar = new THREE.Sprite(starMat);
topStar.position.set(0, treeY(1) + 0.12, 0);
topStar.renderOrder = 5;
root.add(topStar);

// ───────────────────────── 主题 ─────────────────────────
const THEMES = {
  gold: { name: '香槟星夜', c1: '#ffd98a', c2: '#fff0c8', c3: '#f0c47a', neb: '#ff9f4d', nebA: '#fff0c8', deep: '#0f6b3c', moss: '#3fcf7a', aurLo: '#1a9a62', aurHi: '#e8c874', veilA: '#ffd9a0', veilB: '#ff9fb8', halo: '#0c3d2e' },
  rose: { name: '玫瑰之约', c1: '#ff9db4', c2: '#ffe0e8', c3: '#e8a0ba', neb: '#c05cff', nebA: '#ffd2e2', deep: '#9a2557', moss: '#ff7aa5', aurLo: '#c8406f', aurHi: '#ffb4cc', veilA: '#ffc4d6', veilB: '#ffb07a', halo: '#3d1428' },
  ice: { name: '极光之森', c1: '#9de6f0', c2: '#e4fbff', c3: '#8fc9e6', neb: '#3f86ff', nebA: '#c4f4ff', deep: '#0b6a86', moss: '#5fe3e8', aurLo: '#1aa0b0', aurHi: '#8fa6ff', veilA: '#a8e0ff', veilB: '#c9a2ff', halo: '#0b2c48' },
};
const THEME_KEYS = Object.keys(THEMES);
let themeKey = 'gold';
const themeAuto = true; // 三套配色自动轮换
let themeTimer = 0;
const TK = ['c1', 'c2', 'c3', 'neb', 'nebA', 'deep', 'moss', 'aurLo', 'aurHi', 'veilA', 'veilB', 'halo'];
const UK = { c1: 'uC1', c2: 'uC2', c3: 'uC3', neb: 'uNebB', nebA: 'uNebA', deep: 'uDeep', moss: 'uMoss', aurLo: 'uAurLo', aurHi: 'uAurHi', veilA: 'uVeilA', veilB: 'uVeilB', halo: backdropU.uHalo };
const tgt = Object.fromEntries(TK.map((k) => [k, new THREE.Color()]));
const uni = (k) => (typeof UK[k] === 'string' ? U[UK[k]] : UK[k]);
function applyTheme(key, instant = false) {
  themeKey = key;
  const t = THEMES[key];
  baubles.setPalette(key, instant);
  for (const k of TK) { tgt[k].set(t[k]); if (instant) uni(k).value.copy(tgt[k]); }
}
applyTheme('gold', true);

// ───────────────────────── 礼物与照片 ─────────────────────────
const GIFT_STYLES = [
  ['#e0485c', '#ffe3a0'], ['#f6e6d0', '#f0839c'], ['#35b393', '#ffe3a0'], ['#f0a24a', '#fff2cc'],
  ['#5fb8d4', '#ffe3a0'], ['#c777b8', '#fff2cc'], ['#8fc468', '#ffe3a0'], ['#f4b3c6', '#e6bd5c'],
];
const giftBox = new THREE.BoxGeometry(1, 1, 1);
const giftBow = new THREE.TorusGeometry(0.17, 0.055, 10, 18);
const glowTex = makeGlowTexture();
/** 立体礼物盒:盒身 + 盖子 + 十字缎带 + 蝴蝶结,边长约 0.62 */
function makeGiftMesh([body, ribbon]) {
  const g = new THREE.Group();
  // 自发光让礼物在深色背景里也明亮鲜艳,不会发暗
  const mk = (c, sh) => {
    const col = new THREE.Color().setHex(parseInt(c.slice(1), 16), THREE.LinearSRGBColorSpace);
    return new THREE.MeshPhongMaterial({ color: col, emissive: col.clone().multiplyScalar(0.42), shininess: sh, transparent: true });
  };
  const mBody = mk(body, 40), mRib = mk(ribbon, 90);
  const add = (geo, mat, sx, sy, sz, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.renderOrder = 6; g.add(m); return m; };
  add(giftBox, mBody, 0.74, 0.5, 0.74, 0, -0.1, 0);          // 盒身
  add(giftBox, mBody, 0.82, 0.18, 0.82, 0, 0.24, 0);          // 盖子
  add(giftBox, mRib, 0.14, 0.5, 0.76, 0, -0.1, 0);            // 缎带(竖)
  add(giftBox, mRib, 0.76, 0.5, 0.14, 0, -0.1, 0);            // 缎带(横)
  add(giftBox, mRib, 0.14, 0.19, 0.84, 0, 0.245, 0);
  add(giftBox, mRib, 0.84, 0.19, 0.14, 0, 0.245, 0);
  const b1 = add(giftBow, mRib, 1, 1, 0.8, -0.14, 0.4, 0); b1.rotation.set(0, 0.2, 0.9);
  const b2 = add(giftBow, mRib, 1, 1, 0.8, 0.14, 0.4, 0); b2.rotation.set(0, -0.2, -0.9);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setHex(parseInt(ribbon.slice(1), 16), THREE.LinearSRGBColorSpace), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(2.1); halo.renderOrder = 5; g.add(halo);
  g.userData = { mats: [mBody, mRib], halo };
  return g;
}

function makePolaroid(src, caption) {
  const W = 256, H = 304;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f3ede0'; g.fillRect(0, 0, W, H);
  const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
  const side = Math.min(sw, sh);
  g.drawImage(src, (sw - side) / 2, (sh - side) / 2, side, side, 12, 12, 232, 232);
  if (caption) {
    g.fillStyle = '#4a4034';
    g.font = '19px Georgia,"Songti SC",serif';
    g.textAlign = 'center';
    g.fillText(caption.length > 14 ? caption.slice(0, 13) + '…' : caption, W / 2, 278);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return { tex, canvas: c };
}
const loadImageOnce = (url) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
/** 网络抖动时自动重试,避免偶尔少一张照片 */
const loadImage = async (url) => { for (let k = 0; ; k++) { try { return await loadImageOnce(url); } catch (e) { if (k >= 2) throw e; await new Promise((r) => setTimeout(r, 400 * (k + 1))); } } };

/** 汇总所有照片:仓库里预置的 + 访客在本机上传的 */
async function gatherPhotos() {
  const out = [];
  const presets = await Promise.allSettled((config.photos || []).map(async (p) => (
    { ...makePolaroid(await loadImage(p.src), p.caption || ''), src: p.src, caption: p.caption || '', userId: null }
  )));
  presets.forEach((r, i) => {
    if (r.status === 'fulfilled') out.push(r.value);
    else console.warn('照片加载失败:', config.photos[i].src);
  });
  for (const u of await listPhotos()) {
    try {
      const bmp = await createImageBitmap(u.blob);
      out.push({ ...makePolaroid(bmp, ''), src: URL.createObjectURL(u.blob), caption: '', userId: u.id });
    } catch {}
  }
  return out;
}

let items = [];
const itemGroup = new THREE.Group();
root.add(itemGroup);
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const nebT = new THREE.Vector3();
let giftsOpened = new Set();

function nebulaSpot(r) {
  const z = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - z * z);
  const rad = 1.9 + Math.cbrt(r()) * 3.1;
  return new THREE.Vector3(q * Math.cos(a) * rad, z * rad * 0.9, q * Math.sin(a) * rad);
}

const GIFT_A = 3.6, GIFT_B = 3.0;

// 星云漫游:照片和礼物都排在「正对镜头的平面」里(像礼物环一样),
// 用 Vogel 螺旋铺开,再迭代推开重叠;放不下就整体缩小一点。
// 这样无论怎么拖动旋转,它们在屏幕上的相对位置不变,永远不会前后叠在一起。
let nebScale = 1;
function layoutNebula() {
  if (!items.length) return;
  const D = distBase * MODES.nebula.zoom;
  const HH = D * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), HW = HH * camera.aspect;
  const Ax = (wide ? 0.44 : 0.82) * HW, Ay = (wide ? 0.76 : 0.42) * HH, pad = 0.14; // 桌面:左有标题、右有手势面板,中间留给它们
  const ps = wide ? 1.1 : 1.3;                       // 星云里照片的显示比例
  const base = items.map((it) => it.type === 'gift' ? [0.62, 0.62] : [0.39 * ps, 0.465 * ps]);
  const N = items.length;
  for (let attempt = 0; attempt < 10; attempt++) {
    const sc = 1 - attempt * 0.06;
    const sz = base.map(([w, h], i) => items[i].type === 'gift' ? [w * 0.95 * 1.04 * sc + pad, h * 0.95 * 1.04 * sc + pad] : [w * sc + pad, h * sc + pad]);
    const P = items.map((_, k) => { const rho = Math.sqrt((k + 0.5) / N), a = k * 2.399963; return [Math.cos(a) * rho * Ax, Math.sin(a) * rho * Ay]; });
    let clean = false;
    for (let iter = 0; iter < 400 && !clean; iter++) {
      clean = true;
      for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
        const ox = sz[i][0] + sz[j][0] - Math.abs(P[i][0] - P[j][0]), oy = sz[i][1] + sz[j][1] - Math.abs(P[i][1] - P[j][1]);
        if (ox <= 0 || oy <= 0) continue;
        clean = false;
        if (ox < oy) { const sg = P[i][0] < P[j][0] ? -1 : 1, mv = ox / 2 + 1e-3; P[i][0] += sg * mv; P[j][0] -= sg * mv; }
        else { const sg = P[i][1] < P[j][1] ? -1 : 1, mv = oy / 2 + 1e-3; P[i][1] += sg * mv; P[j][1] -= sg * mv; }
      }
      for (const p of P) { const e = Math.hypot(p[0] / Ax, p[1] / Ay); if (e > 1) { p[0] /= e; p[1] /= e; } }
    }
    // 椭圆夹紧之后再确认一次是否真的没有重叠
    let ok = true;
    for (let i = 0; i < N && ok; i++) for (let j = i + 1; j < N; j++)
      if (sz[i][0] + sz[j][0] - Math.abs(P[i][0] - P[j][0]) > 0 && sz[i][1] + sz[j][1] - Math.abs(P[i][1] - P[j][1]) > 0) { ok = false; break; }
    nebScale = sc;
    items.forEach((it, i) => { it.np = it.np || new THREE.Vector3(); it.np.set(P[i][0], P[i][1], 0); });
    if (ok) break;
  }
}
async function buildItems() {
  itemGroup.children.slice().forEach((c) => { itemGroup.remove(c); c.traverse?.((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); });
  const photos = await gatherPhotos();
  const gifts = config.gifts.map((g, i) => ({ type: 'gift', i, data: g }));
  const list = [...gifts, ...photos.map((p, i) => ({ type: 'photo', i, data: p }))];
  const r = rndSeed(7);
  for (let k = list.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [list[k], list[j]] = [list[j], list[k]]; }
  const N = list.length;
  items = list.map((it, k) => {
    const t = 0.1 + 0.72 * ((k + 0.5) / N);
    const th = k * 2.399963;
    const rad = treeRadius(t) * 0.97 + (it.type === 'photo' ? 0.1 : 0.04);
    const tree = new THREE.Vector3(Math.cos(th) * rad, treeY(t), Math.sin(th) * rad);
    const o = { ...it, tree, neb: nebulaSpot(r), th, alpha: 1, phase: r() * 6.28, size: it.type === 'photo' ? 0.9 : 0.5 };
    // 「寻找礼物」:礼物沿一圈螺旋均匀铺开(高低错落),照片收到中心淡淡地陪衬
    if (it.type === 'gift') {
      // 寻找礼物:10 份礼物排成一个正对镜头的圆环(像花环/钟面),等间距、跟着镜头走,
      // 所以不管怎么拖动旋转,礼物之间永远不会前后重叠;环自己在画面内缓缓转动
      const n = config.gifts.length;
      o.ga = it.i / n * Math.PI * 2 + 0.3;
      o.gp = new THREE.Vector3();
    } else o.gp = o.neb.clone().multiplyScalar(0.5);
    if (it.type === 'gift') {
      o.obj = makeGiftMesh(GIFT_STYLES[it.i % GIFT_STYLES.length]);
      o.mats = o.obj.userData.mats;
      o.halo = o.obj.userData.halo;
      o.obj.scale.setScalar(o.size);
    } else {
      const g = new THREE.Group();
      const geo = new THREE.PlaneGeometry(0.78, 0.93);
      const front = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: it.data.tex, transparent: true }));
      const back = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xcdc3ae, transparent: true }));
      back.rotation.y = Math.PI; back.position.z = -0.004;
      g.add(front, back);
      o.mats = [front.material, back.material];
      o.obj = g;
      o.qTree = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14, Math.atan2(tree.x, tree.z), (r() - 0.5) * 0.18, 'YXZ'));
      o.size = 0.93;
    }
    o.obj.position.copy(tree);
    itemGroup.add(o.obj);
    return o;
  });
  layoutNebula();
  updateGiftCount();
}
/** buildItems 串行化:启动时的首次构建还没完成就上传照片时不会并发执行 */
let building = Promise.resolve();
const rebuildItems = () => (building = building.catch(() => {}).then(buildItems));

function updateGiftCount() {
  const left = config.gifts.length - giftsOpened.size;
  $('gift-left').textContent = left;
}

// ───────────────────────── 模式 / 状态 ─────────────────────────
const MODES = {
  tree: { n: '01 / 03', name: 'THE WISHING TREE', zoom: wide ? 0.88 : 0.92 },
  nebula: { n: '02 / 03', name: 'NEBULA DRIFT', zoom: wide ? 1.04 : 1.3 },
  gifts: { n: '03 / 03', name: 'FIND THE GIFTS', zoom: wide ? 1.04 : 1.3 },
};
let mode = 'tree';
let mix = 0, gmix = 0;
function setMode(m, quiet) {
  if (!MODES[m] || m === mode) return;
  mode = m;
  document.querySelectorAll('.mode-dock button').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
  if (!quiet) toast({ tree: '星云聚合成了一棵树', nebula: '星云散开了,慢慢漫游吧', gifts: `星云里藏着 ${config.gifts.length - giftsOpened.size} 份礼物` }[m]);
}
document.querySelectorAll('.mode-dock button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// ───────────────────────── 相机与交互 ─────────────────────────
let yaw = 0.6, yawVel = 0, pitch = 0.2, userZoom = 1, zoomCur = 1, distBase = 16;
let lastInteract = -10;
const pointers = new Map();
let press = null;

function resize() {
  const w = innerWidth, h = innerHeight;
  const pr = Math.min(devicePixelRatio || 1, wide ? 1.75 : (composer ? 1.5 : 2));
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  if (composer) { composer.setPixelRatio(pr); composer.setSize(w, h); }
  camera.aspect = w / h;
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const dV = 4.3 / Math.tan(vfov / 2) / 0.86; // 树高(约 7.4)占画面高度的 ~72%,给底部按钮留出空间
  const dH = 3.9 / Math.tan(hfov / 2) / 0.86;
  distBase = Math.max(dV, dH);
  // 窄屏时文字压在上方,把树往下挪一点
  const shift = w < 900 ? h * 0.1 : 0;
  camera.setViewOffset(w, h, 0, -shift, w, h);
  camera.updateProjectionMatrix();
  layoutNebula();
  const scale = (h * pr) / (2 * Math.tan(vfov / 2));
  U.uScale.value = scale; U.uPR.value = pr;
  SU.uScale.value = scale; SU.uPR.value = pr; bgStarU.uPR.value = pr;
}
addEventListener('resize', resize);
resize();

sceneEl.addEventListener('pointerdown', (e) => {
  sceneEl.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  press = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
  yawVel = 0;
  lastInteract = clock.elapsedTime;
});
sceneEl.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) { if (e.pointerType === 'mouse') hover(e.clientX, e.clientY); return; }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const before = Math.hypot(a.x - b.x, a.y - b.y);
    p.x = e.clientX; p.y = e.clientY;
    const after = Math.hypot(a.x - b.x, a.y - b.y);
    if (before > 0 && after > 0) userZoom = clamp(userZoom * (before / after), 0.5, 1.7);
    if (press) press.moved += 99;
  } else {
    p.x = e.clientX; p.y = e.clientY;
    yaw += dx * 0.0062;
    yawVel = dx * 0.0062 * 60;
    pitch = clamp(pitch + dy * 0.004, -0.2, 0.75);
    if (press) press.moved += Math.abs(dx) + Math.abs(dy);
  }
  lastInteract = clock.elapsedTime;
});
const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (press && pointers.size === 0) {
    if (press.moved < 8 && performance.now() - press.t < 600 && e.type === 'pointerup') clickAt(e.clientX, e.clientY, e.pointerType);
    press = null;
  }
};
sceneEl.addEventListener('pointerup', endPointer);
sceneEl.addEventListener('pointercancel', endPointer);
sceneEl.addEventListener('wheel', (e) => {
  e.preventDefault();
  userZoom = clamp(userZoom * Math.exp(e.deltaY * 0.0012), 0.5, 1.7);
  lastInteract = clock.elapsedTime;
}, { passive: false });

// ── 屏幕拾取 ──
const camPos = new THREE.Vector3();
function itemScreen(it, W, H) {
  it.obj.getWorldPosition(tmpV);
  const d = tmpV.distanceTo(camPos);
  const p = tmpV.clone().project(camera);
  if (p.z > 1) return null;
  // 注意 setViewOffset 会让投影偏移,用相机矩阵直接得到屏幕坐标即可
  return { x: (p.x * 0.5 + 0.5) * W, y: (-p.y * 0.5 + 0.5) * H, d };
}
function pick(px, py, radiusBoost = 0) {
  const W = innerWidth, H = innerHeight;
  const pxPerUnit = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  let best = null, bestD = 1e9;
  for (const it of items) {
    if (it.opened || it.alpha < 0.45) continue;
    const s = itemScreen(it, W, H);
    if (!s) continue;
    const unit = it.type === 'gift' ? it.obj.scale.x : it.size * it.obj.scale.x;
    const reach = Math.max(26, (unit * pxPerUnit) / s.d * 0.6) + radiusBoost;
    const d = Math.hypot(s.x - px, s.y - py);
    if (d < reach && d < bestD) { best = it; bestD = d; }
  }
  return best;
}
const tip = $('gift-tooltip');
function hover(x, y) {
  const it = pick(x, y);
  sceneEl.style.cursor = it ? 'pointer' : '';
  if (it) {
    tip.hidden = false;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
    tip.textContent = it.type === 'gift' ? '✧ 一份礼物 · 点击拆开' : '✧ 一张照片';
  } else tip.hidden = true;
}
function clickAt(x, y, type) {
  const it = pick(x, y, type === 'touch' ? 18 : 0);
  if (it) activate(it);
}

// ───────────────────────── 礼物卡片 / 照片 ─────────────────────────
const giftDlg = $('gift-dialog');
const photoDlg = $('photo-dialog');
let currentGift = null;
const dialogOpen = () => giftDlg.open || photoDlg.open;

function activate(it) {
  if (dialogOpen()) return;
  if (it.type === 'gift') openGift(it); else openPhoto(it);
}
function openGift(it) {
  currentGift = it;
  music.chime();
  giftsOpened.add(it.i);
  it.opened = true;
  it.obj.visible = false;
  updateGiftCount();
  const g = it.data;
  const total = config.gifts.length;
  $('gift-title').textContent = g.title;
  $('gift-message').textContent = g.message;
  $('gift-counter').textContent = `第 ${giftsOpened.size} 份 · 共 ${total} 份`;
  $('gift-signature').textContent = (config.signature || '') + (config.sender ? `  —— ${config.sender}` : '');
  const vis = $('gift-visual');
  vis.replaceChildren();
  const pool = items.filter((x) => x.type === 'photo');
  if (pool.length) {
    const ph = pool[it.i % pool.length].data;
    const img = document.createElement('img');
    img.src = ph.src; img.alt = ph.caption || '';
    vis.append(img);
  } else {
    vis.innerHTML = '<div class="gift-illustration"><div class="gift-lid"></div><div class="gift-box"></div><span>✧</span><span>✦</span><span>✧</span></div>';
  }
  $('another-gift').hidden = giftsOpened.size >= total;
  giftDlg.showModal();
}
function openPhoto(it) {
  music.photo();
  $('photo-big').src = it.data.src;
  $('photo-caption').textContent = it.data.caption || '';
  const rm = $('photo-remove');
  rm.hidden = it.data.userId == null;
  rm.onclick = async () => { await removePhoto(it.data.userId); photoDlg.close(); await buildItems(); toast('已从树上取下'); };
  photoDlg.showModal();
}
function openRandomGift() {
  if (dialogOpen()) return;
  let left = items.filter((x) => x.type === 'gift' && !x.opened);
  if (!left.length) {
    giftsOpened = new Set();
    items.forEach((x) => { if (x.type === 'gift') { x.opened = false; x.obj.visible = true; } });
    updateGiftCount();
    toast('新的一轮,把礼物重新藏好了');
    left = items.filter((x) => x.type === 'gift');
  }
  if (left.length) openGift(left[Math.floor(Math.random() * left.length)]);
}
$('another-gift').addEventListener('click', () => { giftDlg.close(); openRandomGift(); });
$('keep-gift').addEventListener('click', () => { giftDlg.close(); toast('心意已经收好了 ♡'); });
$('gift-close').addEventListener('click', () => giftDlg.close());
$('photo-close').addEventListener('click', () => photoDlg.close());
for (const d of [giftDlg, photoDlg]) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
giftDlg.addEventListener('close', () => {
  if (giftsOpened.size >= config.gifts.length) toast(`${config.gifts.length} 份心意都拆完啦`);
});

// 上传照片
$('photo-button').addEventListener('click', () => $('photo-input').click());
$('photo-input').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  toast('正在把照片挂上树…');
  const n = await addPhotos(files);
  await rebuildItems();
  setMode('tree', true);
  toast(n ? `已挂上 ${n} 张照片 · 只保存在这台设备里` : '没有可用的图片');
});

// ───────────────────────── 点灯 / 飘雪 / 音乐 ─────────────────────────
let lighting = false, lightT0 = 0;
function lightCeremony() {
  if (lighting) return;
  if (mode !== 'tree') setMode('tree', true);
  lighting = true;
  lightT0 = clock.elapsedTime;
  U.uBase.value = 0.1;
  $('ceremony-progress').hidden = false;
  toast('点灯仪式 · 愿你的每一天都被点亮');
}
let snowHeavyUntil = 0, snowToggle = false;
function burstSnow() {
  snowHeavyUntil = clock.elapsedTime + 14;
  toast('漫天飘雪 ❄');
}
$('lighting-button').addEventListener('click', lightCeremony);
$('snow-button').addEventListener('click', () => {
  snowToggle = !snowToggle;
  $('snow-button').setAttribute('aria-pressed', String(snowToggle));
  toast(snowToggle ? '雪下大了 ❄' : '雪小了');
});

const music = new MusicBox((m) => {
  $('music').classList.toggle('on', m.playing);
});
$('music').addEventListener('click', () => music.toggle());
music.autoplay();

// 沉浸 / 全屏
function setImmersive(v) {
  document.body.classList.toggle('immersive', v);
  $('hide-ui').setAttribute('aria-pressed', String(v));
  $('show-ui').hidden = !v;
}
$('hide-ui').addEventListener('click', () => setImmersive(true));
$('show-ui').addEventListener('click', () => setImmersive(false));
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
$('fullscreen').addEventListener('click', toggleFullscreen);
$('mobile-gesture-toggle').addEventListener('click', () => {
  const open = $('gesture-panel').classList.toggle('open');
  $('mobile-gesture-toggle').setAttribute('aria-expanded', String(open));
});
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'h') setImmersive(!document.body.classList.contains('immersive'));
  else if (k === 'escape') setImmersive(false);
  else if (k === 'm') music.toggle();
  else if (k === 'f') toggleFullscreen();
  else if (k === 'l') lightCeremony();
  else if (k === 's') $('snow-button').click();
});

// ───────────────────────── 摄像头手势 ─────────────────────────
const engine = new GestureEngine();
let landmarker = null, camStream = null, camOn = false, camBusy = false, lastVideoTime = -1;
const video = $('webcam'), overlay = $('hand-overlay'), octx = overlay.getContext('2d');
const cursorEl = $('hand-cursor');
let cur = { x: 0.5, y: 0.5, ok: false };
const HAND_LINES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

function setCamUI(state, text) {
  $('camera-dot').className = 'status-dot' + (state === 'on' ? ' on' : state === 'busy' ? ' busy' : '');
  if (text) $('camera-description').textContent = text;
  $('camera-toggle-label').textContent = camOn ? '关闭摄像头手势' : '开启摄像头手势';
  $('camera-toggle').classList.toggle('on', camOn);
}

async function startCamera() {
  if (camBusy) return;
  if (!navigator.mediaDevices?.getUserMedia || !isSecureContext) {
    setCamUI('off', '摄像头需要 HTTPS 或 localhost 才能使用。');
    return toast('当前页面不是 HTTPS,无法开启摄像头');
  }
  camBusy = true;
  setCamUI('busy', '正在唤醒手势识别…第一次需要加载约 8MB 的模型。');
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    video.srcObject = camStream;
    await video.play();
    if (!landmarker) {
      const { FilesetResolver, HandLandmarker } = await import('../vendor/mediapipe/vision_bundle.mjs');
      const fileset = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe/wasm', import.meta.url).href);
      const base = { modelAssetPath: new URL('../vendor/mediapipe/hand_landmarker.task', import.meta.url).href };
      const opts = { runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 };
      try { landmarker = await HandLandmarker.createFromOptions(fileset, { ...opts, baseOptions: { ...base, delegate: 'GPU' } }); }
      catch { landmarker = await HandLandmarker.createFromOptions(fileset, { ...opts, baseOptions: { ...base, delegate: 'CPU' } }); }
    }
    camOn = true;
    engine.reset();
    $('camera-preview').hidden = false;
    setCamUI('on', '把手放进画面里,试试左边列表里的手势。');
    if (innerWidth <= 900) $('gesture-panel').classList.add('open');
  } catch (err) {
    console.error(err);
    stopCamera();
    const denied = err?.name === 'NotAllowedError';
    setCamUI('off', denied ? '没有拿到摄像头权限,请在浏览器地址栏允许后重试。' : '手势识别启动失败,请刷新后重试。');
    toast(denied ? '需要允许摄像头权限' : '手势识别启动失败');
  } finally { camBusy = false; }
}
function stopCamera() {
  camOn = false;
  camStream?.getTracks().forEach((t) => t.stop());
  camStream = null;
  video.srcObject = null;
  $('camera-preview').hidden = true;
  cursorEl.hidden = true;
  engine.reset();
  setCamUI('off', '伸出手,与星光相遇。');
}
$('camera-toggle').addEventListener('click', () => (camOn ? stopCamera() : startCamera()));

function drawHand(lm) {
  octx.clearRect(0, 0, 320, 240);
  if (!lm) return;
  octx.strokeStyle = 'rgba(232,201,135,.85)'; octx.lineWidth = 2;
  for (const [a, b] of HAND_LINES) { octx.beginPath(); octx.moveTo(lm[a].x * 320, lm[a].y * 240); octx.lineTo(lm[b].x * 320, lm[b].y * 240); octx.stroke(); }
  octx.fillStyle = '#fff';
  for (const p of lm) { octx.beginPath(); octx.arc(p.x * 320, p.y * 240, 2.4, 0, 7); octx.fill(); }
}

function handleGesture(ev) {
  switch (ev.type) {
    case 'rotate': {
      // 手掌移动 → 转成角速度并平滑,松手后靠惯性继续滑行(而不是逐帧硬跳)
      const now = clock.elapsedTime, step = clamp(now - (handleGesture.lastRot ?? now - 0.033), 0.016, 0.1);
      handleGesture.lastRot = now;
      const v = clamp(ev.dx * 6 / step, -7, 7);
      yawVel += (v - yawVel) * 0.35;
      lastInteract = now;
      break;
    }
    case 'gather': if (mode !== 'tree') setMode('tree'); break;
    case 'scatter': if (mode === 'tree') setMode('nebula'); break;
    case 'gifts': if (mode !== 'gifts') setMode('gifts'); break;
    case 'light': lightCeremony(); break;
    case 'snow': burstSnow(); break;
    case 'music': music.toggle(); toast(music.playing ? '音乐继续 ♪' : '音乐暂停'); break;
    case 'push':
      if (giftDlg.open) { giftDlg.close(); toast('礼物收起来了'); }
      else if (photoDlg.open) photoDlg.close();
      break;
    case 'pinch': {
      if (dialogOpen()) break;
      const it = pick(screenCursor.x, screenCursor.y, 70);
      if (it) activate(it); else toast('把指尖靠近一份礼物,再捏合');
      break;
    }
  }
}
const screenCursor = { x: 0, y: 0 };
function cursorFrame(dt) {
  if (!cur.ok) return;
  const k = damp(18, dt);
  cur.x += (cur.tx - cur.x) * k; cur.y += (cur.ty - cur.y) * k;
  screenCursor.x = cur.x * innerWidth; screenCursor.y = cur.y * innerHeight;
  cursorEl.style.transform = `translate(${screenCursor.x}px,${screenCursor.y}px)`;
}
function gestureFrame() {
  if (!camOn || !landmarker || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const now = performance.now();
  const res = landmarker.detectForVideo(video, now);
  const lm = res.landmarks?.[0] || null;
  drawHand(lm);
  const out = engine.process(lm, now / 1000);
  $('gesture-status').textContent = GESTURE_LABEL[out.name] || '';
  if (out.hand && out.cursor) {
    // 手只会在画面中间活动,把中间区域放大映射到整个屏幕
    const tx = clamp((out.cursor.x - 0.5) * 1.6 + 0.5, 0, 1), ty = clamp((out.cursor.y - 0.5) * 1.6 + 0.5, 0, 1);
    // 识别只有 ~30fps:这里只记目标点,光标在每个渲染帧里平滑追过去(见 cursorFrame)
    cur.tx = tx; cur.ty = ty;
    if (!cur.ok) { cur.x = tx; cur.y = ty; }
    cur.ok = true;
    cursorEl.hidden = false;
    cursorEl.classList.toggle('pinching', out.name === 'pinch');
    cursorEl.classList.toggle('near', !!pick(screenCursor.x, screenCursor.y, 70) && !dialogOpen());
  } else { cur.ok = false; cursorEl.hidden = true; }
  for (const ev of out.events) handleGesture(ev);
}

// ───────────────────────── 主循环 ─────────────────────────
const clock = new THREE.Clock();
const qCam = new THREE.Quaternion();
const nrm = new THREE.Vector3();
let first = true;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  gestureFrame();
  cursorFrame(dt);

  // 主题
  if (themeAuto) {
    themeTimer += dt;
    if (themeTimer > 12) { themeTimer = 0; applyTheme(THEME_KEYS[(THEME_KEYS.indexOf(themeKey) + 1) % THEME_KEYS.length]); }
  }
  const k = damp(1.6, dt);
  for (const key of TK) uni(key).value.lerp(tgt[key], k);
  starMat.color.copy(U.uC1.value);

  // 模式过渡
  const target = mode === 'tree' ? 0 : 1;
  mix += (target - mix) * damp(1.7, dt);
  if (Math.abs(target - mix) < 0.0005) mix = target;
  const gTarget = mode === 'gifts' ? 1 : 0;
  gmix += (gTarget - gmix) * damp(2.0, dt);
  if (Math.abs(gTarget - gmix) < 0.0005) gmix = gTarget;
  const gm = smooth(clamp(gmix, 0, 1));
  U.uMix.value = mix;
  U.uTime.value = t; SU.uTime.value = t; bgStarU.uTime.value = t;
  const m = smooth(clamp(mix, 0, 1));
  baubles.update(t, m, U.uLit.value, U.uBase.value, k);

  // 点灯
  if (lighting) {
    const p = (t - lightT0) / 4.6;
    U.uLit.value = -0.12 + 1.35 * smooth(clamp(p, 0, 1));
    $('ceremony-progress').querySelector('i').style.width = clamp(p, 0, 1) * 100 + '%';
    if (p >= 1) {
      lighting = false;
      U.uBase.value = 1; U.uLit.value = 2;
      $('ceremony-progress').hidden = true;
    }
  }
  const flare = lighting ? 1 + 0.8 * Math.sin(clamp((t - lightT0) / 4.6, 0, 1) * Math.PI) : 1;
  topStar.scale.setScalar((1.5 + 0.12 * Math.sin(t * 2.2)) * flare);
  starMat.opacity = (1 - m) * (lighting && U.uLit.value < 1 ? clamp(U.uLit.value, 0, 1) : 1);

  // 飘雪
  const heavy = snowToggle || t < snowHeavyUntil;
  SU.uStrength.value += ((heavy ? 1 : 0.3) - SU.uStrength.value) * damp(1.2, dt);

  // 相机
  const idle = t - lastInteract > 1.6 && pointers.size === 0 && !dialogOpen();
  if (pointers.size === 0) { yaw += yawVel * dt; yawVel *= Math.exp(-dt * (camOn ? 1.8 : 3)); }
  if (idle) yaw += dt * (mode === 'tree' ? 0.07 : 0.014);
  root.rotation.y = yaw;
  zoomCur += (MODES[mode].zoom * userZoom - zoomCur) * damp(2.2, dt);
  const dist = distBase * zoomCur;
  camera.position.set(0, Math.sin(pitch) * dist, Math.cos(pitch) * dist);
  camera.lookAt(0, 0.1, 0);
  camera.getWorldPosition(camPos);
  root.updateMatrixWorld(true);
  scene.getObjectByName('bgstars').rotation.y = t * 0.004;

  // 礼物 / 照片
  tmpQ.copy(root.quaternion).invert();
  qCam.copy(tmpQ).multiply(camera.quaternion);
  const nebF = 1 - (1 - nebScale) * m * (1 - gm);
  for (const it of items) {
    const o = it.obj;
    if (it.np) { // 星云里的位置也在镜头平面内(带一点点漂浮)
      it.neb.set(it.np.x + Math.sin(t * 0.3 + it.phase) * 0.1, it.np.y + Math.cos(t * 0.25 + it.phase * 1.3) * 0.1, 0).applyQuaternion(qCam);
      if (it.type !== 'gift') it.gp.copy(it.neb).multiplyScalar(0.5);
    }
    if (it.type === 'gift') { // 圆环在镜头平面内,换算回树的坐标系
      const ph = it.ga + t * 0.03;
      it.gp.set(Math.cos(ph) * GIFT_A, Math.sin(ph) * GIFT_B, 0).applyQuaternion(qCam);
    }
    nebT.lerpVectors(it.neb, it.gp, gm);
    o.position.lerpVectors(it.tree, nebT, m);
    o.position.y += Math.sin(Math.PI * m) * 1.2 + Math.sin(t * 0.9 + it.phase) * 0.04 * (0.3 + m);
    // 树背面的东西淡出,避免透过树被点中
    nrm.set(Math.sin(it.th + Math.PI / 2) * 0 + Math.cos(it.th), 0, Math.sin(it.th)).applyQuaternion(root.quaternion);
    o.getWorldPosition(tmpV);
    const face = nrm.dot(camPos.clone().sub(tmpV).normalize());
    const treeAlpha = smooth(clamp((face + 0.15) / 0.5, 0, 1));
    let a = treeAlpha + (1 - treeAlpha) * m;
    if (it.type === 'gift') {
      const pulse = 1 + 0.04 * Math.sin(t * 2 + it.phase);
      o.scale.setScalar(it.size * pulse * (1 + 0.9 * m) * (1 + (wide ? 0.12 : 0.3) * gm) * nebF);
      o.rotation.y = t * 0.28 + it.phase;
      o.rotation.x = Math.sin(t * 0.7 + it.phase) * 0.18 * m;
      it.alpha = a;
      for (const mt of it.mats) mt.opacity = a;
      it.halo.material.opacity = a * (mode === 'gifts' ? 0.75 : 0.4);
    } else {
      it.alpha = a;
      const dim = mode === 'gifts' ? 0.35 : 1;
      for (const mt of it.mats) mt.opacity = a * (1 - m + m * dim);
      o.quaternion.copy(it.qTree).slerp(qCam, m);
      o.scale.setScalar((1 + 0.3 * m * (1 - 0.3 * gm) - (wide ? 0.2 * m * (1 - gm) : 0)) * nebF); // 桌面星云镜头拉近了,照片相应收小
    }
  }

  if (composer) composer.render(dt); else renderer.render(scene, camera);
  if (first) { first = false; $('loading').classList.add('done'); }
  requestAnimationFrame(frame);
}

// ───────────────────────── 启动 ─────────────────────────
if (config.recipient) $('recipient-line').textContent = `FOR ${config.recipient}`;
requestAnimationFrame(frame); // 先让星光亮起;照片与礼物并行加载,挂上后再汇入,不阻塞首帧
rebuildItems().catch((e) => console.warn('礼物与照片加载失败', e));

window.xmas = { camera, setMode, setTheme: (k) => applyTheme(k, true), openRandomGift, lightCeremony, engine, get mode() { return mode; }, get items() { return items; }, get yaw() { return yaw; }, set yaw(v) { yaw = v; }, handleGesture };
