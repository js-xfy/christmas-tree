// 运行: node tests/gesture.test.mjs
import assert from 'node:assert/strict';
import { analyzeHand, classify, GestureEngine } from '../js/gesture-logic.js';

const ASPECT = 4 / 3;
// 合成手部关键点。单位是「图像高度」,原点在手腕,手指朝上。
// fingers: [食指,中指,无名指,小指] 取 'e'(伸直) 或 'c'(弯曲)
function hand({ cx = 0.5, cy = 0.7, L = 0.2, fingers = 'eeee', thumb = 'in', pinch = false }) {
  const mcp = [[-0.4, -0.95], [0, -1], [0.35, -0.93], [0.65, -0.8]];
  const pts = new Array(21);
  const put = (i, hx, hy) => (pts[i] = { x: cx + (hx * L) / ASPECT, y: cy + hy * L, z: 0 });
  put(0, 0, 0);
  [1, 2, 3].forEach((k) => put(k, -0.3 - 0.1 * k, -0.2 - 0.12 * k)); // 拇指根部,不参与判断
  mcp.forEach(([x, y], f) => {
    const base = 5 + f * 4;
    put(base, x, y);
    const ext = fingers[f] === 'e';
    put(base + 1, x, y + (ext ? -0.35 : -0.25));
    put(base + 2, x, y + (ext ? -0.6 : -0.1));
    put(base + 3, x, y + (ext ? -0.9 : 0.65)); // 弯曲时指尖折回掌心附近
  });
  if (thumb === 'out') put(4, -1.3, -0.6);
  else put(4, -0.2, -0.55);
  if (pinch) put(4, -0.35, -0.95 - 0.8);
  return pts;
}
const POSES = {
  fist: hand({ fingers: 'cccc' }),
  open: hand({ fingers: 'eeee' }),
  point: hand({ fingers: 'ecc c'.replace(' ', '') }),
  peace: hand({ fingers: 'eecc' }),
  six: hand({ fingers: 'cccc'.slice(0, 3) + 'e', thumb: 'out' }),
  pinch: hand({ fingers: 'eeee', pinch: true }),
};
// 'point' 的拼接写法太绕,直接重写
POSES.point = hand({ fingers: 'eccc' });

const name = (lm) => classify(analyzeHand(lm));
for (const [k, lm] of Object.entries(POSES)) assert.equal(name(lm), k, `静态姿势 ${k} 识别错误,得到 ${name(lm)}`);
console.log('✓ 6 种静态姿势分类正确');

// 驱动引擎:在时间段内重复喂同一个手势
const FPS = 30;
function run(eng, t0, dur, mk) {
  const evs = [];
  let t = t0;
  for (let n = 0; n <= dur * FPS; n++, t = t0 + n / FPS) {
    const r = eng.process(mk(t - t0, n), t);
    evs.push(...r.events.map((e) => ({ ...e, t })));
  }
  return { evs, end: t0 + dur + 1 / FPS };
}
const still = (lm) => () => lm;
const types = (evs) => evs.map((e) => e.type);

