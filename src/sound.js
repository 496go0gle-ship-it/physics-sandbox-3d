// Procedural metallic sound engine via Web Audio API (no external files, copyright-free)
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.enabled = true;
    this.volume = 0.5;
    this._cooldown = new Map();
  }

  _ensureContext() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.volume;
    this.masterGain.connect(this.ctx.destination);
  }

  setVolume(v) {
    this.volume = v;
    if (this.masterGain) this.masterGain.gain.value = v;
  }

  playCollision(impactVelocity, isGround, idA, idB) {
    if (!this.enabled || impactVelocity < 1.2) return;
    const key = Math.min(idA, idB) + '_' + Math.max(idA, idB);
    const now = performance.now();
    if (this._cooldown.has(key) && now - this._cooldown.get(key) < 60) return;
    this._cooldown.set(key, now);
    this._ensureContext();
    const intensity = Math.min(impactVelocity / 25, 1);
    if (isGround) this._groundHit(intensity);
    else this._metalHit(intensity);
  }

  _metalHit(intensity) {
    const ctx = this.ctx, t = ctx.currentTime;
    const dur = 0.3 + intensity * 0.5;
    const baseFreq = 600 + intensity * 1200;
    // Inharmonic partials — characteristic of metal
    const ratios = [1, 2.756, 5.404, 8.933];
    const amps   = [0.25, 0.15, 0.08, 0.04];
    ratios.forEach((r, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * r, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(amps[i] * intensity, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * (1 - i * 0.15));
      osc.connect(g); g.connect(this.masterGain);
      osc.start(t); osc.stop(t + dur);
    });
    // Bandpass filtered noise for attack transient
    this._filteredNoise(t, 0.03, intensity * 0.12, baseFreq * 2);
  }

  _groundHit(intensity) {
    const ctx = this.ctx, t = ctx.currentTime;
    const dur = 0.2 + intensity * 0.15;
    // Low metallic thud
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120 + intensity * 80, t);
    osc.frequency.exponentialRampToValueAtTime(50, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35 * intensity, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(t); osc.stop(t + dur);
    // Overtone
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(340 + intensity * 200, t);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.12 * intensity, t);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.6);
    osc2.connect(g2); g2.connect(this.masterGain);
    osc2.start(t); osc2.stop(t + dur);
    this._filteredNoise(t, 0.04, intensity * 0.1, 2000);
  }

  _filteredNoise(startTime, dur, amp, freq) {
    const ctx = this.ctx;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, startTime);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    src.connect(bp); bp.connect(g); g.connect(this.masterGain);
    src.start(startTime); src.stop(startTime + dur);
  }
}
