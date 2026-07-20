// spotify.js — client-side only Spotify Connect integration.
//
// Uses the Authorization Code + PKCE flow, which needs no client secret,
// so this works entirely from a static site. Spotify does not let any
// third-party app read the actual audio stream a user is playing (DRM),
// so we can't do real FFT-style analysis of "what's playing on Spotify".
// Instead we poll the currently-playing track, try (best effort — this
// endpoint requires extended API access on newer Spotify apps and may
// simply 403) to fetch its tempo/energy from Audio Features, and derive
// a simulated beat clock + color palette (from the album art) to drive
// the visualizer.

const SPOTIFY_SCOPES = 'user-read-currently-playing user-read-playback-state';

const SpotifyAuth = {
  STORAGE_KEYS: {
    clientId: 'pulse_spotify_client_id',
    verifier: 'pulse_spotify_verifier',
    access: 'pulse_spotify_access_token',
    refresh: 'pulse_spotify_refresh_token',
    expires: 'pulse_spotify_expires_at',
  },

  redirectUri() {
    // Strip query string so the redirect URI is stable and matches
    // exactly what's registered in the Spotify dashboard.
    return window.location.origin + window.location.pathname;
  },

  _randomString(len) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length];
    return out;
  },

  async _challengeFor(verifier) {
    const data = new TextEncoder().encode(verifier);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },

  async beginLogin(clientId) {
    localStorage.setItem(this.STORAGE_KEYS.clientId, clientId);
    const verifier = this._randomString(64);
    localStorage.setItem(this.STORAGE_KEYS.verifier, verifier);
    const challenge = await this._challengeFor(verifier);

    const url = new URL('https://accounts.spotify.com/authorize');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', this.redirectUri());
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('scope', SPOTIFY_SCOPES);
    window.location.href = url.toString();
  },

  async handleRedirect() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (!code) return false;

    const clientId = localStorage.getItem(this.STORAGE_KEYS.clientId);
    const verifier = localStorage.getItem(this.STORAGE_KEYS.verifier);
    if (!clientId || !verifier) return false;

    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri(),
      code_verifier: verifier,
    });

    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    // Clean the ?code= from the URL either way, so a refresh doesn't retry it.
    window.history.replaceState({}, document.title, this.redirectUri());

    if (!res.ok) return false;
    const json = await res.json();
    this._storeTokens(json);
    return true;
  },

  _storeTokens(json) {
    localStorage.setItem(this.STORAGE_KEYS.access, json.access_token);
    if (json.refresh_token) localStorage.setItem(this.STORAGE_KEYS.refresh, json.refresh_token);
    const expiresAt = Date.now() + (json.expires_in - 30) * 1000;
    localStorage.setItem(this.STORAGE_KEYS.expires, String(expiresAt));
  },

  async getValidAccessToken() {
    const access = localStorage.getItem(this.STORAGE_KEYS.access);
    const expiresAt = Number(localStorage.getItem(this.STORAGE_KEYS.expires) || 0);
    if (access && Date.now() < expiresAt) return access;

    const refresh = localStorage.getItem(this.STORAGE_KEYS.refresh);
    const clientId = localStorage.getItem(this.STORAGE_KEYS.clientId);
    if (!refresh || !clientId) return null;

    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) return null;
    const json = await res.json();
    this._storeTokens(json);
    return json.access_token;
  },

  isConnected() {
    return !!localStorage.getItem(this.STORAGE_KEYS.refresh) || !!localStorage.getItem(this.STORAGE_KEYS.access);
  },

  disconnect() {
    Object.values(this.STORAGE_KEYS).forEach((k) => {
      if (k !== this.STORAGE_KEYS.clientId) localStorage.removeItem(k);
    });
  },
};

// Drives the visualizer off Spotify "now playing" metadata rather than a
// real audio signal, since raw playback audio isn't accessible to us.
class SpotifyDriver {
  constructor() {
    this.track = null; // { id, name, artist, art, durationMs }
    this.progressMs = 0;
    this.isPlaying = false;
    this.tempo = null;   // BPM, best-effort (may stay null)
    this.energy = 0.6;   // 0..1, best-effort
    this.palette = ['#ff2e88', '#2ee6ff', '#b6ff2e'];
    this._lastPollAt = 0;
    this._pollTimer = null;
    this._featureCache = new Map();
    this._beatPhaseAt = performance.now();
    this.onTrackChange = null;
    this.onError = null;
  }

