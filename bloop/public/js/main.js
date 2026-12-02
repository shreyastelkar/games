// Bloop — boot, the prompt box, tooltips, gestures, overlay mode, settings.
import { state, load, save, flushNow, wipe, on, emit, copyText, notify } from './store.js';
import { TOOLS } from './tools.js';
import * as fx from './scene.js';
import * as snd from './sound.js';
import { ask, askJSON } from './ai.js';
import { initApps, addApp, buildApp, openApp, fuseApps } from './apps.js';
import { initPets, hatchPet, addStarterPet, speak, excite } from './pets.js';
import { initMind, addReminder } from './mind.js';
import { BUILTINS } from './builtins.js';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const native = window.bloopNative || null; // present when running as the desktop overlay
const root = document.documentElement;
let summoned = !native;
const leaveSummon = () => { if (native && summoned) native.summon(false); };

// ---------- tooltips: every reply from the desktop is a little message above the prompt box ----------
function tip(text, { actions, ttl, kind } = {}) {
  const el = document.createElement('div');
  el.className = 'tip glass' + (kind ? ' ' + kind : '');
  el.innerHTML = '<span class="txt"></span>';
  const txt = el.querySelector('.txt');
  txt.textContent = text;
  let timer = null;
  const close = () => { clearTimeout(timer); if (!el.isConnected) return; el.classList.add('out'); setTimeout(() => el.remove(), 280); };
  const arm = (ms) => { clearTimeout(timer); timer = setTimeout(close, ms); };
  const acts = document.createElement('div'); acts.className = 'acts';
  const setActions = (list) => {
    acts.innerHTML = '';
    for (const a of list || []) { const b = document.createElement('button'); b.className = 'chip' + (a.go ? ' go' : ''); b.textContent = a.label; b.onclick = () => { close(); a.run(); }; acts.append(b); }
    if (list?.length) el.append(acts); else acts.remove();
  };
  setActions(actions);
  const x = document.createElement('button'); x.className = 'x'; x.textContent = '✕'; x.onclick = close; el.append(x);
  const tips = $('#tips');
  tips.append(el);
  while (tips.children.length > 4) tips.firstElementChild.remove();
  const life = () => ttl ?? (actions?.length ? 16000 : 4200 + txt.textContent.length * 55);
  if (kind !== 'thinking') arm(life());
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  el.addEventListener('pointerleave', () => { if (!el.classList.contains('thinking')) arm(2500); });
  snd.bloop();
  return { el, close, set: (t, o = {}) => { txt.textContent = t; el.classList.remove('thinking'); if (o.kind) el.classList.add(o.kind); setActions(o.actions); ttl = o.ttl; actions = o.actions; arm(life()); } };
}
on('toast', (arg) => (typeof arg === 'string' ? tip(arg) : tip(arg.text, arg)));
on('app-say', ({ app, text }) => { notify(`${app.emoji} ${app.title}`, text); if (!speak(text, { who: `${app.emoji} ${app.title}` })) tip(`${app.emoji} ${text}`); });
on('built', (app) => notify('Bloop', `${app.emoji} ${app.title} is ready on your desktop.`));
on('built', (app) => tip(`${app.emoji} ${app.title} is ready.`, { kind: 'ok', actions: [{ label: 'Show me', go: true, run: () => openApp(app.id) }] }));
on('fuse-offer', ({ a, b }) => tip(`Fuse ${a.emoji} ${a.title} with ${b.emoji} ${b.title} into something new?`, { actions: [{ label: '✦ Fuse them', go: true, run: () => fuseApps(a, b) }, { label: 'No', run() {} }] }));

