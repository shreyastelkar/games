// main.js — wires the UI to audio sources and drives the render loop.

class IdleDriver {
  getBands(n) {
    const out = new Float32Array(n);
    const t = performance.now() / 1000;
    for (let i = 0; i < n; i++) out[i] = 0.12 + 0.08 * Math.sin(t * 0.6 + i * 0.35);
    return out;
  }
  getBass() { return 0.14 + 0.05 * Math.sin(performance.now() / 900); }
  getLevel() { return 0.16; }
  getBeat() { return false; }
}

class AnalyserAudioDriver {
  constructor(ctx, sourceNode, { toDestination = false } = {}) {
    this.ctx = ctx;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.82;
    sourceNode.connect(this.analyser);
    if (toDestination) this.analyser.connect(ctx.destination);
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.bassAvg = 0;
    this.lastBeatTime = 0;
  }
  _update() { this.analyser.getByteFrequencyData(this.freqData); }
  getBands(n) {
    this._update();
    const bins = this.freqData.length;
    const usable = Math.floor(bins * 0.65); // top bins are usually silent, skip them
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const start = Math.floor(Math.pow(i / n, 1.7) * usable);
      const end = Math.max(start + 1, Math.floor(Math.pow((i + 1) / n, 1.7) * usable));
      let sum = 0, count = 0;
      for (let b = start; b < end && b < bins; b++) { sum += this.freqData[b]; count++; }
      out[i] = count ? (sum / count) / 255 : 0;
    }
    return out;
  }
  getBass() {
    this._update();
    const bins = this.freqData.length;
    const end = Math.max(4, Math.floor(bins * 0.06));
    let sum = 0;
    for (let b = 0; b < end; b++) sum += this.freqData[b];
    return (sum / end) / 255;
  }
  getLevel() {
    this._update();
    let sum = 0;
    for (let b = 0; b < this.freqData.length; b++) sum += this.freqData[b];
    return (sum / this.freqData.length) / 255;
  }
  getBeat() {
    const bass = this.getBass();
    this.bassAvg = this.bassAvg * 0.93 + bass * 0.07;
    const now = performance.now();
    if (bass > this.bassAvg * 1.35 && bass > 0.16 && now - this.lastBeatTime > 220) {
      this.lastBeatTime = now;
      return true;
    }
    return false;
  }
}

