import * as THREE from '../vendor/three/three.module.min.js';
import { TREE, treeY, treeRadius } from './tree.js';

// 渲染器输出的是线性色彩空间,所以这里的颜色按"所见即所得"直接写入,不做 sRGB 转换
const hex = (h) => new THREE.Color().setHex(h, THREE.LinearSRGBColorSpace);

// 每个主题一套圣诞球配色
const PALETTES = {
  gold: [0xd4222f, 0xe6a93a, 0x1f8a57, 0xf3d9a0],
  rose: [0xe0527a, 0xf2b6c8, 0xc9a24a, 0xd4222f],
  ice: [0x6fd0e6, 0xdff6ff, 0x3b78d8, 0xb9a6e8],
};

/** 立体圣诞球:球体 + 金色顶帽,挂在树的外表面,随树一起旋转 */
export function buildBaubles(count) {
  const group = new THREE.Group();
  group.name = 'baubles';

  const ballMat = new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 120, specular: 0xffffff });
  const capMat = new THREE.MeshPhongMaterial({ color: hex(0xe8c36a), shininess: 80, specular: 0xffffff });
  const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 28, 20), ballMat, count);
  const caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.38, 0.3, 14), capMat, count);
  for (const m of [balls, caps]) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; }
  balls.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  group.add(balls, caps);

  // 摆放:高度分层、方位角按黄金角错开,下面的多一点
  const spots = [];
  for (let k = 0; k < count; k++) {
    const t = 0.07 + 0.82 * (1 - Math.sqrt(1 - (k + 0.5) / count));
    const th = k * 2.39996 + Math.random() * 0.5;
    const size = (0.11 + Math.random() * 0.075) * (0.72 + 0.28 * (1 - t));
    const r = treeRadius(t) * 0.97 + size * 0.3;
    spots.push({ x: Math.cos(th) * r, y: treeY(t), z: Math.sin(th) * r, size, hN: (treeY(t) + 3.4) / 6.6, ph: Math.random() * 6.28, pal: k % PALETTES.gold.length });
  }

  const cur = spots.map(() => new THREE.Color()), tgt = spots.map(() => new THREE.Color());
  let palette = 'gold';
  const setPalette = (key, instant) => {
    palette = key;
    spots.forEach((sp, i) => { tgt[i].setHex(PALETTES[key][sp.pal], THREE.LinearSRGBColorSpace); if (instant) cur[i].copy(tgt[i]); });
  };
  setPalette('gold', true);

  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), tmp = new THREE.Color();
  /** m: 0=树 1=星云;lit/base: 点灯仪式(与粒子同一套参数);k: 颜色插值速度 */
  function update(t, m, uLit, uBase, k) {
    const vis = Math.max(0, 1 - m * 1.15);
    group.visible = vis > 0.01;
    if (!group.visible) return;
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      cur[i].lerp(tgt[i], k);
      const lit = uBase + (1 - uBase) * THREE.MathUtils.smoothstep(uLit, sp.hN - 0.07, sp.hN);
      const sway = Math.sin(t * 1.3 + sp.ph) * 0.012;
      const out = 1 + m * 0.6;
      const s = sp.size * vis;
      P.set(sp.x * out, sp.y + sway, sp.z * out);
      S.setScalar(s);
      mtx.compose(P, q, S);
      balls.setMatrixAt(i, mtx);
      tmp.copy(cur[i]).multiplyScalar(0.12 + 0.88 * Math.min(1, lit));
      balls.setColorAt(i, tmp);
      P.y += s * 0.98;
      S.setScalar(s);
      mtx.compose(P, q, S);
      caps.setMatrixAt(i, mtx);
    }
    balls.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = balls.instanceColor.needsUpdate = true;
  }

  // 灯光:暖色主光 + 冷色轮廓光,让圆球有高光和体积感
  const lights = new THREE.Group();
  lights.add(new THREE.AmbientLight(0xffffff, 0.85));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.4); key.position.set(4, 6, 7);
  const rim = new THREE.DirectionalLight(0x9db8ff, 0.8); rim.position.set(-5, 1, -4);
  lights.add(key, rim);

  return { group, lights, update, setPalette };
}
