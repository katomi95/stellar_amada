// ============================================================
// Audio.js — Web Audio APIによる効果音・BGM合成(外部音声ファイルは使わない)
// ビーム/実体弾/ミサイル=発射音、爆発=ホワイトノイズ+ローパス+サブベース、
// 命令発行=電子アルペジオ、BGM=複数発振器によるアンビエントパッド。
// ============================================================

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._noiseBuffer = null;
    this._sfxGain = null;
    this._bgmGain = null;
    this._bgm = null; // { oscillators, timeoutId }
  }

  _ensureContext() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this._sfxGain = this.ctx.createGain();
      this._sfxGain.gain.value = this.muted ? 0 : 1;
      this._sfxGain.connect(this.ctx.destination);
      this._bgmGain = this.ctx.createGain();
      this._bgmGain.gain.value = this.muted ? 0 : 1;
      this._bgmGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this._sfxGain.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.05);
      this._bgmGain.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.3);
    }
    return this.muted;
  }

  _env(ctx, now, peak, attack, release) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, now + attack + release);
    return gain;
  }

  // --- 武装発射音 ------------------------------------------------

  playBeam() {
    const ctx = this._ensureContext();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1900, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.16);
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(2600, now);
    osc2.frequency.exponentialRampToValueAtTime(600, now + 0.1);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1200;
    filter.Q.value = 4;
    const gain = this._env(ctx, now, 0.22, 0.004, 0.17);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this._sfxGain);
    osc.start(now); osc.stop(now + 0.2);
    osc2.start(now); osc2.stop(now + 0.14);
  }

  playKinetic() {
    const ctx = this._ensureContext();
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this._getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(400, now);
    const gain = this._env(ctx, now, 0.3, 0.002, 0.08);
    noise.connect(filter).connect(gain).connect(this._sfxGain);
    noise.start(now); noise.stop(now + 0.1);

    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(180, now);
    thud.frequency.exponentialRampToValueAtTime(60, now + 0.09);
    const thudGain = this._env(ctx, now, 0.25, 0.002, 0.1);
    thud.connect(thudGain).connect(this._sfxGain);
    thud.start(now); thud.stop(now + 0.12);
  }

  playMissile() {
    const ctx = this._ensureContext();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.linearRampToValueAtTime(420, now + 0.22);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    const gain = this._env(ctx, now, 0.18, 0.01, 0.24);
    osc.connect(filter).connect(gain).connect(this._sfxGain);
    osc.start(now); osc.stop(now + 0.26);
  }

  // --- 命令発行音(電子アルペジオ) ---------------------------------

  playOrder() {
    const ctx = this._ensureContext();
    const now = ctx.currentTime;
    const notes = [1046.5, 1318.5, 1568.0]; // C6, E6, G6
    notes.forEach((freq, i) => {
      const t = now + i * 0.045;
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, t);
      const gain = this._env(ctx, t, 0.14, 0.003, 0.09);
      osc.connect(gain).connect(this._sfxGain);
      osc.start(t); osc.stop(t + 0.11);
    });
  }

  // --- 爆発音(サブベースの衝撃 + ホワイトノイズ+ローパス) -------------

  _getNoiseBuffer(ctx) {
    if (this._noiseBuffer) return this._noiseBuffer;
    const len = ctx.sampleRate * 1.0;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._noiseBuffer = buffer;
    return buffer;
  }

  playExplosion(scale = 1) {
    const ctx = this._ensureContext();
    const now = ctx.currentTime;

    // ホワイトノイズ + ローパス掃引(爆発のシューという広がり)
    const noise = ctx.createBufferSource();
    noise.buffer = this._getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(80, now + 0.8 * scale);
    const noiseGain = this._env(ctx, now, 0.5 * scale, 0.008, 0.75 * scale);
    noise.connect(filter).connect(noiseGain).connect(this._sfxGain);
    noise.start(now); noise.stop(now + 1.0);

    // サブベースの衝撃(ドンという低音)
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(120, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.35);
    const subGain = this._env(ctx, now, 0.7 * scale, 0.006, 0.4);
    sub.connect(subGain).connect(this._sfxGain);
    sub.start(now); sub.stop(now + 0.5);

    // 高域のクラック(炸裂の鋭さ)
    const crack = ctx.createOscillator();
    crack.type = 'sawtooth';
    crack.frequency.setValueAtTime(900, now);
    crack.frequency.exponentialRampToValueAtTime(120, now + 0.12);
    const crackGain = this._env(ctx, now, 0.28 * scale, 0.001, 0.13);
    crack.connect(crackGain).connect(this._sfxGain);
    crack.start(now); crack.stop(now + 0.15);
  }

  // --- BGM(複数発振器によるアンビエントパッド、コード進行を緩やかに変化) ---

  startBGM() {
    if (this._bgm) return;
    const ctx = this._ensureContext();
    const master = ctx.createGain();
    master.gain.value = 0.16;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.connect(master).connect(this._bgmGain);

    // ゆっくり動くLFOでフィルターに揺らぎを与える
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 220;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();

    const chords = [
      [73.4, 110.0, 146.8],  // D2, A2, D3
      [65.4, 98.0, 130.8],   // C2, G2, C3
      [82.4, 123.5, 164.8],  // E2, B2, E3
    ];
    const oscillators = chords[0].map((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.connect(filter);
      osc.start();
      return osc;
    });

    let chordIndex = 0;
    const advanceChord = () => {
      chordIndex = (chordIndex + 1) % chords.length;
      const target = chords[chordIndex];
      const t = ctx.currentTime;
      oscillators.forEach((osc, i) => {
        osc.frequency.linearRampToValueAtTime(target[i], t + 4);
      });
      this._bgm.timeoutId = setTimeout(advanceChord, 16000);
    };

    this._bgm = { master, filter, lfo, oscillators, timeoutId: setTimeout(advanceChord, 16000) };
    master.gain.setValueAtTime(0, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 2.5);
  }

  stopBGM() {
    if (!this._bgm) return;
    const { master, lfo, oscillators, timeoutId } = this._bgm;
    clearTimeout(timeoutId);
    const ctx = this.ctx;
    const now = ctx.currentTime;
    master.gain.setTargetAtTime(0, now, 0.4);
    setTimeout(() => {
      lfo.stop();
      oscillators.forEach((o) => o.stop());
    }, 900);
    this._bgm = null;
  }
}
