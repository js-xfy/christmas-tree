// 音乐盒:只有一首《Merry Christmas》,进入页面即自动播放。
// 浏览器在用户没有任何操作时会拦截带声音的自动播放,
// 所以先直接尝试;被拦截就在第一次点击 / 触摸 / 按键时立刻补播。

export class MusicBox {
  constructor(onChange = () => {}, src = 'music/merry.mp3') {
    this.onChange = onChange;
    this.playing = false;
    this.userPaused = false; // 用户主动暂停后,不再自动补播
    this.audio = new Audio(src);
    this.audio.loop = true;
    this.audio.preload = 'auto';
    this.audio.addEventListener('play', () => this._set(true));
    this.audio.addEventListener('pause', () => this._set(false));
  }

  _set(v) {
    if (this.playing === v) return;
    this.playing = v;
    this.onChange(this);
  }

  /** 点开照片:轻轻的"咔嚓"快门声 + 两个柔和的高音铃(与拆礼物的四音铃音区分开) */
  photo() {
    if (this.userPaused) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = this.ctx || new AC();
      const ctx = this.ctx;
      ctx.resume().then(() => {
        if (ctx.state !== 'running') return;
        const t0 = ctx.currentTime;
        // 快门:一小段高通白噪声
        const len = Math.floor(ctx.sampleRate * 0.06);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
        const n = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), ng = ctx.createGain();
        n.buffer = buf; hp.type = 'highpass'; hp.frequency.value = 2500;
        ng.gain.value = 0.22;
        n.connect(hp); hp.connect(ng); ng.connect(ctx.destination);
        n.start(t0);
        n.onended = () => { n.disconnect(); hp.disconnect(); ng.disconnect(); };
        // 两个轻柔的铃音:G6 → D7
        [91, 98].forEach((note, i) => {
          for (const [mult, amp] of [[1, 1], [2, 0.18]]) {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine';
            o.frequency.value = 440 * 2 ** ((note - 69) / 12) * mult;
            const t = t0 + 0.05 + i * 0.1;
            g.gain.setValueAtTime(1e-4, t);
            g.gain.exponentialRampToValueAtTime(0.13 * amp, t + 0.01);
            g.gain.exponentialRampToValueAtTime(1e-4, t + 1.1);
            o.connect(g); g.connect(ctx.destination);
            o.start(t); o.stop(t + 1.15);
            o.onended = () => { o.disconnect(); g.disconnect(); };
          }
        });
      }).catch(() => {});
    } catch {}
  }

  /** 拆礼物时的清脆铃音:C6 E6 G6 C7 依次响起(Web Audio 合成,不需要音频文件) */
  chime() {
    if (this.userPaused) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = this.ctx || new AC();
      const ctx = this.ctx;
      ctx.resume().then(() => {
        if (ctx.state !== 'running') return;
        const t0 = ctx.currentTime;
        [84, 88, 91, 96].forEach((note, i) => {
          for (const [mult, amp] of [[1, 1], [2, 0.21], [3, 0.035]]) {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine';
            o.frequency.value = 440 * 2 ** ((note - 69) / 12) * mult;
            const t = t0 + i * 0.09;
            g.gain.setValueAtTime(1e-4, t);
            g.gain.exponentialRampToValueAtTime(0.2 * amp, t + 0.012);
            g.gain.exponentialRampToValueAtTime(1e-4, t + 1.8);
            o.connect(g); g.connect(ctx.destination);
            o.start(t); o.stop(t + 1.85);
            o.onended = () => { o.disconnect(); g.disconnect(); };
          }
        });
      }).catch(() => {});
    } catch {}
  }

  /** 尝试播放;被浏览器拦截时返回 false */
  async play() {
    this.userPaused = false;
    try {
      await this.audio.play();
      return true;
    } catch {
      return false;
    }
  }

  pause() {
    this.userPaused = true;
    this.audio.pause();
  }

  toggle() {
    return this.playing ? (this.pause(), false) : this.play();
  }

  /** 进入页面时调用:先直接播,不行就等第一次用户操作 */
  async autoplay() {
    if (await this.play()) return true;
    const events = ['pointerdown', 'touchstart', 'keydown'];
    const retry = async () => {
      if (this.userPaused) return cleanup();
      if (await this.play()) cleanup();
    };
    const cleanup = () => events.forEach((e) => window.removeEventListener(e, retry, true));
    events.forEach((e) => window.addEventListener(e, retry, true));
    return false;
  }
}