// ---------- doing things ----------
async function changeMood(text) {
  const t0 = tip('Stirring new colours into the water…', { kind: 'thinking' });
  try {
    const t = await askJSON('theme', `The wish: ${text}\nCurrent mood: ${state.theme.name}`);
    if (![t.c1, t.c2, t.c3].every((c) => /^#[0-9a-f]{6}$/i.test(c))) throw new Error('bad colours');
    state.theme = { name: String(t.name || 'new mood').slice(0, 40), c1: t.c1, c2: t.c2, c3: t.c3 };
    applyTheme(); save(); snd.chime(); emit('themed', state.theme.name);
    fx.burst(innerWidth / 2, innerHeight / 2, { n: 120, speed: 700, hue: Math.random() * 360, spread: 360, ring: 80, size: 12 });
    t0.set(`Mood is now “${state.theme.name}”. ${t.say || ''}${native && !summoned ? ' Summon (⌃⌥B) to see it.' : ''}`, { kind: 'ok' });
  } catch (e) { snd.oops(); t0.set('The colours wouldn\'t mix: ' + e.message, { kind: 'bad' }); }
}
function applyTheme(instant) {
  fx.setTheme(state.theme.c1, state.theme.c2, state.theme.c3, instant);
  $('#mood-name').textContent = state.theme.name;
}

const PET_RE = /^(hatch|adopt)\b|\b(a|an|new|another|me)\b[^.]{0,40}\b(pet|creature|critter|companion|familiar)\b/i;
const THEME_RE = /\b(theme|mood|wallpaper|vibe|colou?rs?|background|aurora)\b/i;
const APPISH_RE = /\b(app|tracker|timer|list|game|tool|calculator|picker|generator|editor|player)\b/i;
/** Direct, no-questions routing (drawn bubbles, suggestion buttons, pets asking). */
function route(text, { rect, x, y, mode } = {}) {
  text = text.trim(); if (!text) return;
  const cx = x ?? (rect ? rect.x + rect.w / 2 : innerWidth / 2), cy = y ?? (rect ? rect.y + rect.h / 2 : innerHeight / 2);
  leaveSummon();
  if (mode === 'pet' || (PET_RE.test(text) && !APPISH_RE.test(text))) return hatchPet(text, cx, cy);
  if (THEME_RE.test(text) && !APPISH_RE.test(text) && text.length < 90) return changeMood(text);
  return buildApp(text, rect || { x: cx - 200, y: cy - 220, w: 400, h: 440 });
}
on('wish', ({ text, x, y }) => route(text, { x, y }));

// ---------- the prompt box: say anything, the desktop decides what to do and answers in a tooltip ----------
const history = [];
async function prompt(text) {
  text = text.trim(); if (!text) return;
  const quick = text.split(/\s+/).length <= 3 && TOOLS.find((t) => t.keys.some((k) => text.toLowerCase().replace(/\b(open|show|a|the|tool|viewer|tester)\b/g, '').trim() === k));
  if (quick) { spawnTool(quick); return tip(`${quick.emoji} ${quick.title} is on your desktop.`, { kind: 'ok' }); }
  const t0 = tip('thinking', { kind: 'thinking' });
  history.push('User: ' + text);
  try {
    const apps = state.apps.filter((a) => !a.building);
    const r = await askJSON('route', `Now: ${new Date().toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}
Apps on the desktop: ${apps.map((a) => a.title).join(', ') || 'none'}
Pets: ${state.pets.map((p) => p.name).join(', ') || 'none'}
Mood: ${state.theme.name}
Recent exchange:
${history.slice(-6).join('\n')}

The user typed: ${text}`);
    const reply = String(r.reply || '').trim();
    history.push('Desktop: ' + reply); if (history.length > 12) history.splice(0, 2);
    const act = r.action;
    if (act === 'build') { t0.set(reply || 'Blowing that into a bubble…'); leaveSummon(); buildApp(String(r.wish || text)); }
    else if (act === 'pet') { t0.set(reply || 'An egg is forming…'); leaveSummon(); hatchPet(String(r.wish || text), innerWidth / 2, innerHeight * 0.55); }
    else if (act === 'mood') { t0.close(); changeMood(String(r.wish || text)); }
    else if (act === 'remind' && Number(r.minutes) > 0) { addReminder(Number(r.minutes), String(r.text || text)); t0.set(reply || `I'll nudge you in ${r.minutes} min.`, { kind: 'ok' }); }
    else if (act === 'open') {
      const app = apps.find((a) => a.title.toLowerCase() === String(r.title || '').toLowerCase()) || apps.find((a) => a.title.toLowerCase().includes(String(r.title || '').toLowerCase()));
      if (app) { openApp(app.id); t0.set(reply || `Opening ${app.title}.`, { kind: 'ok' }); } else t0.set(`I couldn't find an app called “${r.title}”.`, { kind: 'bad' });
    }
    else t0.set(reply || 'Hm, I have nothing to say to that.', { actions: r.offer?.wish ? [{ label: '✦ ' + (r.offer.label || 'Build it'), go: true, run: () => route(String(r.offer.wish)) }] : undefined });
  } catch (e) {
    t0.set('My thoughts popped (' + e.message.slice(0, 80) + '). Building it directly instead.', { kind: 'bad' });
    route(text);
  }
}
function initPrompt() {
  const form = $('#prompt'), input = $('#prompt-input');
  form.addEventListener('submit', (e) => { e.preventDefault(); const v = input.value; input.value = ''; prompt(v); });
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { input.blur(); leaveSummon(); } });
  const stop = $('#btn-stop');
  stop.onclick = () => {
    if (stop.dataset.armed) { snd.deflate(); return setTimeout(() => native?.quit(), 250); }
    stop.dataset.armed = 1; stop.classList.add('armed');
    const t = tip('Click ⏻ again to turn Bloop off. It comes back at your next login.', { ttl: 5000 });
    setTimeout(() => { delete stop.dataset.armed; stop.classList.remove('armed'); t.close(); }, 5000);
  };
}