// 握拳 → 聚合(只触发一次)
{
  const e = new GestureEngine();
  const { evs } = run(e, 0, 1.5, still(POSES.fist));
  assert.deepEqual(types(evs), ['gather']);
  console.log('✓ 握拳 0.4s → gather,且只触发一次');
}
// 静止张开手掌 → 无误触
{
  const e = new GestureEngine();
  const { evs } = run(e, 0, 2, still(POSES.open));
  assert.deepEqual(types(evs.filter((x) => x.type !== 'palmHold')), []);
  console.log('✓ 静止张开手掌不会误触发(仅 palmHold)');
}
// 握拳后快速张开并前推 → scatter;只张开不前推 → 不散开
{
  const e = new GestureEngine();
  let r = run(e, 0, 0.6, still(POSES.fist));
  r = run(e, r.end, 0.7, (dt) => hand({ fingers: 'eeee', L: 0.2 + dt * 0.12 }));
  assert.ok(types(r.evs).includes('scatter'), '应触发 scatter,实际 ' + types(r.evs));
  console.log('✓ 握拳→张开+前推 → scatter');

  const e2 = new GestureEngine();
  r = run(e2, 0, 0.6, still(POSES.fist));
  r = run(e2, r.end, 1.0, still(POSES.open));
  assert.ok(!types(r.evs).includes('scatter'), '只张开不前推不应散开');
  console.log('✓ 只张开、不前推 → 不散开');
}
// 比 6 → gifts
{
  const e = new GestureEngine();
  const { evs } = run(e, 0, 1, still(POSES.six));
  assert.deepEqual(types(evs), ['gifts']);
  console.log('✓ 比 6 → gifts');
}
// 点灯:保持半秒触发一次,持续举着不重复,放下停顿后可再触发
{
  const e = new GestureEngine();
  let r = run(e, 0, 2, still(POSES.point));
  assert.deepEqual(types(r.evs), ['light']);
  r = run(e, r.end, 0.3, still(POSES.open)); // 放下太短
  r = run(e, r.end, 0.7, still(POSES.point));
  assert.ok(!types(r.evs).includes('light'), '放下不足 0.8s 不应再次触发');
  r = run(e, r.end, 1.2, still(POSES.open)); // 放下足够久
  r = run(e, r.end, 1, still(POSES.point));
  assert.deepEqual(types(r.evs), ['light']);
  console.log('✓ 点灯:触发一次 / 持续举着不重复 / 放下停顿后可再触发');
}
// 比耶 → music,2 秒内不重复
{
  const e = new GestureEngine();
  let r = run(e, 0, 1, still(POSES.peace));
  assert.deepEqual(types(r.evs), ['music']);
  r = run(e, r.end, 0.3, still(POSES.open));
  r = run(e, r.end, 0.8, still(POSES.peace));
  assert.ok(!types(r.evs).includes('music'), '2 秒冷却内不应再次切歌');
  console.log('✓ 比耶 → music,带 2s 冷却');
}
// 捏合 → pinch,带坐标;持续捏着只触发一次
{
  const e = new GestureEngine();
  const { evs } = run(e, 0, 1, still(POSES.pinch));
  assert.equal(evs.length, 1);
  assert.equal(evs[0].type, 'pinch');
  assert.ok(evs[0].x > 0 && evs[0].x < 1 && evs[0].y > 0 && evs[0].y < 1);
  console.log('✓ 捏合 → pinch(带屏幕坐标),只触发一次');
}
// 中下方移掌 → rotate,方向与屏幕一致:原始画面 x 减小 = 镜像后向屏幕右移 = dx>0
{
  const e = new GestureEngine();
  const { evs } = run(e, 0, 1, (dt) => hand({ cx: 0.7 - dt * 0.3, cy: 0.8 }));
  const rot = evs.filter((x) => x.type === 'rotate');
  assert.ok(rot.length > 10 && rot.every((x) => x.dx > 0), '向屏幕右移应产生正 dx');
  const total = rot.reduce((s, x) => s + x.dx, 0);
  assert.ok(Math.abs(total - 0.3) < 0.05, `累计位移应≈0.3,实际 ${total}`);
  console.log('✓ 下方移掌 → rotate,方向正确,累计位移准确');
}
// 上方移掌不旋转;上方抖掌 → snow
{
  const e = new GestureEngine();
  let r = run(e, 0, 1, (dt) => hand({ cx: 0.7 - dt * 0.3, cy: 0.35, L: 0.12 }));
  assert.ok(!types(r.evs).includes('rotate'), '上方区域不应旋转');
  const e2 = new GestureEngine();
  r = run(e2, 0, 1.2, (dt) => hand({ cx: 0.5 + 0.06 * Math.sin(dt * 2 * Math.PI * 3), cy: 0.3, L: 0.12 }));
  assert.ok(types(r.evs).includes('snow'), '抖掌应触发 snow');
  console.log('✓ 上方不旋转;上方抖掌 → snow');
}
// 下方缓慢左右摇摆(旋转手势)不应触发飘雪
{
  const e = new GestureEngine();
  const r = run(e, 0, 2, (dt) => hand({ cx: 0.5 + 0.06 * Math.sin(dt * 2 * Math.PI * 3), cy: 0.8 }));
  assert.ok(!types(r.evs).includes('snow'));
  console.log('✓ 下方摆动不会误触飘雪');
}
// 张开前推 → push
{
  const e = new GestureEngine();
  let r = run(e, 0, 0.5, still(POSES.open));
  r = run(e, r.end, 0.4, (dt) => hand({ L: 0.2 + dt * 0.15 }));
  assert.ok(types(r.evs).includes('push'));
  console.log('✓ 张开手掌前推 → push');
}
// 手消失后复位
{
  const e = new GestureEngine();
  run(e, 0, 1, still(POSES.fist));
  const r = e.process(null, 2);
  assert.equal(r.name, 'none');
  console.log('✓ 手离开画面后状态复位');
}
console.log('\n全部通过');