const App = {
  audioCtx: null,
  demoSynth: null,
  currentDriver: null,
  idleDriver: new IdleDriver(),
  sourceType: null,
  fileAudioEl: null,
  fileObjectUrl: null,
  micStream: null,
  tabStream: null,
  spotifyDriver: null,
  visualizer: null,

  el(id) { return document.getElementById(id); },

  ensureAudioCtx() {
    if (!this.audioCtx) {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
    return this.audioCtx;
  },

  setStatus(msg) { this.el('status').textContent = msg; },

  teardownCurrentSource() {
    if (this.demoSynth) this.demoSynth.stop();
    if (this.fileAudioEl) { this.fileAudioEl.pause(); }
    if (this.micStream) { this.micStream.getTracks().forEach((t) => t.stop()); this.micStream = null; }
    if (this.tabStream) { this.tabStream.getTracks().forEach((t) => t.stop()); this.tabStream = null; }
    if (this.spotifyDriver) { this.spotifyDriver.stop(); this.spotifyDriver = null; }
    if (this._spotifyUiTimer) { clearInterval(this._spotifyUiTimer); this._spotifyUiTimer = null; }
    this.currentDriver = null;
  },

  // ---------- Source: Demo ----------
  async toggleDemoPlay() {
    const ctx = this.ensureAudioCtx();
    const btn = this.el('demoPlayBtn');
    if (this.demoSynth && this.demoSynth.playing) {
      this.demoSynth.stop();
      btn.textContent = '▶ Play';
      this.setStatus('Paused.');
      return;
    }
    this.teardownCurrentSource();
    if (!this.demoSynth) this.demoSynth = new DemoSynth(ctx);
    this.demoSynth.loadPreset(this.el('presetSelect').value);
    this.demoSynth.start();
    this.currentDriver = new AnalyserAudioDriver(ctx, this.demoSynth.output, { toDestination: true });
    btn.textContent = '⏸ Pause';
    const name = PRESETS[this.el('presetSelect').value].name;
    this.setStatus(`🎹 Playing demo track: ${name}`);
  },

  // ---------- Source: File ----------
  onFileChosen(file) {
    this.el('filePlayBtn').disabled = !file;
    this._pendingFile = file;
  },

  async playFile() {
    if (!this._pendingFile) return;
    const ctx = this.ensureAudioCtx();
    this.teardownCurrentSource();

    if (this.fileObjectUrl) URL.revokeObjectURL(this.fileObjectUrl);
    this.fileObjectUrl = URL.createObjectURL(this._pendingFile);
    this.fileAudioEl = new Audio(this.fileObjectUrl);
    this.fileAudioEl.crossOrigin = 'anonymous';
    const source = ctx.createMediaElementSource(this.fileAudioEl);
    this.currentDriver = new AnalyserAudioDriver(ctx, source, { toDestination: true });
    await this.fileAudioEl.play();
    this.setStatus(`📁 Playing: ${this._pendingFile.name}`);
  },

  // ---------- Source: Mic / Tab audio ----------
  async useMic() {
    try {
      const ctx = this.ensureAudioCtx();
      this.teardownCurrentSource();
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const source = ctx.createMediaStreamSource(this.micStream);
      this.currentDriver = new AnalyserAudioDriver(ctx, source, { toDestination: false });
      this.setStatus('🎤 Listening to your microphone — play music nearby!');
    } catch (e) {
      this.setStatus('Microphone permission denied or unavailable.');
    }
  },

  async useTabAudio() {
    try {
      const ctx = this.ensureAudioCtx();
      this.teardownCurrentSource();
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) {
        stream.getTracks().forEach((t) => t.stop());
        this.setStatus('No audio track shared — pick "share tab audio" in the dialog next time.');
        return;
      }
      stream.getVideoTracks().forEach((t) => t.stop());
      this.tabStream = stream;
      const source = ctx.createMediaStreamSource(stream);
      this.currentDriver = new AnalyserAudioDriver(ctx, source, { toDestination: false });
      this.setStatus('🖥️ Listening to shared tab audio.');
    } catch (e) {
      this.setStatus('Tab audio sharing was cancelled or is unsupported in this browser.');
    }
  },

  // ---------- Source: Spotify ----------
  async connectSpotify() {
    const clientId = this.el('clientIdInput').value.trim();
    if (!clientId) { this.setStatus('Paste your Spotify Client ID first.'); return; }
    this.setStatus('Redirecting to Spotify…');
    await SpotifyAuth.beginLogin(clientId);
  },

  disconnectSpotify() {
    this.teardownCurrentSource();
    SpotifyAuth.disconnect();
    this.el('spotifySetup').classList.remove('hidden');
    this.el('spotifyNowPlaying').classList.add('hidden');
    this.setStatus('Disconnected from Spotify.');
  },

  async activateSpotify() {
    const token = await SpotifyAuth.getValidAccessToken();
    if (!token) {
      this.el('spotifySetup').classList.remove('hidden');
      this.el('spotifyNowPlaying').classList.add('hidden');
      const saved = localStorage.getItem(SpotifyAuth.STORAGE_KEYS.clientId);
      if (saved) this.el('clientIdInput').value = saved;
      this.setStatus('Paste your Spotify Client ID and click Connect (see README for setup).');
      return;
    }
    this.teardownCurrentSource();
    this.el('spotifySetup').classList.add('hidden');
    this.el('spotifyNowPlaying').classList.remove('hidden');

    const driver = new SpotifyDriver();
    driver.onTrackChange = (track) => {
      this.el('npTrack').textContent = track.name;
      this.el('npArtist').textContent = track.artist;
      if (track.art) this.el('npArt').src = track.art;
      this.setStatus(`🟢 Now playing: ${track.name} — ${track.artist}`);
    };
    driver.onError = (err) => {
      if (err === 'not_authenticated') {
        this.el('spotifySetup').classList.remove('hidden');
        this.el('spotifyNowPlaying').classList.add('hidden');
        this.setStatus('Spotify session expired — reconnect.');
      }
    };
    this.spotifyDriver = driver;
    this.currentDriver = driver;
    driver.start();
    this._spotifyUiTimer = setInterval(() => this._updateSpotifyUi(), 500);
    this.setStatus('🟢 Connected to Spotify — waiting for playback…');
  },

  _updateSpotifyUi() {
    const d = this.spotifyDriver;
    if (!d || !d.track) return;
    const elapsed = d.progressMs + (d.isPlaying ? performance.now() - d._beatPhaseAt : 0);
    const pct = d.track.durationMs ? Math.min(100, (elapsed / d.track.durationMs) * 100) : 0;
    this.el('npProgressBar').style.width = pct + '%';
  },

  // ---------- Source switching ----------
  selectSource(type) {
    document.querySelectorAll('#sourceButtons .pill').forEach((b) => b.classList.toggle('active', b.dataset.source === type));
    document.querySelectorAll('.source-panel').forEach((p) => p.classList.add('hidden'));
    this.el(`panel-${type}`).classList.remove('hidden');

    if (this.sourceType !== type) this.teardownCurrentSource();
    this.sourceType = type;

    if (type === 'demo') this.setStatus('Pick a preset and press Play.');
    else if (type === 'file') this.setStatus('Choose an audio file from your computer.');
    else if (type === 'mic') this.setStatus('Use your microphone or share a tab\'s audio.');
    else if (type === 'spotify') this.activateSpotify();
  },

  // ---------- UI chrome ----------
  toggleUi() {
    const ui = this.el('ui');
    const hint = this.el('hiddenHint');
    ui.classList.toggle('ui-hidden');
    hint.classList.toggle('hidden', !ui.classList.contains('ui-hidden'));
  },

  toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen();
  },

  bindUi() {
    document.querySelectorAll('#sourceButtons .pill').forEach((btn) => {
      btn.addEventListener('click', () => this.selectSource(btn.dataset.source));
    });
    document.querySelectorAll('#modeButtons .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#modeButtons .pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.visualizer.setMode(btn.dataset.mode);
      });
    });

    this.el('demoPlayBtn').addEventListener('click', () => this.toggleDemoPlay());
    this.el('presetSelect').addEventListener('change', () => {
      if (this.demoSynth && this.demoSynth.playing) {
        this.demoSynth.loadPreset(this.el('presetSelect').value);
        this.setStatus(`🎹 Switched to: ${PRESETS[this.el('presetSelect').value].name}`);
      }
    });

    this.el('fileInput').addEventListener('change', (e) => this.onFileChosen(e.target.files[0]));
    this.el('filePlayBtn').addEventListener('click', () => this.playFile());

    this.el('micBtn').addEventListener('click', () => this.useMic());
    this.el('tabAudioBtn').addEventListener('click', () => this.useTabAudio());

    this.el('spotifyConnectBtn').addEventListener('click', () => this.connectSpotify());
    this.el('spotifyDisconnectBtn').addEventListener('click', () => this.disconnectSpotify());

    this.el('sensitivitySlider').addEventListener('input', (e) => this.visualizer.setSensitivity(Number(e.target.value)));

    this.el('hideBtn').addEventListener('click', () => this.toggleUi());
    this.el('fullscreenBtn').addEventListener('click', () => this.toggleFullscreen());

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.key === 'h' || e.key === 'H') this.toggleUi();
      else if (e.key === 'f' || e.key === 'F') this.toggleFullscreen();
      else if (e.key === ' ') { e.preventDefault(); if (this.sourceType === 'demo') this.toggleDemoPlay(); else if (this.fileAudioEl) this.fileAudioEl.paused ? this.fileAudioEl.play() : this.fileAudioEl.pause(); }
      else if (['1', '2', '3', '4'].includes(e.key)) {
        const modes = ['bars', 'particles', 'orb', 'tunnel'];
        const mode = modes[Number(e.key) - 1];
        document.querySelectorAll('#modeButtons .pill').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
        this.visualizer.setMode(mode);
      }
    });
  },

  async init() {
    this.visualizer = new Visualizer(this.el('viz'));
    this.bindUi();

    const savedClientId = localStorage.getItem(SpotifyAuth.STORAGE_KEYS.clientId);
    if (savedClientId) this.el('clientIdInput').value = savedClientId;

    const cameFromSpotify = await SpotifyAuth.handleRedirect();
    if (cameFromSpotify) {
      this.selectSource('spotify');
    }

    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.visualizer.render(this.currentDriver || this.idleDriver, dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());