// ---------- the creation palette: select a region with the mouse, then choose what appears there ----------
function spawnTool(tool, rect) {
  leaveSummon();
  const have = state.apps.find((a) => a.tool === tool.tool && a.trusted === !!tool.sys);
  if (have) { if (rect) Object.assign(have, { x: rect.x, y: rect.y }); return openApp(have.id); }
  const w = Math.max(rect?.w || 0, 360) || tool.w, h = Math.max(rect?.h || 0, 320) || tool.h;
  const r = rect ? { x: clamp(rect.x, 8, innerWidth - w - 8), y: clamp(rect.y, 8, innerHeight - h - 8), w, h } : null;
  addApp(tool, r, true);
}

/** Look at the pixels under the selection (desktop overlay only) and explain, copy the text, or build from them. */
async function lookAt(rect, mode, extra) {
  const t0 = tip('Looking at what you selected', { kind: 'thinking' });
  const cap = await native.capture({ x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) });
  leaveSummon();
  if (cap.error) return t0.set(cap.error === 'permission' ? 'I need Screen Recording permission to see your screen. I opened System Settings → Privacy & Security → Screen Recording: switch on “Electron”, then turn Bloop off (⏻) and start it again.' : 'I could not capture that region.', { kind: 'bad', ttl: 40000 });
  if (mode === 'build') {
    t0.set('Building something from what I see…');
    return buildApp(extra || 'From my screen', rect, { image: cap.image, extra: `\n\nThe user selected a region of their screen (the image). Build the most useful interactive app from what you see there: for data or a table, an explorer with that data embedded (sortable, filterable); for an error or log, a debugging checklist with the actual details filled in; for a UI, a working version of it; for a diagram or formula, an interactive model of it.${extra ? ` The user also says: ${extra}` : ''}` });
  }
  try {
    const text = (await ask(mode === 'ocr' ? 'ocr' : 'see', extra ? `The user asks: ${extra}` : 'Explain what this is.', { image: cap.image, onDelta: (_, full) => { if (mode === 'see' && full.trim()) t0.set(full, { ttl: 90000 }); } })).trim();
    if (mode === 'ocr') { copyText(text); t0.set(`Copied ${text.split('\n').length} line${text.includes('\n') ? 's' : ''} of text to your clipboard: “${text.slice(0, 70)}${text.length > 70 ? '…' : ''}”`, { kind: 'ok' }); }
    else t0.set(text, { ttl: 90000, actions: [{ label: 'Copy', run: () => copyText(text) }, { label: '✦ Build a tool for this', go: true, run: () => buildApp(`an interactive tool that helps with this: ${text.slice(0, 400)}`, rect) }] });
  } catch (e) { t0.set('I could not make sense of that: ' + e.message.slice(0, 120), { kind: 'bad' }); }
}

