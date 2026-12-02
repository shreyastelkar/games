// Apps live as floating orbs; clicking one inflates it into a glass window.
// New apps are blown into existence by the AI (build) and can be reshaped (remix).
import { state, save, emit, uid, esc, copyText } from './store.js';
import { ask, parseApp } from './ai.js';
import * as fx from './scene.js';
import * as snd from './sound.js';

const orbsEl = document.getElementById('orbs'), winsEl = document.getElementById('wins');
const wins = new Map(); // app.id -> { el, iframe }
let zTop = 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const byId = (id) => state.apps.find((a) => a.id === id);

// ---------- the sandboxed document ----------
function frameDoc(app) {
  // Generated code gets no network at all: it can read its own saved data, so it must not be able to send it anywhere.
  const sdk = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<script>(()=>{const pend={};let n=0;
const call=(op,args)=>new Promise(r=>{const id=++n;pend[id]=r;parent.postMessage({bloop:1,op,args,id},'*')});
addEventListener('message',e=>{const d=e.data;if(d&&d.bloopReply&&pend[d.id]){pend[d.id](d.value);delete pend[d.id]}});
window.bubble={save:(k,v)=>call('save',[k,v]),load:k=>call('load',[k]),say:t=>call('say',[t]),notify:t=>call('say',[t]),sys:n=>call('sys',[n]),copy:t=>call('copy',[t]),setTitle:t=>call('title',[t]),pop:()=>call('pop',[])};
addEventListener('pointerdown',()=>call('focus',[]),true);
})();<\/script>
<style>:root{--ink:#eef4ff;--dim:rgba(238,244,255,.6);--soft:rgba(255,255,255,.1);--line:rgba(255,255,255,.18);--accent:hsl(${app.hue} 95% 72%);--accent2:hsl(${(app.hue + 70) % 360} 95% 74%);color-scheme:dark}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:transparent;color:var(--ink);font-family:ui-rounded,"SF Pro Rounded",system-ui,sans-serif;overflow-x:hidden}
::-webkit-scrollbar{width:8px}::-webkit-scrollbar-thumb{background:rgba(255,255,255,.2);border-radius:8px}</style>`;
  // The policy and SDK go in a trusted prefix, before any generated markup, so the document cannot hide them
  // (for example inside a comment) or run anything ahead of them.
  return '<!doctype html>' + sdk + app.html;
}

addEventListener('message', async (e) => {
  const d = e.data;
  if (!d || !d.bloop) return;
  let app = null;
  for (const [id, w] of wins) if (w.iframe && w.iframe.contentWindow === e.source) app = byId(id);
  if (!app) return;
  let value = null;
  const [a, b] = d.args || [];
  if (d.op === 'save') {
    // Store only what survives JSON (and is not huge): one app's odd value must not break saving for the whole desktop.
    // Each app gets a 3 MB budget across all its keys, so the whole desktop always fits in one state write.
    try {
      const j = JSON.stringify(b), key = String(a).slice(0, 200); if (j === undefined) throw 0;
      const others = Object.entries(app.data ||= {}).reduce((n, [k, v]) => n + (k === key ? 0 : k.length + JSON.stringify(v).length), 0);
      if (others + key.length + j.length > 3e6) throw 0;
      app.data[key] = JSON.parse(j); save(); value = true;
    }
    catch { value = false; }
  }
  else if (d.op === 'load') value = app.data?.[String(a).slice(0, 200)] ?? null;
  else if (d.op === 'say') emit('app-say', { app, text: String(a).slice(0, 240) });
  else if (d.op === 'title') { app.title = String(a).slice(0, 60); wins.get(app.id).el.querySelector('.t').textContent = app.title; renderOrb(app); save(); }
  else if (d.op === 'pop') { const r = rectOf(app); fx.burst(r.x + r.w / 2, r.y + r.h / 2, { n: 60, speed: 320, hue: app.hue, spread: 160, ring: Math.min(r.w, r.h) / 2 }); snd.chime(); }
  else if (d.op === 'focus') focus(app);
  else if (d.op === 'copy') copyText(String(a).slice(0, 500000));
  else if (d.op === 'sys' && app.trusted) { try { value = await (await fetch('/api/sys/' + encodeURIComponent(String(a)))).json(); } catch { value = null; } }
  e.source.postMessage({ bloopReply: 1, id: d.id, value }, '*');
});

const rectOf = (app) => ({ x: app.x, y: app.y, w: app.w, h: app.h });

// ---------- orbs ----------
function renderOrb(app) {
  let el = orbsEl.querySelector(`[data-id="${app.id}"]`);
  if (!el) {
    el = document.createElement('div');
    el.className = 'orb'; el.dataset.id = app.id;
    el.style.setProperty('--d', (-Math.random() * 6).toFixed(2) + 's');
    el.innerHTML = '<span class="emoji"></span><span class="name"></span>';
    orbsEl.append(el);
    drag(el, {
      start: () => ({ x: app.ox, y: app.oy }),
      move: (x, y) => { app.ox = clamp(x, 40, innerWidth - 40); app.oy = clamp(y, 70, innerHeight - 70); place(); fx.sparkle(app.ox, app.oy, app.hue, 1); },
      end: (moved) => {
        if (!moved) return openApp(app.id);
        save();
        const other = state.apps.find((b) => b !== app && !b.building && Math.hypot(b.ox - app.ox, b.oy - app.oy) < 62);
        if (other) { app.ox += 96; place(); emit('fuse-offer', { a: app, b: other }); }
      },
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); removeApp(app.id); });
  }
  const place = () => { el.style.left = app.ox + 'px'; el.style.top = app.oy + 'px'; };
  el.style.setProperty('--h', app.hue);
  el.querySelector('.emoji').textContent = app.emoji;
  el.querySelector('.name').textContent = app.title;
  el.title = app.title + ' — click to open, right-click to pop forever';
  el.classList.toggle('open', !!app.open);
  place();
}

// ---------- windows ----------
function focus(app) {
  const w = wins.get(app.id); if (!w) return;
  w.el.style.zIndex = ++zTop;
  for (const [, o] of wins) o.el.classList.toggle('focus', o === w);
}

function mountWindow(app) {
  const el = document.createElement('div');
  el.className = 'win glass'; el.dataset.id = app.id;
  el.style.setProperty('--h', app.hue);
  el.innerHTML = `<div class="bar"><span class="e">${esc(app.emoji)}</span><span class="t">${esc(app.title)}</span>
    <button class="b-remix" title="Reshape this app with words">✨</button><button class="b-min" title="Shrink back into a bubble">–</button><button class="b-pop" title="Pop forever">✕</button></div>
    <div class="body"></div><div class="grip"></div>`;
  winsEl.append(el);
  const w = { el, iframe: null };
  wins.set(app.id, w);
  const layout = () => {
    app.w = clamp(app.w, 240, innerWidth - 16); app.h = clamp(app.h, 180, innerHeight - 16);
    app.x = clamp(app.x, 8 - app.w + 80, innerWidth - 80); app.y = clamp(app.y, 8, innerHeight - 60);
    Object.assign(el.style, { left: app.x + 'px', top: app.y + 'px', width: app.w + 'px', height: app.h + 'px' });
  };
  w.layout = layout; layout();
  el.addEventListener('pointerdown', () => focus(app), true);
  drag(el.querySelector('.bar'), { start: () => ({ x: app.x, y: app.y }), move: (x, y) => { app.x = x; app.y = y; layout(); }, end: (m) => m && save(), ignore: 'button,input' });
  drag(el.querySelector('.grip'), { start: () => ({ x: app.w, y: app.h }), move: (x, y) => { app.w = x; app.h = y; layout(); }, end: (m) => m && save() });
  el.querySelector('.b-min').onclick = () => closeApp(app.id);
  const popBtn = el.querySelector('.b-pop');
  popBtn.onclick = () => {
    if (popBtn.dataset.armed) return removeApp(app.id);
    popBtn.dataset.armed = 1; popBtn.textContent = '💥'; popBtn.title = 'Click again to pop forever';
    setTimeout(() => { delete popBtn.dataset.armed; popBtn.textContent = '✕'; }, 2200);
  };
  el.querySelector('.b-remix').onclick = () => toggleRemix(app);
  focus(app);
  return w;
}

function mountFrame(app) {
  const w = wins.get(app.id); if (!w) return;
  const body = w.el.querySelector('.body');
  body.innerHTML = '';
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-scripts allow-forms allow-pointer-lock');
  f.srcdoc = frameDoc(app);
  body.append(f); w.iframe = f;
  w.el.style.setProperty('--h', app.hue);
  w.el.querySelector('.e').textContent = app.emoji;
  w.el.querySelector('.t').textContent = app.title;
}

export function openApp(id) {
  const app = byId(id); if (!app) return;
  const have = wins.get(id);
  if (have && !have.min) return focus(app);
  app.open = true;
  if (have) { // minimised: the same iframe has been running in the background the whole time
    clearTimeout(have.hideTimer); have.min = false;
    have.el.style.display = ''; have.el.classList.remove('closing');
    have.el.style.animation = 'none'; void have.el.offsetWidth; have.el.style.animation = '';
    have.layout(); focus(app);
  } else { mountWindow(app); mountFrame(app); }
  renderOrb(app);
  snd.inflate(); fx.burst(app.x + app.w / 2, app.y + app.h / 2, { n: 18, speed: 240, hue: app.hue, ring: 40 });
  emit('opened', app); save();
}

/** Minimise to an orb. The iframe stays alive (hidden) so timers keep running and pending saves land. */
export function closeApp(id, silent) {
  const app = byId(id), w = wins.get(id); if (!w || w.min) return;
  w.min = true;
  w.el.classList.add('closing'); w.el.classList.remove('focus', 'hot');
  w.hideTimer = setTimeout(() => { w.el.style.display = 'none'; }, 300);
  if (app) { app.open = false; renderOrb(app); if (!silent) snd.deflate(); save(); }
}

export function removeApp(id) {
  const app = byId(id); if (!app) return;
  app.abort?.abort?.();
  const w = wins.get(id);
  const shown = w && !w.min;
  const cx = shown ? app.x + app.w / 2 : app.ox, cy = shown ? app.y + app.h / 2 : app.oy;
  fx.burst(cx, cy, { n: 70, speed: 380, hue: app.hue, spread: 200, ring: shown ? Math.min(app.w, app.h) / 3 : 36, size: 12 });
  snd.pop(0.9);
  if (w) { wins.delete(id); clearTimeout(w.hideTimer); w.el.classList.add('closing'); setTimeout(() => w.el.remove(), 300); }
  const orb = orbsEl.querySelector(`[data-id="${id}"]`);
  if (orb) { orb.classList.add('popping'); setTimeout(() => orb.remove(), 300); }
  state.apps = state.apps.filter((a) => a.id !== id);
  emit('removed', app); save();
}

function freeOrbSpot(x, y) {
  for (let i = 0; i < 30; i++) {
    if (!state.apps.some((a) => Math.hypot(a.ox - x, a.oy - y) < 110)) break;
    x = clamp(x + (Math.random() - 0.5) * 260, 70, innerWidth - 70); y = clamp(y + (Math.random() - 0.5) * 260, 110, innerHeight - 130);
  }
  return { ox: x, oy: y };
}

export function addApp(meta, rect, open = true) {
  const w = rect?.w || meta.w || 380, h = rect?.h || meta.h || 420;
  const x = rect ? rect.x : (innerWidth - w) / 2, y = rect ? rect.y : (innerHeight - h) / 2;
  const app = { id: uid(), data: {}, open: false, x, y, w, h, ...freeOrbSpot(meta.ox ?? x + w / 2, meta.oy ?? y + h / 2), title: meta.title, emoji: meta.emoji, hue: meta.hue, html: meta.html, wish: meta.wish || '', tool: meta.tool, trusted: !!meta.sys };
  state.apps.push(app);
  renderOrb(app);
  if (open) openApp(app.id);
  save();
  return app;
}

// ---------- AI: build & remix ----------
const GEST_LINES = ['dipping the wand…', 'catching the light…', 'blowing gently…', 'stretching the film…', 'adding the shimmer…', 'almost round…'];
function showGest(app, label) {
  const w = wins.get(app.id), body = w.el.querySelector('.body');
  const g = document.createElement('div');
  g.className = 'gest';
  g.innerHTML = `<pre></pre><div class="core"><div class="blob"></div><div class="msg"></div><div class="sub"></div></div>`;
  body.append(g);
  g.querySelector('.msg').textContent = label;
  let i = 0;
  const sub = g.querySelector('.sub');
  sub.textContent = GEST_LINES[0];
  const iv = setInterval(() => { sub.textContent = GEST_LINES[++i % GEST_LINES.length]; }, 2600);
  const stopVortex = fx.vortex(() => ({ x: app.x + app.w / 2, y: app.y + app.h / 2 + 10, r: Math.min(app.w, app.h) * 0.42 }), app.hue);
  return {
    code: (full) => { g.querySelector('pre').textContent = full.slice(-1400); },
    done: () => { clearInterval(iv); stopVortex(); g.remove(); },
    fail: (msg, retry) => {
      clearInterval(iv); stopVortex(); snd.oops();
      g.querySelector('.core').innerHTML = `<div class="msg">The bubble burst before it formed.</div><div class="sub">${esc(msg).slice(0, 200)}</div><div style="margin-top:12px;display:flex;gap:8px;justify-content:center"><button class="pill b-retry">Try again</button><button class="pill b-drop">Let it go</button></div>`;
      g.querySelector('.b-retry').onclick = () => { g.remove(); retry(); };
      g.querySelector('.b-drop').onclick = () => { if (app.building) removeApp(app.id); else g.remove(); };
    },
  };
}

async function generate(app, kind, prompt, label, image) {
  if (app.generating) return; // one build/reshape at a time per app, so an older result can never land on top of a newer one
  app.generating = true;
  try { return await generateOnce(app, kind, prompt, label, image); } finally { app.generating = false; }
}
async function generateOnce(app, kind, prompt, label, image) {
  const gest = showGest(app, label);
  app.abort = new AbortController();
  try {
    const text = await ask(kind, prompt, { model: state.settings.model, image, signal: app.abort.signal, onDelta: (_, full) => gest.code(full) });
    const parsed = parseApp(text);
    if (!byId(app.id)) return gest.done();
    app.prevHtml = app.building ? null : app.html;
    app.prevTrusted = !!app.trusted; // trust belongs to the exact HTML it was granted for
    app.prevTool = app.tool; // a reshaped tool is no longer "the" built-in, so picking that tool again makes a fresh one
    Object.assign(app, { title: parsed.title, emoji: parsed.emoji, hue: parsed.hue, html: parsed.html, building: false, trusted: false, tool: null });
    gest.done();
    mountFrame(app); renderOrb(app);
    snd.chime();
    fx.burst(app.x + app.w / 2, app.y + app.h / 2, { n: 80, speed: 420, hue: app.hue, spread: 180, ring: Math.min(app.w, app.h) / 2.4, size: 11 });
    save();
    return true;
  } catch (e) {
    if (e.name === 'AbortError' || !byId(app.id)) return gest.done(); // cancelled: still stop the vortex and ticker
    gest.fail(e.message, () => setTimeout(() => generate(app, kind, prompt, label, image)));
  }
}

export async function buildApp(wish, rect, opts = '') {
  const { extra = '', image } = typeof opts === 'string' ? { extra: opts } : opts;
  const w = clamp(rect?.w || 400, 300, innerWidth - 40), h = clamp(rect?.h || 440, 260, innerHeight - 90);
  const x = clamp(rect ? rect.x : (innerWidth - w) / 2, 10, innerWidth - w - 10), y = clamp(rect ? rect.y : (innerHeight - h) / 2, 56, innerHeight - h - 10);
  const hue = Math.floor(Math.random() * 360);
  const app = { id: uid(), data: {}, open: true, building: true, x, y, w, h, ...freeOrbSpot(x + w / 2, y + h / 2), title: wish.length > 34 ? wish.slice(0, 32) + '…' : wish, emoji: '🫧', hue, html: '', wish };
  state.apps.push(app);
  mountWindow(app); renderOrb(app); snd.inflate();
  const ok = await generate(app, 'build', `The wish: ${wish}\n\nThe window will open at ${Math.round(w)}x${Math.round(h)}px (the user can resize it).${extra}`, image ? 'Building from what I see…' : extra ? 'Fusing two bubbles…' : 'Blowing your bubble…', image);
  if (ok) { state.stats.built++; emit('built', app); save(); }
  return app;
}

function toggleRemix(app) {
  const w = wins.get(app.id); if (!w || app.building || app.generating) return;
  const old = w.el.querySelector('.remix');
  if (old) return old.remove();
  const row = document.createElement('div');
  row.className = 'remix';
  row.innerHTML = `<input placeholder="Reshape it: “make it pink”, “add a streak counter”…">${app.prevHtml ? '<button class="pill b-undo" title="Undo last reshape">↩︎</button>' : ''}`;
  w.el.querySelector('.bar').after(row);
  const input = row.querySelector('input');
  input.focus();
  input.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') row.remove();
    if (e.key !== 'Enter' || !input.value.trim()) return;
    const change = input.value.trim();
    row.remove();
    const ok = await generate(app, 'remix', `Change request: ${change}\n\nCurrent app (title "${app.title}", emoji ${app.emoji}, hue ${app.hue}):\n${app.html}`, 'Reshaping…');
    if (ok) emit('remixed', { app, change });
  });
  row.querySelector('.b-undo')?.addEventListener('click', () => {
    [app.html, app.prevHtml] = [app.prevHtml, app.html];
    [app.trusted, app.prevTrusted] = [!!app.prevTrusted, !!app.trusted];
    [app.tool, app.prevTool] = [app.prevTool || null, app.tool || null];
    row.remove(); mountFrame(app); snd.bloop(); save();
  });
}

/** Drop one orb on another: the AI invents a new app that combines both. The originals stay. */
export function fuseApps(a, b) {
  const cut = (h) => h.length > 14000 ? h.slice(0, 14000) + '\n<!-- truncated -->' : h;
  return buildApp(`${a.title} + ${b.title}, fused`, { x: (a.ox + b.ox) / 2 - 220, y: Math.min(a.oy, b.oy) + 70, w: 440, h: 480 },
    `\n\nYou are FUSING two existing apps into one new app.\n\n=== App A: "${a.title}" ===\n${cut(a.html)}\n\n=== App B: "${b.title}" ===\n${cut(b.html)}`);
}

// ---------- shared pointer-drag helper ----------
export function drag(el, { start, move, end, ignore }) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (ignore && e.target.closest(ignore))) return;
    const o = start(), sx = e.clientX, sy = e.clientY;
    let moved = false;
    el.setPointerCapture(e.pointerId);
    document.body.classList.add('dragging');
    const mv = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      moved = true; move(o.x + ev.clientX - sx, o.y + ev.clientY - sy, ev);
    };
    const up = (ev) => {
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      document.body.classList.remove('dragging');
      end?.(moved, ev);
    };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
}

export function initApps() {
  for (const app of state.apps) { app.building = false; app.generating = false; renderOrb(app); }
  for (const app of state.apps.filter((a) => a.open)) { app.open = false; openApp(app.id); }
  addEventListener('resize', () => { for (const [, w] of wins) w.layout(); });
}
export const openCount = () => [...wins.values()].filter((w) => !w.min).length;
