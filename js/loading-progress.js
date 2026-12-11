// 加载进度条(独立增强模块,不改动现有源码):由 index.html 在 main.js 之前引入。
// 进度权重:核心脚本 8% → 预置照片 88% → 首帧点亮 4%。
// 数据来源:Resource Timing(捕获脚本与照片的完成事件)+ #loading 的 .done 类(首帧渲染完成)。
import config from '../config.js';

try {
  init();
} catch (e) {
  console.warn('加载进度条初始化失败(不影响页面)', e);
}

function init() {
  const overlay = document.getElementById('loading');
  if (!overlay || overlay.querySelector('.lp')) return;

  const wrap = document.createElement('div');
  wrap.className = 'lp';
  wrap.innerHTML = `
    <div class="lp-bar" role="progressbar" aria-label="加载进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="lp-fill"></i></div>
    <div class="lp-meta"><span class="lp-detail">收集星尘</span><span class="lp-pct">0%</span></div>`;
  overlay.appendChild(wrap);

  const fill = wrap.querySelector('.lp-fill');
  const bar = wrap.querySelector('.lp-bar');
  const pctEl = wrap.querySelector('.lp-pct');
  const detailEl = wrap.querySelector('.lp-detail');

  // 首屏渲染必需的核心脚本(按文件名匹配)
  const CORE = new Set([
    'three.module.min.js', 'EffectComposer.js', 'RenderPass.js', 'UnrealBloomPass.js',
    'ShaderPass.js', 'MaskPass.js', 'Pass.js', 'CopyShader.js', 'LuminosityHighPassShader.js',
    'config.js', 'baubles.js', 'tree.js', 'music.js', 'gesture-logic.js', 'photostore.js',
    'loading-progress.js', 'main.js',
  ]);
  const coreDone = new Set();
  let coreSettled = false; // 画布出现即说明模块全部执行完毕

  const photos = (config.photos || []).map((p) => new URL(p.src, document.baseURI).href.split('?')[0]);
  const photoSet = new Set(photos);
  const photoDone = new Set();

  let finished = false;
  let removed = false;

  const onEntry = (name) => {
    if (!name) return;
    const bare = name.split(/[?#]/)[0];
    const base = bare.slice(bare.lastIndexOf('/') + 1);
    if (!coreSettled && CORE.has(base)) coreDone.add(base);
    if (photoSet.has(bare)) photoDone.add(bare);
  };

  const scan = () => {
    if (removed) return;
    if (!coreSettled && document.querySelector('#scene canvas')) coreSettled = true;
    try {
      for (const e of performance.getEntriesByType('resource')) onEntry(e.name);
    } catch {}
  };

  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) onEntry(e.name);
    }).observe({ type: 'resource', buffered: true });
  } catch {}
  scan();
  const scanner = setInterval(scan, 700);

  const target = () => {
    if (finished) return 100;
    const c = coreSettled ? 1 : Math.min(1, coreDone.size / CORE.size);
    const p = photos.length ? photoDone.size / photos.length : 1;
    return Math.min(8 * c + 88 * p, 97);
  };

  let shown = 0;
  const complete = () => { finished = true; };
  const mo = new MutationObserver(() => {
    if (overlay.classList.contains('done')) complete();
  });
  mo.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  if (overlay.classList.contains('done')) complete();

  const stop = () => {
    if (removed) return;
    removed = true;
    clearInterval(scanner);
    clearInterval(timer);
    mo.disconnect();
    fill.style.width = '100%';
    pctEl.textContent = '100%';
    detailEl.textContent = '准备就绪';
    bar.setAttribute('aria-valuenow', '100');
    setTimeout(() => wrap.remove(), 1000);
  };

  const timer = setInterval(() => {
    const t = target();
    shown = t >= 100 ? 100 : shown + (t - shown) * 0.18;
    if (t - shown < 0.05) shown = t;
    fill.style.width = shown.toFixed(2) + '%';
    bar.setAttribute('aria-valuenow', String(Math.round(shown)));
    pctEl.textContent = Math.round(shown) + '%';
    detailEl.textContent = finished ? '准备就绪'
      : photoDone.size > 0 ? `载入照片 ${photoDone.size}/${photos.length}` : '收集星尘';
    if (finished && shown >= 99.95) stop();
  }, 90);
}