  async start() {
    this._poll();
    this._pollTimer = setInterval(() => this._poll(), 2500);
  }

  stop() {
    if (this._pollTimer) clearInterval(this._pollTimer);
  }

  async _poll() {
    try {
      const token = await SpotifyAuth.getValidAccessToken();
      if (!token) { this.onError && this.onError('not_authenticated'); return; }

      const res = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 204) { this.isPlaying = false; return; }
      if (!res.ok) { this.onError && this.onError('poll_failed_' + res.status); return; }

      const json = await res.json();
      if (!json || !json.item) return;

      this.isPlaying = !!json.is_playing;
      this.progressMs = json.progress_ms || 0;
      this._beatPhaseAt = performance.now();

      const id = json.item.id;
      const isNewTrack = !this.track || this.track.id !== id;
      this.track = {
        id,
        name: json.item.name,
        artist: (json.item.artists || []).map((a) => a.name).join(', '),
        art: json.item.album && json.item.album.images && json.item.album.images[0]
          ? json.item.album.images[0].url : null,
        durationMs: json.item.duration_ms || 0,
      };

      if (isNewTrack) {
        this.tempo = null;
        if (this.onTrackChange) this.onTrackChange(this.track);
        this._fetchFeatures(id, token);
        if (this.track.art) this._extractPalette(this.track.art);
      }
    } catch (e) {
      this.onError && this.onError('exception');
    }
  }

  async _fetchFeatures(id, token) {
    if (this._featureCache.has(id)) {
      const f = this._featureCache.get(id);
      this.tempo = f.tempo;
      this.energy = f.energy;
      return;
    }
    try {
      const res = await fetch(`https://api.spotify.com/v1/audio-features/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return; // best-effort only — many apps no longer have access
      const json = await res.json();
      const f = { tempo: json.tempo || null, energy: json.energy != null ? json.energy : 0.6 };
      this._featureCache.set(id, f);
      this.tempo = f.tempo;
      this.energy = f.energy;
    } catch (e) { /* best-effort */ }
  }

  _extractPalette(url) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 32; c.height = 32;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 32, 32);
        const data = ctx.getImageData(0, 0, 32, 32).data;
        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          const key = `${Math.round(r / 32)},${Math.round(g / 32)},${Math.round(b / 32)}`;
          const entry = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0, sat: 0 };
          entry.r += r; entry.g += g; entry.b += b; entry.n++; entry.sat += sat;
          buckets.set(key, entry);
        }
        const sorted = [...buckets.values()]
          .map((e) => ({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, score: e.n * (1 + e.sat / 255) }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 4);
        if (sorted.length) {
          this.palette = sorted.map((c) => `rgb(${c.r | 0},${c.g | 0},${c.b | 0})`);
        }
      } catch (e) { /* canvas taint (CORS) fallback: keep previous palette */ }
    };
    img.src = url;
  }

  // --- Common AudioDriver-like interface consumed by the visualizer ---

  getBeatPhase() {
    // 0..1 phase within a beat, looping at `tempo` BPM (falls back to 100).
    const bpm = this.tempo || 100;
    const elapsedMs = this.progressMs + (this.isPlaying ? performance.now() - this._beatPhaseAt : 0);
    const beatMs = 60000 / bpm;
    return (elapsedMs % beatMs) / beatMs;
  }

  getLevel() {
    if (!this.isPlaying) return 0.08;
    const phase = this.getBeatPhase();
    const pulse = Math.pow(1 - phase, 3); // sharp attack, decay
    return Math.min(1, 0.25 + this.energy * 0.5 + pulse * 0.5);
  }

  getBass() { return this.getLevel(); }

  getBeat() {
    const phase = this.getBeatPhase();
    if (this._lastPhase !== undefined && phase < this._lastPhase) {
      this._lastPhase = phase;
      return this.isPlaying;
    }
    this._lastPhase = phase;
    return false;
  }

  getBands(n = 48) {
    const level = this.getLevel();
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const decay = Math.exp(-i / (n * 0.4));
      out[i] = Math.min(1, level * decay * (0.7 + 0.3 * Math.sin(i * 1.3 + this.progressMs * 0.002)));
    }
    return out;
  }
}
