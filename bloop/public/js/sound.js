// Tiny WebAudio synth: pops, chimes, chirps. No assets.
let ctx = null;
export const sound = { on: true };
function ac() {
  if (!sound.on) return null;
  try { ctx ||= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); } catch { return null; }
  return ctx.state === 'running' ? ctx : null;
}
function tone(f0, f1, dur, { type = 'sine', vol = 0.12, delay = 0 } = {}) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
/** size 0..1 — bigger bubbles pop lower */
export const pop = (size = 0.5) => { const f = 900 - size * 520 + Math.random() * 120; tone(f, f * 2.4, 0.07, { vol: 0.14 }); tone(f * 0.5, 60, 0.05, { type: 'triangle', vol: 0.06 }); };
export const bloop = () => tone(240, 620, 0.16, { vol: 0.1 });
export const inflate = () => tone(180, 520, 0.32, { type: 'triangle', vol: 0.09 });
export const deflate = () => tone(520, 160, 0.22, { type: 'triangle', vol: 0.08 });
export const chime = () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.5, { vol: 0.07, delay: i * 0.085 }));
export const chirp = () => { tone(700, 1100, 0.07, { vol: 0.06 }); tone(900, 1400, 0.08, { vol: 0.06, delay: 0.09 }); };
export const oops = () => { tone(300, 200, 0.18, { type: 'sawtooth', vol: 0.05 }); tone(200, 120, 0.25, { type: 'sawtooth', vol: 0.05, delay: 0.16 }); };
