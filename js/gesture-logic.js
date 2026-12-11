// 手势识别的纯逻辑:输入 MediaPipe 的 21 个手部关键点,输出手势名称与事件。
// 不依赖浏览器 API,可以在 Node 里直接做单元测试。
//
// 关键点编号:0 手腕 | 1-4 拇指 | 5-8 食指 | 9-12 中指 | 13-16 无名指 | 17-20 小指
// 坐标是 [0,1] 的归一化图像坐标(y 向下)。视频画面是镜像显示的,
// 所以对外输出的 x 都已翻转成「屏幕方向」。

const ASPECT = 4 / 3;
// x 按宽度归一化、y 按高度归一化,先把 x 乘以宽高比,换算成同一单位再算距离
const dist = (a, b) => Math.hypot((a.x - b.x) * ASPECT, a.y - b.y);

const TIPS = [8, 12, 16, 20];
const MCPS = [5, 9, 13, 17];

export function analyzeHand(lm) {
  const wrist = lm[0];
  const scale = Math.max(dist(wrist, lm[9]), 1e-6); // 掌长,作为尺度基准
  // 指尖到手腕的距离 ÷ 指根到手腕的距离:伸直 ≈ 1.8,弯曲 ≈ 0.8~1.1
  const ratio = TIPS.map((t, i) => dist(lm[t], wrist) / Math.max(dist(lm[MCPS[i]], wrist), 1e-6));
  return {
    ext: ratio.map((r) => r > 1.5), //  [食指, 中指, 无名指, 小指] 明确伸直
    curl: ratio.map((r) => r < 1.3), // 明确弯曲
    thumbOut: dist(lm[4], lm[5]) / scale > 0.85,
    pinchRatio: dist(lm[4], lm[8]) / scale,
    up: (lm[5].y - lm[8].y) / scale > 0.6, // 食指朝上
    scale,
    center: { x: 1 - (wrist.x + lm[9].x) / 2, y: (wrist.y + lm[9].y) / 2 },
    pinchPoint: { x: 1 - (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 },
    tip: { x: 1 - lm[8].x, y: lm[8].y },
  };
}

export function classify(a) {
  const [i, m, r, p] = a.ext;
  const [ci, cm, cr, cp] = a.curl;
  if (a.pinchRatio < 0.28 && !ci) return 'pinch';
  if (a.thumbOut && p && ci && cm && cr) return 'six';
  if (i && !m && !r && !p && cm && cr && cp && a.up) return 'point';
  if (i && m && cr && cp) return 'peace';
  if (i && m && r && p) return 'open';
  if (ci && cm && cr && cp) return 'fist';
  return 'other';
}

export const GESTURE_LABEL = {
  none: '等待你的手掌',
  fist: '握拳 · 聚合',
  open: '张开手掌',
  pinch: '指尖捏合',
  point: '食指朝上 · 点灯',
  peace: '比耶 · 换歌',
  six: '比 6 · 寻找礼物',
  other: '识别中…',
};

export class GestureEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.name = 'none';
    this.since = 0;
    this.cand = 'none';
    this.candSince = 0;
    this.lastSeen = -99;
    this.hist = []; // 最近 1 秒的手掌尺度,用来判断「前推」
    this.shake = []; // 最近 1 秒的手掌横向位置,用来判断「抖掌」
    this.prevX = null;
    this.fired = {};
    this.lightArmed = true;
    this.notPointSince = -99;
    this.scatterUntil = 0;
    this.lastPush = -99;
    this.lastSnow = -99;
    this.lastMusic = -99;
  }

  /** @returns {{events:Array, name:string, hand:boolean, cursor:?{x:number,y:number}}} */
  process(lm, now) {
    const events = [];
    if (!lm) {
      if (now - this.lastSeen > 0.5 && this.name !== 'none') this._enter('none', now, null);
      this.prevX = null;
      return { events, name: this.name, hand: false, cursor: null };
    }
    this.lastSeen = now;

    const a = analyzeHand(lm);
    const raw = classify(a);
    // 0.1 秒去抖:避免单帧误识别打断「保持」类手势
    if (raw !== this.cand) {
      this.cand = raw;
      this.candSince = now;
    }
    if (raw !== this.name && now - this.candSince >= 0.1) this._enter(raw, now, a);

    // 尺度历史(前推检测)
    this.hist.push({ t: now, s: a.scale });
    while (this.hist.length && now - this.hist[0].t > 1) this.hist.shift();
    const minScale = Math.min(...this.hist.map((h) => h.s));
    const growth = a.scale / minScale;

    const held = now - this.since;
    const once = (key, cond, ev) => {
      if (cond && !this.fired[key]) {
        this.fired[key] = true;
        events.push(ev);
      }
    };

    switch (this.name) {
      case 'fist':
        once('gather', held >= 0.4, { type: 'gather' });
        break;
      case 'six':
        once('gifts', held >= 0.35, { type: 'gifts' });
        break;
      case 'point':
        if (this.lightArmed && held >= 0.5) {
          this.lightArmed = false;
          events.push({ type: 'light' });
        }
        break;
      case 'peace':
        if (held >= 0.4 && !this.fired.music && now - this.lastMusic > 2) {
          this.fired.music = true;
          this.lastMusic = now;
          events.push({ type: 'music' });
        }
        break;
      case 'pinch':
        once('pinch', held >= 0, { type: 'pinch', x: a.pinchPoint.x, y: a.pinchPoint.y });
        break;
      case 'open':
        once('palmHold', held >= 0.9, { type: 'palmHold' });
        // 握拳后快速张开并前推 → 星云散开
        if (now < this.scatterUntil && growth >= 1.07) {
          this.scatterUntil = 0;
          events.push({ type: 'scatter' });
        }
        // 张开手掌前推 → 关闭(礼物卡片)
        if (growth >= 1.12 && now - this.lastPush > 1) {
          this.lastPush = now;
          events.push({ type: 'push' });
        }
        // 中下方左右移掌 → 旋转
        if (a.center.y > 0.4) {
          if (this.prevX != null) {
            const dx = a.center.x - this.prevX;
            if (Math.abs(dx) > 0.002) events.push({ type: 'rotate', dx });
          }
        } else if (this._shaking(a.center.x, now) && now - this.lastSnow > 3) {
          // 上方抖掌 → 飘雪
          this.lastSnow = now;
          events.push({ type: 'snow' });
        }
        break;
    }
    this.prevX = this.name === 'open' ? a.center.x : null;

    // 点灯的「重新上膛」:放下手势停顿 0.8 秒后才可再次触发
    if (this.name !== 'point') {
      if (this.notPointSince < 0) this.notPointSince = now;
      if (now - this.notPointSince > 0.8) this.lightArmed = true;
    } else {
      this.notPointSince = -99;
    }

    const cursor = this.name === 'pinch' ? a.pinchPoint : a.tip;
    return { events, name: this.name, hand: true, cursor, scale: a.scale };
  }

  _enter(name, now) {
    const prev = this.name;
    const prevHeld = now - this.since;
    this.name = name;
    this.since = now;
    this.fired = {};
    if (name === 'open' && prev === 'fist' && prevHeld >= 0.2) this.scatterUntil = now + 0.8;
    if (name !== 'open') this.shake = [];
  }

  _shaking(x, now) {
    this.shake.push({ t: now, x });
    while (this.shake.length && now - this.shake[0].t > 1) this.shake.shift();
    let flips = 0;
    let lastDir = 0;
    for (let k = 1; k < this.shake.length; k++) {
      const d = this.shake[k].x - this.shake[k - 1].x;
      if (Math.abs(d) < 0.008) continue;
      const dir = Math.sign(d);
      if (lastDir && dir !== lastDir) flips++;
      lastDir = dir;
    }
    return flips >= 3;
  }
}
