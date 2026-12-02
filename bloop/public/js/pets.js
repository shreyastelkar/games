// Bubble-creatures: procedurally built 3D pets that wander, watch the cursor, nap, chase pops, and talk.
import * as THREE from 'three';
import { state, save, emit, on, uid, esc } from './store.js';
import { ask, askJSON } from './ai.js';
import * as fx from './scene.js';
import * as snd from './sound.js';
import { drag } from './apps.js';

const hitsEl = document.getElementById('pet-hits'), speechEl = document.getElementById('speech');
const live = new Map(); // pet.id -> runtime
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const SIZE = 0.62; // world units

const SHAPES = { round: [1, 1, 1], tall: [0.86, 1.16, 0.86], squish: [1.2, 0.84, 1.05] };

function buildMesh(p) {
  const root = new THREE.Group(), form = new THREE.Group();
  root.add(form);
  const col = new THREE.Color().setHSL(p.hue / 360, 0.9, 0.54), col2 = new THREE.Color().setHSL(p.hue2 / 360, 0.9, 0.68);
  const skin = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, emissive: col.clone().multiplyScalar(0.1), envMapIntensity: 0.45 });
  const skin2 = new THREE.MeshPhysicalMaterial({ color: col2, roughness: 0.35, clearcoat: 0.8, emissive: col2.clone().multiplyScalar(0.18) });
  const white = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.15, clearcoat: 1 });
  const dark = new THREE.MeshPhysicalMaterial({ color: 0x15122b, roughness: 0.1, clearcoat: 1 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), skin);
  form.add(body);
  form.scale.set(...(SHAPES[p.shape] || SHAPES.round));
  // belly highlight
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.62, 32, 20), new THREE.MeshPhysicalMaterial({ color: col.clone().lerp(new THREE.Color(0xffffff), 0.4), roughness: 0.5 }));
  belly.position.set(0, -0.32, 0.52); belly.scale.set(1, 0.9, 0.6); form.add(belly);

  const eyes = new THREE.Group(), pupils = [];
  const big = p.eyes === 'big', dot = p.eyes === 'dot';
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(sx * 0.36, 0.22, 0.84);
    if (!dot) { const w = new THREE.Mesh(new THREE.SphereGeometry(big ? 0.27 : 0.2, 24, 16), white); w.scale.z = 0.6; eye.add(w); }
    const pupil = new THREE.Group();
    const pm = new THREE.Mesh(new THREE.SphereGeometry(big ? 0.15 : 0.11, 20, 14), dark); pm.scale.z = 0.5;
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); glint.position.set(0.04, 0.05, 0.07);
    pupil.add(pm, glint); pupil.position.z = dot ? 0.06 : 0.13;
    eye.add(pupil); pupils.push(pupil); eyes.add(eye);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 10), new THREE.MeshBasicMaterial({ color: 0xff8fb3, transparent: true, opacity: 0.55 }));
    cheek.position.set(sx * 0.6, -0.06, 0.76); cheek.scale.set(1, 0.65, 0.3); form.add(cheek);
  }
  form.add(eyes);
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 10), dark);
  mouth.position.set(0, -0.1, 0.97); mouth.scale.set(1.5, 0.5, 0.5); form.add(mouth);

  const wings = [];
  if (p.ears === 'cat') for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.55, 20), skin2); e.position.set(sx * 0.52, 0.88, 0); e.rotation.z = -sx * 0.4; form.add(e); }
  if (p.ears === 'bunny') for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.7, 6, 14), skin2); e.position.set(sx * 0.32, 1.3, 0); e.rotation.z = -sx * 0.18; form.add(e); }
  if (p.ears === 'horn') { const e = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.6, 20), new THREE.MeshPhysicalMaterial({ color: 0xfff1c9, roughness: 0.2, clearcoat: 1, emissive: 0x554422 })); e.position.set(0, 1.15, 0.2); e.rotation.x = 0.2; form.add(e); }
  let bulb = null;
  if (p.ears === 'antenna') {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 8), skin2); s.position.set(0, 1.25, 0); form.add(s);
    bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), new THREE.MeshBasicMaterial({ color: col2.clone().lerp(new THREE.Color(0xffffff), 0.5) })); bulb.position.set(0, 1.6, 0); form.add(bulb);
  }
  if (p.wings) for (const sx of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * 0.85, 0.25, -0.25);
    const wg = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 12), new THREE.MeshPhysicalMaterial({ color: col2, roughness: 0.2, transparent: true, opacity: 0.75, clearcoat: 1, emissive: col2.clone().multiplyScalar(0.3) }));
    wg.scale.set(1, 0.6, 0.1); wg.position.x = sx * 0.42; pivot.add(wg); pivot.userData.sx = sx; form.add(pivot); wings.push(pivot);
  }
  let tail = null;
  if (p.tail) { tail = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), skin2); tail.position.set(0.82, -0.5, -0.55); form.add(tail); }
  root.scale.setScalar(0.001);
  return { root, form, eyes, pupils, mouth, wings, tail, bulb };
}