let wishEl = null;
function closeWish() { wishEl?.remove(); wishEl = null; const r = $('#conjure-ring'); if (r) r.hidden = true; }
function openWish({ rect, x, y, mode } = {}) {
  closeWish();
  if (!rect && mode !== 'pet') { const cx = x ?? innerWidth / 2, cy = y ?? innerHeight * 0.45; rect = { x: clamp(cx - 220, 8, innerWidth - 448), y: clamp(cy - 240, 8, innerHeight - 488), w: 440, h: 480 }; }
  const el = wishEl = document.createElement('div');
  el.className = 'wish glass' + (mode === 'pet' ? '' : ' palette');
  if (mode === 'pet') el.innerHTML = '<div class="q">Describe the creature to hatch</div><input placeholder="a grumpy purple cat-bat who loves jazz…">';
  else el.innerHTML = `<div class="q">${Math.round(rect.w)} × ${Math.round(rect.h)} selected — what should appear here?</div>
    <input placeholder="Describe anything: a latency calculator, a kanban board, a color picker…">
    ${native ? '<div class="sec">From what is under the selection</div><div class="chips see"><button class="chip" data-see="see">🔍 Explain it</button><button class="chip" data-see="ocr">📋 Copy its text</button><button class="chip" data-see="build">🧩 Build an app from it</button></div>' : ''}
    <div class="sec">Instant engineering tools</div><div class="tools"></div>`;
  document.body.append(el);
  const input = el.querySelector('input');
  const go = (text) => { closeWish(); snd.bloop(); route(text, { rect, x, y, mode }); };
  if (mode !== 'pet') {
    for (const t of TOOLS) {
      const b = document.createElement('button'); b.className = 'tool'; b.style.setProperty('--h', t.hue);
      b.innerHTML = `<b>${t.emoji} ${t.title}</b><small>${t.blurb}</small>`;
      b.onclick = () => { closeWish(); snd.bloop(); spawnTool(t, rect); };
      el.querySelector('.tools').append(b);
    }
    for (const c of el.querySelectorAll('[data-see]')) c.onclick = () => { const extra = input.value.trim(); closeWish(); lookAt(rect, c.dataset.see, extra); };
  }
  const w = el.offsetWidth, h = el.offsetHeight;
  const cx = rect ? rect.x + rect.w / 2 : x ?? innerWidth / 2;
  // sit beside/below the selection when there is room, so what you selected stays visible
  let top = rect ? rect.y + rect.h + 14 : (y ?? innerHeight * 0.42) - h / 2;
  if (rect && top + h > innerHeight - 70) top = rect.y - h - 14 > 50 ? rect.y - h - 14 : rect.y + rect.h / 2 - h / 2;
  el.style.left = clamp(cx - w / 2, 10, innerWidth - w - 10) + 'px';
  el.style.top = clamp(top, 10, innerHeight - h - 70) + 'px';
  if (rect && mode !== 'pet') { const ring = $('#conjure-ring'); ring.hidden = false; Object.assign(ring.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' }); $('#ring-size').textContent = ''; }
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && input.value.trim()) go(input.value); if (e.key === 'Escape') closeWish(); });
  setTimeout(() => input.focus(), 30);
  snd.bloop();
}
addEventListener('pointerdown', (e) => { if (wishEl && !wishEl.contains(e.target)) closeWish(); if (!e.target.closest('#settings,#btn-settings')) $('#settings').hidden = true; }, true);

// ---------- drawing on empty space (always in a browser tab; while summoned on the real desktop) ----------
function initGestures() {
  const back = $('#back'), ring = $('#conjure-ring');
  let g = null;
  back.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    g = { sx: e.clientX, sy: e.clientY, drawing: false };
    back.setPointerCapture(e.pointerId);
  });
  back.addEventListener('pointermove', (e) => {
    if (!g) return;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.drawing && Math.hypot(dx, dy) > 14) { g.drawing = true; ring.hidden = false; document.body.classList.add('dragging'); }
    if (g.drawing) {
      g.rect = { x: Math.min(g.sx, e.clientX), y: Math.min(g.sy, e.clientY), w: Math.abs(dx), h: Math.abs(dy) };
      Object.assign(ring.style, { left: g.rect.x + 'px', top: g.rect.y + 'px', width: g.rect.w + 'px', height: g.rect.h + 'px' });
      $('#ring-size').textContent = `${Math.round(g.rect.w)} × ${Math.round(g.rect.h)}`;
      fx.sparkle(e.clientX, e.clientY, 180 + (performance.now() / 12) % 160, 1);
    }
  });
  const up = (e) => {
    if (!g) return;
    const { drawing, rect } = g; g = null;
    ring.hidden = true; document.body.classList.remove('dragging');
    if (drawing) {
      if (rect && rect.w > 40 && rect.h > 30) openWish({ rect });
      return;
    }
    const hit = fx.popAt(e.clientX, e.clientY);
    if (hit) { state.stats.pops++; snd.pop(clamp(hit.r / 90, 0, 1)); excite(hit.x, hit.y); emit('pop'); save(); }
    else fx.sparkle(e.clientX, e.clientY, 200, 5);
  };
  back.addEventListener('pointerup', up); back.addEventListener('pointercancel', up);
  back.addEventListener('dblclick', (e) => openWish({ x: e.clientX, y: e.clientY }));
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (wishEl) closeWish(); else leaveSummon(); return; }
    if (e.target.closest?.('input,textarea')) return;
    if (e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); $('#prompt-input').focus(); }
  });
  $('#btn-hatch').onclick = () => openWish({ mode: 'pet' });
}

