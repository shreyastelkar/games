// The desktop's mind: it watches what happens and starts conversations on its own.
import { state, on, emit, save, notify } from './store.js';
import { askJSON } from './ai.js';
import { speak, speakAs, firstPet, petCount } from './pets.js';
import * as snd from './sound.js';

const log = [];        // recent happenings, fed to the model
const said = [];       // recent lines, so it doesn't repeat itself
const ctx = { app: '', since: Date.now(), nudged: false, battWarned: false };
let isNative = false;
let lastWhisper = 0, busy = false, lastActive = Date.now(), awaySince = 0, nightNoted = false;
const note = (text) => { log.push({ at: Date.now(), text }); if (log.length > 14) log.shift(); };
const ago = (ms) => { const s = Math.round((Date.now() - ms) / 1000); return s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function deliver(text, opts = {}) {
  said.push(text); if (said.length > 6) said.shift();
  if (!speak(text, opts)) emit('toast', { text, actions: opts.actions });
}
const quip = (lines, chance = 1) => { if (state.settings.chatty && Math.random() < chance) deliver(pick(lines)); };

export function addReminder(minutes, text) {
  (state.reminders ||= []).push({ at: Date.now() + minutes * 60e3, text });
  note(`user set a reminder for ${Math.round(minutes)} min from now: ${text}`); save();
}
function checkReminders() {
  const due = (state.reminders || []).filter((r) => r.at <= Date.now());
  if (!due.length) return;
  state.reminders = state.reminders.filter((r) => r.at > Date.now()); save();
  for (const r of due) { snd.chime(); notify('⏰ Reminder', r.text); deliver('⏰ ' + r.text, { mood: 'excited', ttl: 60000, actions: [{ label: 'Got it', go: true, run() {} }, { label: '+10 min', run: () => addReminder(10, r.text) }] }); }
}

/** Two pets talk to each other while you work. */
async function banter() {
  if (!state.settings.chatty || busy || document.hidden || state.pets.length < 2) return;
  busy = true; lastWhisper = Date.now();
  try {
    const cast = state.pets.slice(0, 3);
    const r = await askJSON('banter', `Cast:\n${cast.map((p) => `- ${p.name}: ${p.personality}`).join('\n')}\nNow: ${new Date().toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}\n${ctx.app && state.settings.aware ? `Their human is busy in ${ctx.app}.\n` : ''}Apps on the desktop: ${state.apps.map((a) => a.title).join(', ') || 'none'}\nRecent happenings:\n${log.slice(-5).map((l) => '- ' + l.text).join('\n') || '- a quiet stretch'}`);
    (r.lines || []).slice(0, 3).forEach((l, i) => setTimeout(() => { if (speakAs(String(l.who), String(l.say))) said.push(String(l.say)); }, i * 3600));
  } catch { /* quiet */ } finally { busy = false; }
}

function onContext(c) {
  if (c.woke) { note('the computer just woke from sleep'); return void setTimeout(() => whisper('the computer just woke up — welcome the user back', true), 3000); }
  if (c.idle != null && c.idle < 30) { if (awaySince && Date.now() - awaySince > 5 * 60e3) cameBack(); awaySince = 0; lastActive = Date.now(); }
  if (c.battery != null && c.battery <= 15 && !c.charging && !ctx.battWarned) { ctx.battWarned = true; note(`battery is at ${c.battery}% and not charging`); whisper(`the laptop battery is at ${c.battery}% and unplugged — mention it in character`, true); }
  if (c.charging) ctx.battWarned = false;
  if (!state.settings.aware || !c.app) return;
  if (c.app !== ctx.app) { if (ctx.app) note(`user switched from ${ctx.app} to ${c.app}`); ctx.app = c.app; ctx.since = Date.now(); ctx.nudged = false; return; }
  const mins = (Date.now() - ctx.since) / 60e3;
  if (mins > 50 && !ctx.nudged && c.idle < 60) { ctx.nudged = true; note(`user has been in ${ctx.app} for ${Math.round(mins)} minutes straight`); whisper(`the user has been in ${ctx.app} for ${Math.round(mins)} minutes without a break — a kind, specific nudge (stretch, water, look away), or offer a tiny tool that fits what that app is for`, true); }
}
function cameBack() {
  const mins = Math.round((Date.now() - awaySince) / 60e3);
  note(`user came back after ${mins} minutes away`);
  setTimeout(() => whisper(`the user just returned after ${mins} minutes away — welcome them back`, true), 1200);
}

async function whisper(reason, force) {
  const chatty = state.settings.chatty;
  if (!chatty || busy || document.hidden) return;
  const gap = chatty === 2 ? 35e3 : 80e3;
  if (!force && Date.now() - lastWhisper < gap) return;
  busy = true; lastWhisper = Date.now();
  try {
    const pet = firstPet();
    const apps = state.apps.filter((a) => !a.building);
    const prompt = `Speaker: ${pet ? `${pet.name}, a pet. Character: ${pet.personality}` : 'the desktop itself (no pet yet) — dreamy, warm, a little mischievous'}
Now: ${new Date().toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}
Apps on the desktop: ${apps.map((a) => `${a.title}${a.open ? ' (open)' : ''}`).join(', ') || 'none'}
Pets: ${state.pets.map((p) => p.name).join(', ') || 'none'}
Mood/wallpaper: ${state.theme.name}${ctx.app && state.settings.aware ? `\nThe user is currently working in: ${ctx.app} (for ${Math.round((Date.now() - ctx.since) / 60e3)} min)` : ''}${isNative ? '\nYou live on their real computer desktop (wallpaper level, behind their app windows); they see you when they glance at the desktop.' : ''}
Lifetime: ${state.stats.built} apps conjured, ${state.stats.pops} bubbles popped, visit #${state.stats.visits}
Recent happenings (newest last):
${log.slice(-8).map((l) => `- ${l.text} (${ago(l.at)})`).join('\n') || '- nothing much'}
Things you already said recently (do not repeat): ${said.map((s) => `"${s}"`).join(' ') || 'nothing'}

Why you are speaking now: ${reason}`;
    const r = await askJSON('whisper', prompt);
    if (!r.say) return;
    const actions = r.suggest?.wish ? [
      { label: '✦ ' + (r.suggest.label || 'Make it'), go: true, run: () => emit('wish', { text: r.suggest.wish }) },
      { label: 'Not now', run: () => note('user declined a suggestion') },
    ] : undefined;
    deliver(String(r.say), { mood: r.mood, actions });
  } catch { /* stay quiet if the AI is unreachable */ }
  finally { busy = false; }
}

function onboarding() {
  const steps = [
    [1600, () => deliver('Oh! You\'re here. I\'m Pip — I live in the bubbles.')],
    [6200, () => deliver(isNative ? 'I live on your desktop, behind your windows, so I never get in the way. Press ⌃⌥B anywhere to bring me to the front and select part of the screen.' : 'This whole screen is yours to shape. Type in the box below, or drag across empty space to blow a bubble.')],
    [13500, () => deliver('Want to see? I can conjure something right now.', { actions: [
      { label: '✦ Focus timer', go: true, run: () => emit('wish', { text: 'a pomodoro focus timer with a big breathing bubble that fills as time passes' }) },
      { label: '✦ Drum pad', go: true, run: () => emit('wish', { text: 'a playful 8-pad drum machine using WebAudio, with glowing bubble pads and keyboard shortcuts' }) },
      { label: '✦ Surprise me', go: true, run: () => emit('wish', { text: 'surprise me with a small delightful toy app I would not think to ask for' }) },
    ] })],
  ];
  for (const [ms, fn] of steps) setTimeout(fn, ms);
  lastWhisper = Date.now() + 30e3;
}

export function initMind(opts = {}) {
  isNative = !!opts.native;
  on('context', onContext);
  for (const ev of ['pointerdown', 'keydown', 'pointermove']) addEventListener(ev, () => {
    if (isNative && ev === 'pointermove') return; // on the real desktop, the system idle clock is the truth
    if (awaySince && Date.now() - awaySince > 5 * 60e3) cameBack();
    awaySince = 0; lastActive = Date.now();
  }, { passive: true });

  on('built', (app) => { note(`user conjured a new app: "${app.title}" (wish: ${app.wish})`); setTimeout(() => whisper(`a brand new app "${app.title}" just finished forming — react to it specifically`, true), 5000); });
  on('remixed', ({ app, change }) => note(`user reshaped "${app.title}": ${change}`));
  on('removed', (app) => { note(`user popped the app "${app.title}" forever`); quip(['Pop! Gone.', `Bye bye, ${app.title}.`, 'Back to the foam it goes.'], 0.6); });
  on('opened', (app) => note(`user opened "${app.title}"`));
  on('hatched', (p) => { note(`a new pet hatched: ${p.name}`); });
  on('petted', (p) => { note(`user petted ${p.name}`); quip(['Hehe, that tickles.', 'Mmm. More.', '*happy wobble*', 'Okay, you\'re my favourite.'], 0.35); });
  on('thrown', (p) => { note(`user tossed ${p.name} across the screen`); quip(['Wheeeee!', 'Again! Again!', 'I can see my bubble from here!'], 0.8); });
  on('themed', (name) => note(`mood changed to "${name}"`));
  on('pop', () => {
    const n = state.stats.pops;
    if (n % 40 === 0) { note(`user has popped ${n} bubbles in total`); whisper(`the user just popped their ${n}th bubble — they seem to be fidgeting or having fun`); }
    else quip(['Pop!', 'Got one!', 'Ooh, a big one.', 'Satisfying, right?'], 0.06);
  });

  state.stats.visits++;
  if (state.stats.visits === 1 && petCount()) onboarding();
  else setTimeout(() => whisper('the user just opened their desktop — greet them in a way that fits the time of day and what is here', true), 2200);

  setInterval(() => {
    checkReminders();
    const idle = Date.now() - lastActive;
    if (idle > 60e3 && !awaySince) awaySince = lastActive;
    const h = new Date().getHours();
    if (!nightNoted && (h >= 23 || h < 4) && idle < 30e3) { nightNoted = true; note('it is very late at night and the user is still here'); return whisper('it is very late — gently notice it', true); }
    const every = state.settings.chatty === 2 ? 75e3 : 4 * 60e3;
    if (idle < 45e3 && Date.now() - lastWhisper > every) { if (state.pets.length > 1 && Math.random() < 0.4) return banter(); }
    if (idle < 45e3 && Date.now() - lastWhisper > every) whisper('a quiet moment — share a small observation, a playful thought, or an idea for something to build');
  }, 15e3);
}