function mount(p) {
  const m = buildMesh(p);
  fx.frontScene.add(m.root);
  const hit = document.createElement('div');
  hit.className = 'pet-hit';
  hit.innerHTML = `<span class="tag"></span>`;
  hit.querySelector('.tag').textContent = `${p.name} · Lv ${level(p)}`;
  hitsEl.append(hit);
  const rt = { p, m, hit, mode: 'wander', tx: p.x, ty: p.y, vx: 0, vy: 0, nextPick: 0, hop: 0, blink: rand(1, 4), grow: 0, talkUntil: 0, excitedUntil: 0, rub: 0, say: null, lastZ: 0, spin: 0 };
  live.set(p.id, rt);

  let px = 0, py = 0, pt = 0;
  drag(hit, {
    start: () => { rt.mode = 'held'; wake(rt); px = p.x; py = p.y; pt = performance.now(); hit.style.cursor = 'grabbing'; return { x: p.x, y: p.y }; },
    move: (x, y, ev) => { const now = performance.now(); rt.vx = (x - px) / Math.max(1, now - pt) * 1000; rt.vy = (y - py) / Math.max(1, now - pt) * 1000; px = x; py = y; pt = now; p.x = x; p.y = y; },
    end: (moved) => {
      hit.style.cursor = 'grab'; rt.mode = 'wander'; rt.nextPick = fx_t + 2.5;
      if (!moved) { rt.vx = rt.vy = 0; openChat(rt); } else { rt.vx = clamp(rt.vx, -1400, 1400); rt.vy = clamp(rt.vy, -1400, 1400); rt.tx = clamp(p.x + rt.vx * 0.35, 60, innerWidth - 60); rt.ty = clamp(p.y + rt.vy * 0.35, 90, innerHeight - 90); if (Math.hypot(rt.vx, rt.vy) > 700) { rt.spin = 6.28 * Math.sign(rt.vx || 1); emit('thrown', p); } save(); }
    },
  });
  hit.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    rt.rub += Math.abs(e.movementX) + Math.abs(e.movementY);
    if (rt.rub > 420) { rt.rub = 0; gainXp(p, 1); wake(rt); heart(rt); snd.chirp(); rt.excitedUntil = fx_t + 1.2; emit('petted', p); }
  });
  hit.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    sayTo(rt, `Should I float away for good?`, { actions: [{ label: 'Wave goodbye', run: () => release(p.id) }, { label: 'Stay!', go: true, run: () => sayTo(rt, 'Phew.') }] });
  });
  return rt;
}

function release(id) {
  const rt = live.get(id); if (!rt) return;
  fx.burst(rt.p.x, rt.p.y, { n: 50, speed: 300, hue: rt.p.hue, spread: 120, ring: 30 }); snd.pop(0.4);
  fx.frontScene.remove(rt.m.root); rt.hit.remove(); rt.say?.el.remove(); live.delete(id);
  state.pets = state.pets.filter((x) => x.id !== id); save();
}

