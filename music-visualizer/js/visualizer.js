// visualizer.js — canvas rendering engine.
// Consumes any "driver" object exposing: getBands(n), getBass(), getLevel(),
// getBeat(). Both the real AnalyserNode-backed driver (demo/file/mic) and
// the simulated SpotifyDriver satisfy this interface, so every visual mode
// works with every source.

function hslStr(h, s, l, a = 1) {
  return `hsla(${h % 360}, ${s}%, ${l}%, ${a})`;
}

// Extracts a hue (0-360) from an "rgb(r,g,b)" string, for chasing a target
// palette color (e.g. from Spotify album art) with the visualizer's hue.
function hueFromRgbString(str) {
  const m = /rgb\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)\)/.exec(str);
  if (!m) return null;
  const r = +m[1] / 255, g = +m[2] / 255, b = +m[3] / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

class Particle {
  constructor(x, y, vx, vy, hue, size, life) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.hue = hue; this.size = size; this.life = life; this.age = 0;
  }
  step(dt, w, h) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vy += 8 * dt; // gentle gravity, keeps motion lively
    if (this.x < 0 || this.x > w) { this.vx *= -0.82; this.x = Math.max(0, Math.min(w, this.x)); }
    if (this.y < 0 || this.y > h) { this.vy *= -0.82; this.y = Math.max(0, Math.min(h, this.y)); }
    this.age += dt;
    return this.age < this.life;
  }
}

class Ring {
  constructor(hue) { this.r = 0; this.hue = hue; this.alpha = 1; }
  step(dt, speed) {
    this.r += speed * dt;
    this.alpha -= dt * 0.35;
    return this.alpha > 0;
  }
}

class Visualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = 'bars';
    this.hue = 200;
    this.bounce = 1;
    this.particles = [];
    this.rings = [];
    this.sensitivity = 1;
    this._ringTimer = 0;
    this._resize();
    window.addEventListener('resize', () => this._resize());
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.canvas.style.width = window.innerWidth + 'px';
    this.canvas.style.height = window.innerHeight + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
  }

  setMode(mode) { this.mode = mode; }
  setSensitivity(v) { this.sensitivity = v; }

  render(driver, dt) {
    const ctx = this.ctx;
    const level = Math.min(1, driver.getLevel() * this.sensitivity);
    const bass = Math.min(1, driver.getBass() * this.sensitivity);
    const beat = driver.getBeat();

    if (driver.palette && driver.palette.length) {
      // Spotify mode: ease the hue toward the album art's dominant color
      // instead of free-cycling, so the visuals visibly match what's playing.
      const targetHue = hueFromRgbString(driver.palette[0]);
      if (targetHue !== null) {
        const diff = ((targetHue - this.hue + 540) % 360) - 180;
        this.hue += diff * Math.min(1, dt * 0.6) + dt * 4;
      } else {
        this.hue += dt * (10 + level * 40);
      }
    } else {
      this.hue += dt * (10 + level * 40);
    }
    if (beat) this.bounce = 1.35;
    this.bounce += (1 - this.bounce) * Math.min(1, dt * 9);

    // trail fade
    ctx.fillStyle = `rgba(5, 4, 10, ${this.mode === 'particles' ? 0.16 : 0.22})`;
    ctx.fillRect(0, 0, this.w, this.h);

    this._backgroundWash(level);

    switch (this.mode) {
      case 'bars': this._drawBars(driver, level, beat); break;
      case 'particles': this._drawParticles(driver, level, beat, dt); break;
      case 'orb': this._drawOrb(driver, level, bass); break;
      case 'tunnel': this._drawTunnel(driver, level, beat, dt); break;
    }
  }

  _backgroundWash(level) {
    const ctx = this.ctx;
    const g = ctx.createRadialGradient(this.w / 2, this.h / 2, 0, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.7);
    g.addColorStop(0, hslStr(this.hue, 70, 10 + level * 6, 0.35));
    g.addColorStop(1, 'rgba(5,4,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
  }

  _drawBars(driver, level, beat) {
    const ctx = this.ctx;
    const bands = driver.getBands(64);
    const cx = this.w / 2, cy = this.h / 2;
    const inner = Math.min(this.w, this.h) * 0.14 * this.bounce;
    const maxLen = Math.min(this.w, this.h) * 0.34;
    const n = bands.length;

    for (let i = 0; i < n; i++) {
      const amp = Math.min(1, bands[i] * this.sensitivity);
      const len = inner + amp * maxLen;
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(angle) * inner;
      const y1 = cy + Math.sin(angle) * inner;
      const x2 = cx + Math.cos(angle) * (inner + len);
      const y2 = cy + Math.sin(angle) * (inner + len);
      const hue = this.hue + (i / n) * 260;
      ctx.strokeStyle = hslStr(hue, 90, 55 + amp * 15);
      ctx.lineWidth = Math.max(2, (Math.PI * 2 * inner / n) * 0.7);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, inner * 0.9, 0, Math.PI * 2);
    ctx.fillStyle = hslStr(this.hue, 90, 60, 0.25 + level * 0.3);
    ctx.shadowColor = hslStr(this.hue, 90, 60);
    ctx.shadowBlur = 40 * level + 10;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  _drawParticles(driver, level, beat, dt) {
    const ctx = this.ctx;
    const cx = this.w / 2, cy = this.h / 2;

    if (beat) {
      const count = 18 + Math.floor(level * 24);
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 120 + Math.random() * 260 * (0.5 + level);
        const hue = this.hue + Math.random() * 260;
        this.particles.push(new Particle(
          cx, cy,
          Math.cos(angle) * speed, Math.sin(angle) * speed,
          hue, 3 + Math.random() * 6, 1.4 + Math.random() * 1.2
        ));
      }
    }
    // ambient trickle so it's never fully static between beats
    if (Math.random() < level * 0.6) {
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * Math.min(this.w, this.h) * 0.3;
      this.particles.push(new Particle(
        cx + Math.cos(angle) * r, cy + Math.sin(angle) * r,
        (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60,
        this.hue + Math.random() * 120, 2 + Math.random() * 3, 1 + Math.random()
      ));
    }

    this.particles = this.particles.filter((p) => p.step(dt, this.w, this.h));
    for (const p of this.particles) {
      const alpha = 1 - p.age / p.life;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.6 + level * 0.8), 0, Math.PI * 2);
      ctx.fillStyle = hslStr(p.hue, 95, 62, alpha);
      ctx.shadowColor = hslStr(p.hue, 95, 62);
      ctx.shadowBlur = 12;
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    if (this.particles.length > 500) this.particles.splice(0, this.particles.length - 500);
  }

  _drawOrb(driver, level, bass) {
    const ctx = this.ctx;
    const bands = driver.getBands(48);
    const cx = this.w / 2, cy = this.h / 2;
    const baseR = Math.min(this.w, this.h) * 0.18 * this.bounce;

    ctx.beginPath();
    for (let i = 0; i <= bands.length; i++) {
      const amp = bands[i % bands.length];
      const angle = (i / bands.length) * Math.PI * 2;
      const r = baseR + amp * baseR * 1.1 * this.sensitivity;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();

    const grad = ctx.createRadialGradient(cx, cy, baseR * 0.2, cx, cy, baseR * 2.2);
    grad.addColorStop(0, hslStr(this.hue, 95, 65, 0.9));
    grad.addColorStop(0.6, hslStr(this.hue + 60, 95, 55, 0.55));
    grad.addColorStop(1, hslStr(this.hue + 120, 95, 50, 0));
    ctx.fillStyle = grad;
    ctx.shadowColor = hslStr(this.hue, 95, 60);
    ctx.shadowBlur = 50 * level + 15;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 0.5, 0, Math.PI * 2);
    ctx.fillStyle = hslStr(this.hue + 180, 90, 85, 0.85);
    ctx.fill();
  }

  _drawTunnel(driver, level, beat, dt) {
    const ctx = this.ctx;
    const cx = this.w / 2, cy = this.h / 2;
    const maxR = Math.hypot(this.w, this.h) / 2;

    this._ringTimer -= dt;
    if (beat || this._ringTimer <= 0) {
      this.rings.push(new Ring(this.hue + Math.random() * 100));
      this._ringTimer = 0.22;
    }

    const speed = 140 + level * 460;
    this.rings = this.rings.filter((r) => r.step(dt, speed));
    for (const r of this.rings) {
      ctx.beginPath();
      ctx.arc(cx, cy, r.r, 0, Math.PI * 2);
      ctx.strokeStyle = hslStr(r.hue, 95, 60, r.alpha);
      ctx.lineWidth = 3 + (1 - r.r / maxR) * 10;
      ctx.shadowColor = hslStr(r.hue, 95, 60);
      ctx.shadowBlur = 20;
      ctx.stroke();
    }
    ctx.shadowBlur = 0;

    const bands = driver.getBands(24);
    for (let i = 0; i < bands.length; i++) {
      const amp = bands[i];
      const angle = (i / bands.length) * Math.PI * 2 + this.hue * 0.01;
      const r = 30 + amp * maxR * 0.5 * this.sensitivity;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      ctx.beginPath();
      ctx.arc(x, y, 3 + amp * 6, 0, Math.PI * 2);
      ctx.fillStyle = hslStr(this.hue + i * 10, 95, 65, 0.85);
      ctx.fill();
    }
  }
}
