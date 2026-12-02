// Desktop state, persistence, and a tiny event bus.
export const state = {
  rev: 0,
  apps: [], pets: [],
  theme: { name: 'lagoon dusk', c1: '#0d1036', c2: '#1b6b97', c3: '#e889cf' },
  settings: { chatty: 1, model: 'sonnet', density: 48, sound: true, voice: 0, aware: 1 },
  reminders: [],
  stats: { pops: 0, built: 0, visits: 0 },
  seeded: false,
};

const SID = Math.random().toString(36).slice(2) + Date.now().toString(36); // identifies this window's writes
let failures = 0;
let timer = null, loaded = false, saving = false, dirty = false, pendingSince = 0;
// Never save until the saved state was actually read (a failed read must not overwrite it), and never
// on top of a revision this session did not load (another window changed the desktop).
export function save() {
  if (!loaded) return;
  // debounce, but never postpone a write more than 2s (an app saving every 100ms must not starve persistence)
  pendingSince ||= Date.now();
  clearTimeout(timer);
  timer = setTimeout(flush, Math.max(0, Math.min(400, pendingSince + 2000 - Date.now())));
}
async function flush() {
  if (!loaded) return;
  if (saving) { dirty = true; return; }
  saving = true; dirty = false; pendingSince = 0;
  try {
    const snapshot = { ...state, writer: SID, apps: state.apps.filter((a) => !a.building).map(({ abort, generating, ...a }) => a) };
    const body = JSON.stringify(snapshot);
    const res = await fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: new Blob([body]).size < 60000 }); // keepalive is capped at 64 KiB of bytes, not characters
    if (res.status === 409) {
      loaded = false; // stale session: stop writing for good
      emit('toast', { text: 'This desktop was changed in another Bloop window, so this one has stopped saving. Reload it to pick up the latest.', kind: 'bad', ttl: 600000 });
    } else if (res.ok) { state.rev = (await res.json()).rev; failures = 0; }
    else throw new Error('save failed: ' + res.status);
  } catch {
    // the next save retries; if it keeps failing, say so instead of losing work silently
    if (++failures === 3) emit('toast', { text: 'Bloop cannot save your desktop right now. Recent changes may be lost if you quit.', kind: 'bad', ttl: 30000 });
    if (failures < 20) { dirty = true; await new Promise((r) => setTimeout(r, 1500)); }
  }
  saving = false;
  if (dirty) save();
}
/** Write any pending changes now (used before quitting, so the last edits are not lost in the debounce). */
export async function flushNow() {
  clearTimeout(timer);
  for (let i = 0; saving && i < 60; i++) await new Promise((r) => setTimeout(r, 50));
  await flush();
}
addEventListener('pagehide', () => { clearTimeout(timer); flush(); });

export async function load() {
  let err;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error('state read failed: ' + res.status);
      const s = await res.json(); // null on a genuine first run
      if (s?.fresh) state.rev = s.rev || 0; // desktop was reset: start from defaults, on top of the reset's revision
      else if (s) Object.assign(state, s, { settings: { ...state.settings, ...s.settings }, stats: { ...state.stats, ...s.stats } });
      loaded = true;
      return;
    } catch (e) { err = e; await new Promise((r) => setTimeout(r, 600)); }
  }
  throw err;
}
export async function wipe() {
  await fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: 'null' });
  location.reload();
}

const subs = {};
export const on = (ev, fn) => (subs[ev] ||= []).push(fn);
export const emit = (ev, data) => (subs[ev] || []).forEach((fn) => fn(data));
export const uid = () => Math.random().toString(36).slice(2, 10);
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const copyText = (t) => (window.bloopNative?.copy ? window.bloopNative.copy(String(t)) : navigator.clipboard?.writeText(String(t)).catch(() => {}));
/** A system notification, for things worth knowing while Bloop is hidden behind your windows. */
export const notify = (title, body) => window.bloopNative?.notify?.(String(title), String(body));