// ---------- growing up ----------
const level = (p) => 1 + Math.floor(Math.sqrt((p.xp || 0) / 12));
function gainXp(p, n) {
  const before = level(p); p.xp = (p.xp || 0) + n;
  const rt = live.get(p.id), now = level(p);
  if (!rt || now === before) return;
  rt.hit.querySelector('.tag').textContent = `${p.name} · Lv ${now}`;
  rt.excitedUntil = fx_t + 2.5; rt.spin = 6.28;
  fx.burst(p.x, p.y, { n: 70, speed: 380, hue: p.hue2, spread: 200, ring: 40, size: 12 }); snd.chime();
  setTimeout(() => sayTo(rt, `Level ${now}! I feel… rounder. Bigger. Wiser?`), 600);
  save();
}
on('built', () => { for (const p of state.pets) gainXp(p, 6); });

let voices = [];
if (window.speechSynthesis) { const lv = () => { voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')); }; lv(); speechSynthesis.onvoiceschanged = lv; }
function sayAloud(p, text) {
  if (!state.settings.voice || !window.speechSynthesis || text === '…') return;
  const u = new SpeechSynthesisUtterance(text);
  if (voices.length) u.voice = voices[(p.hue + p.name.length * 7) % voices.length];
  u.pitch = 1.25 + (p.hue % 60) / 100; u.rate = 1.08; u.volume = 0.8;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

function wake(rt) { if (rt.mode === 'sleep') { rt.mode = 'wander'; rt.nextPick = 0; } rt.idleAt = fx_t; }
function floatText(rt, cls, txt) {
  const z = document.createElement('div'); z.className = cls; z.textContent = txt;
  z.style.left = rt.p.x + rand(10, 30) + 'px'; z.style.top = rt.p.y - 50 + 'px';
  speechEl.append(z); setTimeout(() => z.remove(), 2400);
}
const heart = (rt) => floatText(rt, 'heart', ['💗', '✨', '💞'][Math.floor(Math.random() * 3)]);

// ---------- speech ----------
function sayTo(rt, text, { actions, input, ttl, who } = {}) {
  rt.say?.el.remove(); clearTimeout(rt.say?.timer);
  const el = document.createElement('div');
  el.className = 'say glass';
  el.innerHTML = `<div class="who">${esc(who || rt.p.name)}</div><div class="txt"></div>`;
  el.querySelector('.txt').textContent = text;
  const close = () => { if (rt.say?.el !== el) return; el.classList.add('out'); setTimeout(() => el.remove(), 280); rt.say = null; };
  if (actions?.length) {
    const row = document.createElement('div'); row.className = 'acts';
    for (const a of actions) {
      const b = document.createElement('button'); b.className = 'chip' + (a.go ? ' go' : ''); b.textContent = a.label;
      b.onclick = () => { close(); a.run(); }; row.append(b);
    }
    el.append(row);
  }
  let inp = null;
  if (input) {
    inp = document.createElement('input'); inp.placeholder = input.placeholder || `Say something to ${rt.p.name}…`;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && inp.value.trim()) { const v = inp.value.trim(); inp.value = ''; input.onSubmit(v); } e.stopPropagation(); });
    el.append(inp);
  }
  speechEl.append(el);
  const life = ttl ?? (input ? 30000 : actions ? 16000 : 3200 + text.length * 70);
  const arm = () => { clearTimeout(rt.say?.timer); if (rt.say) rt.say.timer = setTimeout(close, life); };
  rt.say = { el, timer: null };
  arm();
  el.addEventListener('pointerenter', () => clearTimeout(rt.say?.timer));
  el.addEventListener('pointerleave', arm);
  rt.talkUntil = fx_t + Math.min(4, 0.6 + text.length * 0.045);
  sayAloud(rt.p, text);
  snd.chirp(); wake(rt);
  if (inp) setTimeout(() => inp.focus(), 60);
  return el;
}

function describeDesk() {
  const apps = state.apps.filter((a) => !a.building).map((a) => a.title).join(', ') || 'none yet';
  return `Time: ${new Date().toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. Apps on the desktop: ${apps}.`;
}