// ---------- living on the real desktop: click-through except where there is something to touch ----------
function initOverlay() {
  root.classList.add('overlay');
  fx.setVeil(0, true); fx.look.bubbleAlpha = 0.85;
  let ignoring = true;
  const probe = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const win = el?.closest?.('.win');
    for (const w of document.querySelectorAll('.win.hot')) if (w !== win) w.classList.remove('hot');
    win?.classList.add('hot'); // lifts the shield over its iframe so the app gets the mouse
    const touchable = summoned || document.body.classList.contains('dragging') || !!(el && el !== root && el !== document.body);
    if (touchable === ignoring) { ignoring = !touchable; native.setIgnore(ignoring); }
  };
  addEventListener('mousemove', probe, { passive: true });
  native.onSummon((v) => {
    summoned = v;
    root.classList.toggle('summon', v);
    fx.setVeil(v ? 0.28 : 0); fx.look.bubbleAlpha = v ? 1 : 0.85;
    if (v) { snd.inflate(); setTimeout(() => $('#prompt-input').focus(), 60); }
    else { closeWish(); $('#settings').hidden = true; document.activeElement?.blur?.(); ignoring = true; } // the shell just went click-through; the next mouse move re-probes
  });
  native.onCommand((c) => {
    if (c === 'hatch') openWish({ mode: 'pet' });
    if (c === 'settings') $('#settings').hidden = false;
    if (c === 'wish') $('#prompt-input').focus();
  });
  native.onContext((ctx) => emit('context', ctx));
}

// ---------- HUD + settings ----------
function initHud() {
  const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  tick(); setInterval(tick, 10000);
  const sb = $('#btn-sound');
  const paintSound = () => { snd.sound.on = state.settings.sound; sb.classList.toggle('off', !state.settings.sound); sb.textContent = state.settings.sound ? '🔔' : '🔕'; };
  sb.onclick = () => { state.settings.sound = !state.settings.sound; paintSound(); save(); snd.bloop(); };
  paintSound();
  $('#btn-settings').onclick = () => { $('#settings').hidden = !$('#settings').hidden; };
  for (const seg of document.querySelectorAll('.seg')) {
    const key = seg.dataset.key;
    const paint = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(state.settings[key]) === b.dataset.v));
    seg.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      state.settings[key] = key === 'model' ? b.dataset.v : Number(b.dataset.v);
      if (key === 'density') fx.setDensity(state.settings.density);
      if (key === 'voice' && !state.settings.voice) window.speechSynthesis?.cancel();
      paint(); save(); snd.bloop();
    };
    paint();
  }
  $('#btn-reset').onclick = () => { if ($('#btn-reset').dataset.armed) return wipe(); $('#btn-reset').dataset.armed = 1; $('#btn-reset').textContent = 'Really? Click again to pop it all'; };
  if (!native) for (const el of document.querySelectorAll('.native-only')) el.hidden = true;
}

// ---------- boot ----------
(async function boot() {
  try { await load(); } catch (e) {
    // Do not start on defaults: the next save would replace the user's apps, pets and notes.
    const el = document.createElement('div');
    el.className = 'glass'; el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:12px 18px;border-radius:16px;font-size:13px;z-index:99';
    el.textContent = 'Bloop could not read its saved desktop, so it did not start (nothing was overwritten). Restart Bloop to try again.';
    document.body.append(el);
    return;
  }
  const firstRun = !state.seeded;
  if (native && ![0, 6, 18, 48].includes(state.settings.density)) state.settings.density = 6;
  fx.init();
  applyTheme(true);
  if (native) initOverlay();
  fx.setDensity(state.settings.density);
  if (firstRun) {
    state.seeded = true;
    BUILTINS.forEach((b, i) => addApp({ ...b, ox: 110 + i * 120, oy: 150 }, null, false));
  }
  initApps();
  initPets();
  if (firstRun) addStarterPet();
  initHud();
  initPrompt();
  initGestures();
  initMind({ native: !!native });
  save();
  fetch('/api/health').then((r) => r.json()).then((h) => { if (!h.ai) tip('AI is offline: the `claude` CLI was not found. Bubbles and pets still work.', { kind: 'bad' }); }).catch(() => {});
  window.bloop = { state, fx, route, prompt, tip, spawnTool, TOOLS };
  window.bloopFlush = flushNow; // the desktop shell awaits this before quitting // for tinkering in the console
})();
