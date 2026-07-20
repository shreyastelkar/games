// synth.js — a tiny generative music engine.
// Builds real audio (kick/snare/hats/bass/arp/pad) with Web Audio oscillators
// and noise buffers so the visualizer has genuine audio to react to — no
// audio files needed. Uses a look-ahead scheduler so timing stays tight.

const SCALES = {
  minorPent: [0, 3, 5, 7, 10],
  minor: [0, 2, 3, 5, 7, 8, 10],
  majorPent: [0, 2, 4, 7, 9],
};

const PRESETS = {
  neon: {
    name: 'Neon Pulse',
    bpm: 124,
    swing: 0,
    root: 45, // A2
    scale: SCALES.minorPent,
    kick:  [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0],
    snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
    hat:   [0,1,0,1, 0,1,0,1, 0,1,0,1, 0,1,1,1],
    bass:  [0,-1,-1,-1, 0,-1,7,-1, 0,-1,-1,-1, 5,-1,7,-1],
    arp:   [0,4,7,4, 0,4,7,4, 0,4,10,4, 0,4,7,9],
    bassWave: 'sawtooth',
    leadWave: 'square',
    filterBase: 700,
    filterMod: 1800,
  },
  chill: {
    name: 'Chill Wave',
    bpm: 84,
    swing: 0.12,
    root: 40, // E2
    scale: SCALES.minor,
    kick:  [1,0,0,0, 0,0,0,0, 0,0,1,0, 0,0,0,0],
    snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
    hat:   [1,0,1,0, 1,0,1,1, 1,0,1,0, 1,0,1,0],
    bass:  [0,-1,-1,-1, -1,-1,-1,-1, 3,-1,-1,-1, 2,-1,-1,-1],
    arp:   [0,3,7,10, 7,3,0,3, 5,8,12,8, 5,3,0,-1],
    bassWave: 'sine',
    leadWave: 'triangle',
    filterBase: 500,
    filterMod: 900,
  },
  arcade: {
    name: 'Retro Arcade',
    bpm: 150,
    swing: 0,
    root: 48, // C3
    scale: SCALES.majorPent,
    kick:  [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0],
    snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,1],
    hat:   [1,1,1,1, 1,1,1,1, 1,1,1,1, 1,1,1,1],
    bass:  [0,-1,7,-1, 0,-1,7,-1, 5,-1,9,-1, 7,-1,5,-1],
    arp:   [0,4,7,12, 7,4,0,4, 2,7,9,14, 9,7,4,2],
    bassWave: 'square',
    leadWave: 'square',
    filterBase: 1200,
    filterMod: 2600,
  },
};

class DemoSynth {
  constructor(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;

    this.preset = PRESETS.neon;
    this.step = 0;
    this.nextNoteTime = 0;
    this.stepDur = 60 / this.preset.bpm / 4;
    this.timerId = null;
    this.playing = false;

    this.noiseBuffer = this._makeNoiseBuffer();
  }

  get output() { return this.master; }

  _makeNoiseBuffer() {
    const len = this.ctx.sampleRate * 1;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  loadPreset(key) {
    this.preset = PRESETS[key] || PRESETS.neon;
    this.stepDur = 60 / this.preset.bpm / 4;
    this.step = 0;
  }

  start() {
    if (this.playing) return;
    this.playing = true;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this._scheduler();
  }

  stop() {
    this.playing = false;
    if (this.timerId) clearTimeout(this.timerId);
  }

  _scheduler() {
    if (!this.playing) return;
    const lookahead = 0.12;
    while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
      this._scheduleStep(this.step, this.nextNoteTime);
      const isOff = this.step % 2 === 1;
      const swingOffset = isOff ? this.preset.swing * this.stepDur : 0;
      this.nextNoteTime += this.stepDur + swingOffset;
      this.step = (this.step + 1) % 16;
    }
    this.timerId = setTimeout(() => this._scheduler(), 25);
  }

  _midiToFreq(semitoneOffset) {
    const midi = this.preset.root + semitoneOffset;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  _scaleFreq(degree) {
    if (degree < 0) return null;
    const scale = this.preset.scale;
    const octave = Math.floor(degree / scale.length);
    const idx = degree % scale.length;
    return this._midiToFreq(scale[idx] + 12 + octave * 12);
  }

  _scheduleStep(step, t) {
    const p = this.preset;
    if (p.kick[step]) this._kick(t);
    if (p.snare[step]) this._snare(t);
    if (p.hat[step]) this._hat(t, step % 4 === 0 ? 0.5 : 0.28);
    if (p.bass[step] !== undefined && p.bass[step] > -2) {
      const freq = this._scaleFreq(p.bass[step]);
      if (freq) this._bassNote(t, freq / 2);
    }
    if (p.arp[step] !== undefined && p.arp[step] > -2) {
      const freq = this._scaleFreq(p.arp[step] + 12);
      if (freq) this._leadNote(t, freq, step);
    }
  }

  _env(param, t, attack, peak, decay, sustain = 0) {
    param.cancelScheduledValues(t);
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + attack + decay);
  }

  _kick(t) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.11);
    gain.gain.setValueAtTime(0.9, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.34);
  }

  _snare(t) {
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.55, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    noise.connect(bp).connect(gain).connect(this.master);
    noise.start(t);
    noise.stop(t + 0.2);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 190;
    og.gain.setValueAtTime(0.25, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  _hat(t, amp) {
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(amp * 0.35, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    noise.connect(hp).connect(gain).connect(this.master);
    noise.start(t);
    noise.stop(t + 0.06);
  }

  _bassNote(t, freq) {
    const p = this.preset;
    const osc = this.ctx.createOscillator();
    osc.type = p.bassWave;
    osc.frequency.value = freq;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 320;
    filt.Q.value = 4;
    const gain = this.ctx.createGain();
    this._env(gain.gain, t, 0.01, 0.5, 0.22, 0.08);
    osc.connect(filt).connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + this.stepDur * 1.9);
  }

  _leadNote(t, freq, step) {
    const p = this.preset;
    const osc = this.ctx.createOscillator();
    osc.type = p.leadWave;
    osc.frequency.value = freq;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    const sweep = p.filterBase + p.filterMod * (0.5 + 0.5 * Math.sin(step * 0.9));
    filt.frequency.value = sweep;
    filt.Q.value = 2;
    const gain = this.ctx.createGain();
    this._env(gain.gain, t, 0.005, 0.22, 0.16, 0.0001);
    osc.connect(filt).connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + this.stepDur * 0.95);
  }
}