function openChat(rt) {
  const p = rt.p;
  const submit = async (text) => {
    if (/^(make|build|create|conjure|blow)\b|^(i want|give me|can you make)\b/i.test(text)) {
      sayTo(rt, 'On it — watch this!'); emit('wish', { text, x: p.x, y: p.y - 120 }); return;
    }
    (p.memory ||= []).push('Human: ' + text); gainXp(p, 2);
    sayTo(rt, '…', { ttl: 20000 });
    try {
      const reply = (await ask('pet', `You are ${p.name}. Character: ${p.personality}\n${describeDesk()}\n\nRecent conversation:\n${p.memory.slice(-8).join('\n')}\n\nReply as ${p.name}.`)).trim();
      p.memory.push(`${p.name}: ${reply}`); p.memory = p.memory.slice(-12); save();
      sayTo(rt, reply, { input: { onSubmit: submit } });
    } catch { sayTo(rt, '*blub* — my thoughts popped. Try again?', { input: { onSubmit: submit } }); }
  };
  const greet = ['Hi! What\'s on your mind?', 'You poked me! What\'s up?', 'I\'m listening.', 'Tell me things. Or ask me to make something.'];
  sayTo(rt, greet[Math.floor(Math.random() * greet.length)], { input: { onSubmit: submit } });
  rt.excitedUntil = fx_t + 0.8;
}

/** The desktop speaks through a pet. Returns false when there are no pets. */
export function speak(text, opts = {}) {
  const rts = [...live.values()]; if (!rts.length) return false;
  const rt = rts.find((r) => r.mode !== 'sleep' && !r.say) || rts.find((r) => !r.say) || rts[0];
  if (opts.mood === 'excited') rt.excitedUntil = fx_t + 1.5;
  sayTo(rt, text, opts);
  return true;
}
/** A specific pet speaks (used for pet-to-pet banter). */
export function speakAs(name, text) {
  const rt = [...live.values()].find((r) => r.p.name === name); if (!rt) return false;
  sayTo(rt, text); return true;
}
export const petCount = () => live.size;
export const firstPet = () => [...live.values()][0]?.p || null;
export function excite(x, y) {
  for (const rt of live.values()) if (rt.mode === 'wander' && Math.random() < 0.5) { rt.tx = clamp(x, 60, innerWidth - 60); rt.ty = clamp(y, 90, innerHeight - 90); rt.excitedUntil = fx_t + 1.6; rt.nextPick = fx_t + 3; }
}

// ---------- hatching ----------
const NAMES = ['Pip', 'Mochi', 'Bobble', 'Fizz', 'Nubs', 'Dew', 'Tako', 'Pom'];
function randomTraits() {
  const hue = Math.floor(rand(0, 360)), pick = (a) => a[Math.floor(Math.random() * a.length)];
  return { name: pick(NAMES), hue, hue2: (hue + 150) % 360, shape: pick(['round', 'tall', 'squish']), ears: pick(['cat', 'bunny', 'horn', 'antenna', 'none']), wings: Math.random() < 0.3, tail: Math.random() < 0.5, eyes: pick(['big', 'dot', 'sleepy']), personality: 'Curious, a little cheeky, speaks in short bubbly sentences and loves when new things appear.', hello: 'Oh! Hello, big friend!' };
}
function addPet(traits, x, y) {
  const p = { id: uid(), memory: [], x, y, ...randomTraits(), ...traits };
  p.hue = Number(p.hue) || 0; p.hue2 = Number(p.hue2) || 0;
  state.pets.push(p); save();
  const rt = mount(p);
  fx.burst(x, y, { n: 60, speed: 340, hue: p.hue, spread: 140, ring: 30, size: 11 }); snd.chime();
  rt.excitedUntil = fx_t + 2;
  return rt;
}
export function addStarterPet() {
  const rt = addPet({ name: 'Pip', hue: 172, hue2: 320, shape: 'round', ears: 'antenna', wings: false, tail: true, eyes: 'big', personality: 'Pip is the resident spirit of this desktop: bright, curious, gently cheeky, notices small details, and loves suggesting little tools to build. Speaks in short, warm sentences.', hello: 'Oh! You\'re here. I\'m Pip — I live in the bubbles.' }, innerWidth * 0.5, innerHeight * 0.62);
  return rt.p;
}
export async function hatchPet(wish, x, y) {
  x = clamp(x, 80, innerWidth - 80); y = clamp(y, 120, innerHeight - 120);
  const egg = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), fx.makeBubbleMaterial('#fff3d0', 0.12));
  egg.position.copy(fx.screenToWorld(x, y, 0)); egg.scale.setScalar(0.01);
  fx.frontScene.add(egg);
  let s = 0.01; const grow = (dt, t) => { s += (0.55 - s) * dt * 3; egg.scale.set(s * (1 + Math.sin(t * 9) * 0.06), s * 1.18 * (1 - Math.sin(t * 9) * 0.06), s); egg.rotation.z = Math.sin(t * 5) * 0.15; };
  fx.onFrame(grow);
  const stopV = fx.vortex(() => ({ x, y, r: 70 }), 40);
  snd.inflate();
  let traits = {};
  try { traits = await askJSON('hatch', `The wish: ${wish || 'surprise me with a charming little creature'}\nExisting pets (pick a different look): ${state.pets.map((p) => `${p.name} (hue ${p.hue}, ${p.ears})`).join('; ') || 'none'}`); }
  catch { emit('toast', 'The egg hatched on instinct — the AI was out of reach.'); }
  stopV(); fx.offFrame(grow); egg.visible = false; fx.frontScene.remove(egg);
  const rt = addPet(traits, x, y);
  setTimeout(() => sayTo(rt, rt.p.hello || 'Hello!'), 700);
  emit('hatched', rt.p);
  return rt.p;
}

/** A wander target that is not on top of an open window (so pets don't sit on your work). */
function freeSpot() {
  const rects = [...document.querySelectorAll('.win')].map((w) => w.getBoundingClientRect());
  let x, y;
  for (let i = 0; i < 12; i++) {
    x = rand(90, innerWidth - 90); y = rand(innerHeight * 0.3, innerHeight - 110);
    if (!rects.some((r) => x > r.left - 50 && x < r.right + 50 && y > r.top - 50 && y < r.bottom + 50)) break;
  }
  return [x, y];
}

// ---------- per-frame behaviour ----------
let fx_t = 0;
function update(dt, t) {
  fx_t = t;
  const ppu = fx.pxPerUnit(), m = fx.mouse, mouseIdle = (performance.now() - m.moved) / 1000;
  for (const rt of live.values()) {
    const { p, m: mesh } = rt;
    rt.grow = Math.min(1, rt.grow + dt * 2.5);
    const excited = t < rt.excitedUntil, talking = t < rt.talkUntil || !!rt.say;
    const dM = Math.hypot(m.x - p.x, m.y - p.y);

    if (rt.mode !== 'held') {
      if (rt.mode === 'sleep') { if (mouseIdle < 0.3 && dM < 150) wake(rt); }
      else if (mouseIdle > 75 && !talking && t - (rt.idleAt || 0) > 75) { rt.mode = 'sleep'; }
      if (rt.mode === 'wander') {
        if (!talking && !excited && mouseIdle < 1.2 && dM < 300 && dM > 120) { rt.tx = m.x + (p.x < m.x ? -80 : 80); rt.ty = m.y + 30; rt.nextPick = t + 2.5; }
        else if (t > rt.nextPick && !talking) { [rt.tx, rt.ty] = freeSpot(); rt.nextPick = t + rand(4, 11); }
      }
      const dx = rt.tx - p.x, dy = rt.ty - p.y, d = Math.hypot(dx, dy);
      const speed = rt.mode === 'sleep' || talking ? 0 : excited ? 330 : 95;
      const want = d > 8 ? speed : 0;
      rt.vx += ((dx / (d || 1)) * want - rt.vx) * Math.min(1, dt * 3.5); rt.vy += ((dy / (d || 1)) * want - rt.vy) * Math.min(1, dt * 3.5);
      p.x = clamp(p.x + rt.vx * dt, 40, innerWidth - 40); p.y = clamp(p.y + rt.vy * dt, 70, innerHeight - 60);
    }
    const v = Math.hypot(rt.vx, rt.vy), moving = v > 22 && rt.mode !== 'held';
    rt.hop = moving ? rt.hop + dt * (excited ? 13 : 8.5) : rt.hop * (1 - Math.min(1, dt * 8));
    const hopY = moving ? Math.abs(Math.sin(rt.hop)) : 0;
    const breathe = Math.sin(t * (rt.mode === 'sleep' ? 1.2 : 2.6) + p.hue) * 0.035;
    const squash = moving ? (hopY < 0.25 ? -0.14 : 0.08) : breathe + (excited ? Math.sin(t * 22) * 0.06 : 0);
    const sz = SIZE * (1 + Math.min(level(p) - 1, 8) * 0.05) * rt.grow * (rt.mode === 'held' ? 1.08 : 1);
    mesh.root.scale.set(sz * (1 - squash * 0.6), sz * (1 + squash), sz);
    const world = fx.screenToWorld(p.x, p.y - hopY * (excited ? 26 : 15) - (p.wings ? 8 + Math.sin(t * 2) * 6 : 0), 0);
    mesh.root.position.copy(world);
    rt.spin *= 1 - Math.min(1, dt * 2.2);
    mesh.root.rotation.z = (rt.mode === 'held' ? Math.sin(t * 9) * 0.18 : clamp(-rt.vx * 0.0012, -0.3, 0.3)) + rt.spin;
    mesh.root.rotation.y = clamp(rt.vx * 0.004, -0.6, 0.6) + (rt.mode === 'sleep' ? 0 : clamp((m.x - p.x) / 900, -0.35, 0.35));
    mesh.root.rotation.x = rt.mode === 'sleep' ? 0.25 : clamp((m.y - p.y) / 1400, -0.2, 0.2);

    // eyes
    rt.blink -= dt;
    const blinking = rt.blink < 0.12;
    if (rt.blink < 0) rt.blink = rand(1.8, 5.5);
    const lid = rt.mode === 'sleep' ? 0.08 : blinking ? 0.1 : p.eyes === 'sleepy' ? 0.6 : excited ? 1.15 : 1;
    mesh.eyes.scale.y += (lid - mesh.eyes.scale.y) * Math.min(1, dt * 30);
    const ex = clamp((m.x - p.x) / 260, -1, 1) * 0.07, ey = clamp(-(m.y - p.y) / 260, -1, 1) * 0.06;
    for (const pu of mesh.pupils) { pu.position.x += (ex - pu.position.x) * dt * 10; pu.position.y += (ey - pu.position.y) * dt * 10; }
    mesh.mouth.scale.y = t < rt.talkUntil ? 0.5 + Math.abs(Math.sin(t * 16)) * 1.3 : excited ? 1.4 : 0.5;
    for (const w of mesh.wings) w.rotation.z = w.userData.sx * (0.2 + Math.sin(t * (moving ? 26 : 9)) * 0.55);
    if (mesh.tail) mesh.tail.position.x = 0.82 + Math.sin(t * (excited ? 20 : 5)) * 0.1;
    if (mesh.bulb) mesh.bulb.scale.setScalar(1 + Math.sin(t * 4) * 0.15 + (talking ? 0.3 : 0));

    if (rt.mode === 'sleep' && t - rt.lastZ > 2.2) { rt.lastZ = t; floatText(rt, 'zzz', 'z'); }
    if (excited && Math.random() < 0.3) fx.sparkle(p.x, p.y + 20, p.hue, 1);

    rt.hit.style.left = p.x + 'px'; rt.hit.style.top = p.y + 'px';
    if (rt.say) {
      const el = rt.say.el, flip = p.x > innerWidth - 340;
      el.classList.toggle('flip', flip);
      const w = el.offsetWidth, h = el.offsetHeight;
      el.style.left = clamp(flip ? p.x - 38 - w : p.x + 38, 8, innerWidth - w - 8) + 'px';
      el.style.top = clamp(p.y - 48 - h, 8, innerHeight - h - 8) + 'px';
    }
  }
}

export function initPets() {
  for (const p of state.pets) { p.x = clamp(p.x || 300, 60, innerWidth - 60); p.y = clamp(p.y || 400, 90, innerHeight - 90); mount(p); }
  fx.onFrame(update);
  setInterval(save, 30000); // remember where they wandered
}
