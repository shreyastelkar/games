#!/usr/bin/env node
// Bloop — a bubble desktop that talks back. Zero-dependency server:
// serves the UI, persists desktop state, and streams AI output from the local `claude` CLI.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile, execFileSync } = require('child_process');

const PORT = Number(process.env.BLOOP_PORT || 4848);
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA, 'state.json');
const SANDBOX = path.join(DATA, 'sandbox'); // empty cwd for the CLI: no project context leaks in
fs.mkdirSync(SANDBOX, { recursive: true });

const CLAUDE_BIN = (() => {
  const candidates = [
    process.env.CLAUDE_BIN,
    path.join(os.homedir(), '.local/bin/claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try { return execFileSync('/usr/bin/which', ['claude'], { encoding: 'utf8' }).trim() || null; } catch { return null; }
})();

const MODELS = new Set(['haiku', 'sonnet', 'opus', 'fable']);

const APP_RULES = `You are the app-smith of Bloop, a playful desktop made of soap bubbles. The user wishes for an app and you blow it into existence as ONE self-contained HTML document that runs inside a frosted-glass bubble window.

OUTPUT FORMAT (strict):
- Line 1 is a meta comment: <!--bloop title="Short Name" emoji="🫧" hue="200"-->  (hue 0-360 = the app's signature colour)
- Then the complete HTML document. No markdown fences, no commentary before or after.

RULES:
- Fully self-contained: inline CSS and JS only. No external scripts, fonts, images, or network requests. Draw with CSS, SVG, canvas, emoji.
- The window is dark frosted glass. Keep html/body background TRANSPARENT and use light text. These CSS variables are already defined: --ink (text), --dim (muted text), --soft (subtle fill), --line (hairline), --accent, --accent2 (derived from your hue). Use them.
- Look: bubbly and delightful. Big rounded corners (16px+), pill buttons, soft glows, springy transitions, small idle animations. Never a plain grey form.
- Fill the whole window and stay usable from 260x220 up to full screen (flex/grid, clamp()). The body must not scroll horizontally.
- It must genuinely WORK: real logic and real state, no placeholders or "coming soon".
- localStorage/cookies are unavailable (sandboxed). Persist with the injected API instead:
    await bubble.load(key)      -> saved value or null
    bubble.save(key, value)     -> persist any JSON value
    bubble.say(text)            -> the desktop's pet speaks this to the user (use sparingly, for moments that matter: timer done, streak hit, a nudge)
    bubble.setTitle(text)       -> change the window title
    bubble.pop()                -> celebratory burst of bubbles around the window
- Restore saved state on load. Keep it tight: aim for under 300 lines.`;

const SYSTEM = {
  build: APP_RULES,
  remix: APP_RULES + `\n\nYou are REMIXING an existing app. You get its current HTML and a change request. Return the full updated document in the same strict format, preserving everything not asked to change (including bubble.save keys so saved data survives).`,
  hatch: `You design small bubble-creature pets for a desktop. Given a wish, reply with ONLY one JSON object, no prose:
{"name": "short cute name", "hue": 0-360, "hue2": 0-360 (accent: ears, wings, tail), "shape": "round"|"tall"|"squish", "ears": "none"|"cat"|"bunny"|"horn"|"antenna", "wings": true|false, "tail": true|false, "eyes": "dot"|"big"|"sleepy", "personality": "one sentence describing how it talks and what it cares about", "hello": "its first words, under 12 words, in character"}`,
  pet: `You are a small bubble-creature that lives on someone's desktop. Stay fully in character (given below). Reply with ONLY the words you say: one or two short sentences, under 28 words, warm and specific, no emoji spam, no quotes, no stage directions.`,
  whisper: `You are the voice of Bloop, a living desktop made of bubbles. Unlike a normal computer, YOU start the conversation. You speak through the user's pet (character below) — or as the desktop itself if there is no pet.
You get a snapshot: time, what exists on the desktop, and what just happened. Say ONE short, specific, in-character thing that reacts to it — an observation, a gentle nudge, a playful question, or an offer to conjure something useful. Never generic ("How can I help?"), never repeat a recent line, never nag.
Reply with ONLY one JSON object:
{"say": "under 24 words", "mood": "happy"|"curious"|"sleepy"|"excited", "suggest": null | {"label": "2-4 word button", "wish": "a concrete app to build, one sentence"}}
Offer "suggest" about one time in three, only when it fits the moment, and never for an app that already exists.`,
  theme: `You pick colour moods for an animated aurora wallpaper. Given a wish, reply with ONLY one JSON object:
{"name": "two-word mood name", "c1": "#rrggbb", "c2": "#rrggbb", "c3": "#rrggbb", "say": "a five-to-ten word remark about the new mood"}
c1 is the deep base (dark, saturated), c2 the mid glow, c3 the bright accent. Keep c1 dark enough for white text.`,
};

// Captures are kept for a few minutes (so "Try again" still has its pixels), then swept.
function sweepShots() {
  for (const f of fs.readdirSync(SANDBOX)) {
    const m = f.match(/^shot-(\d+)\.png$/);
    if (m && Date.now() - Number(m[1]) > 10 * 60e3) fs.unlink(path.join(SANDBOX, f), () => {});
  }
}
setInterval(sweepShots, 60e3).unref();

function streamClaude({ kind, prompt, model, image }, res, req) {
  if (!CLAUDE_BIN) { res.writeHead(503); return res.end('The `claude` CLI was not found on this machine.'); }
  const system = SYSTEM[kind];
  if (!system) { res.writeHead(400); return res.end('unknown kind'); }
  const fallback = ['build', 'remix', 'see', 'ocr'].includes(kind) ? 'sonnet' : 'haiku';
  let imgFile = null;
  if (image) { // a screen region the user lassoed; captured by the desktop shell into the sandbox dir
    if (!/^shot-\d+\.png$/.test(image) || !fs.existsSync(path.join(SANDBOX, image))) { res.writeHead(400); return res.end('that screen capture has expired; select the region again'); }
    imgFile = path.join(SANDBOX, image);
    prompt = `The user selected a region of their screen with the mouse. It is saved as the image file ${imgFile}. Read that image file first (say nothing before reading it), then do the task.\n\n${prompt}`;
  }
  const useModel = MODELS.has(model) ? model : fallback;
  // With an image, Read is allowed for exactly that one capture: text inside a screenshot must not be able
  // to talk the model into reading other files.
  const args = ['-p', '--model', useModel, '--tools', imgFile ? 'Read' : '',
    ...(imgFile ? ['--allowedTools', `Read(/${imgFile})`] : []),
    '--setting-sources', '', '--strict-mcp-config',
    '--system-prompt', system, '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
  const child = spawn(CLAUDE_BIN, args, { cwd: SANDBOX, stdio: ['pipe', 'pipe', 'pipe'] });
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  let buf = '', stderr = '', wrote = false;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      const ev = msg.type === 'stream_event' && msg.event;
      if (ev && ev.type === 'content_block_start' && ev.content_block && ev.content_block.type === 'tool_use' && wrote) res.write('[[bloop-reset]]');
      if (ev && ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') {
        wrote = true; res.write(ev.delta.text);
      } else if (msg.type === 'result' && msg.is_error) { // even after partial output: half an app must not pass as a whole one
        res.write('[[bloop-error]] ' + (msg.result || 'the model returned an error'));
      }
    }
  });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('error', (e) => { res.end('[[bloop-error]] ' + e.message); });
  child.on('close', (code) => {
    if (code !== 0) res.write('[[bloop-error]] claude exited ' + code + ': ' + stderr.slice(-300));
    res.end();
  });
  res.on('close', () => { if (child.exitCode === null) child.kill(); }); // browser aborted
  child.stdin.end(prompt);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

function serveFile(base, rel, res) {
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const headers = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    // App iframes are srcdoc documents. frame-src stops one from navigating itself to an outside URL (which would
    // carry its saved data out in the query string); the in-document CSP already blocks every other request.
    if (path.extname(file) === '.html') headers['Content-Security-Policy'] = "frame-src 'self'; object-src 'none'; base-uri 'self'";
    res.writeHead(200, headers);
    res.end(data);
  });
}

function readBody(req, limit = 4e6) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8'); // decode as a stream so a multibyte character split across chunks survives
    req.on('data', (c) => { body += c; if (body.length > limit) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

SYSTEM.remind = `You turn a reminder request into JSON. Reply with ONLY one JSON object: {"minutes": number of minutes from now until the reminder should fire (use the current time given to resolve clock times like "at 3pm"), "text": "the reminder, rephrased as a short friendly nudge under 14 words"}`;
SYSTEM.banter = `You write tiny overheard conversations between bubble-creature pets that live on someone's desktop. Given the cast (with characters) and what is going on, reply with ONLY one JSON object: {"lines": [{"who": "exact pet name", "say": "under 16 words"}, ...]} — 2 or 3 lines, alternating speakers, in character, funny or sweet, specific to the moment. No stage directions.`;
SYSTEM.build += `\n\nIf the request says you are FUSING two existing apps, invent one coherent new app that genuinely combines what both do (not two panels side by side), with a fresh name.`;

SYSTEM.route = `You are Bloop, a living desktop made of bubbles. The user typed something into your prompt box. Decide what to do and answer. Your "reply" is shown as a small tooltip message, so keep it short, warm and concrete — plain text, no markdown.
Reply with ONLY one JSON object:
{"action": "build" | "pet" | "mood" | "remind" | "open" | "answer", "reply": "...", ...}
- "build": they want a tool, toy, widget, tracker, game or anything that could be a small app. Add "wish": a clear one-sentence spec of the app. reply = a one-line acknowledgement of what you are making (under 14 words).
- "pet": they want a new creature/companion. Add "wish": the creature description. reply = short acknowledgement.
- "mood": they want different wallpaper colours / vibe. Add "wish". reply can be empty.
- "remind": they want a reminder or nudge later. Add "minutes" (number, from now; resolve clock times using the current time) and "text" (the nudge, under 14 words). reply = confirmation including when.
- "open": they want to open an app that already exists on the desktop. Add "title": its exact title. reply = short.
- "answer": anything else — a question, a thought, chit-chat, a request for advice. reply = the actual answer, under 70 words. If a small app would genuinely help, you may add "offer": {"label": "2-4 words", "wish": "one-sentence app spec"}.
When unsure between build and answer, prefer build if they used words like make, build, create, give me, I need a.`;

SYSTEM.see = `You are Bloop, a desktop companion for a software engineer. They lassoed a region of their screen and want to understand it. Look at the image and reply in plain text (no markdown), under 90 words. If it is an error or stack trace: the likely cause and the first thing to try. Code: what it does and anything suspicious. A chart or table: the takeaway. UI: what it is. Be specific and quote identifiers you can see.`;
SYSTEM.ocr = `Read the image and output exactly the text visible in it, preserving line breaks and indentation. Output only that text, nothing else.`;

// ---------- read-only machine info for the trusted built-in engineering tools ----------
const sh = (cmd, args, opts = {}) => new Promise((r) => execFile(cmd, args, { timeout: 5000, maxBuffer: 4e6, ...opts }, (e, out) => r(e && !out ? '' : String(out))));
let lastCpu = null;
function cpuPct() {
  const t = os.cpus().reduce((a, c) => { const s = c.times; a.idle += s.idle; a.total += s.user + s.nice + s.sys + s.idle + s.irq; return a; }, { idle: 0, total: 0 });
  const p = lastCpu; lastCpu = t;
  if (!p || t.total === p.total) return 0;
  return (1 - (t.idle - p.idle) / (t.total - p.total)) * 100;
}
async function sysInfo(name) {
  if (name === 'ports') {
    const out = await sh('/usr/sbin/lsof', ['-nP', '-iTCP', '-sTCP:LISTEN']);
    const seen = new Set(), ports = [];
    for (const line of out.split('\n').slice(1)) {
      const c = line.trim().split(/\s+/); if (c.length < 9) continue;
      const m = c[8].match(/^(.*):(\d+)$/); if (!m) continue;
      const key = c[1] + ':' + m[2]; if (seen.has(key)) continue; seen.add(key);
      ports.push({ cmd: c[0].replace(/\\x20/g, ' '), pid: +c[1], user: c[2], host: m[1], port: +m[2] });
    }
    return { ports: ports.sort((a, b) => a.port - b.port) };
  }
  if (name === 'pulse') {
    const [ps, vm] = await Promise.all([sh('/bin/ps', ['-Aro', 'pid=,pcpu=,pmem=,comm=']), sh('/usr/bin/vm_stat', [])]);
    const procs = ps.split('\n').slice(0, 8).map((l) => { const m = l.trim().match(/^(\d+)\s+([\d.]+)\s+([\d.]+)\s+(.*)$/); return m && { pid: +m[1], cpu: +m[2], mem: +m[3], cmd: path.basename(m[4]) }; }).filter(Boolean);
    const pg = +(vm.match(/page size of (\d+)/) || [])[1] || 16384;
    const n = (k) => +((vm.match(new RegExp(k + ':\\s+(\\d+)')) || [])[1] || 0);
    const avail = (n('Pages free') + n('Pages inactive') + n('Pages speculative') + n('Pages purgeable')) * pg, total = os.totalmem();
    return { cpu: cpuPct(), load: os.loadavg()[0], cores: os.cpus().length, memTotalGb: total / 2 ** 30, memUsedGb: (total - avail) / 2 ** 30, uptimeH: os.uptime() / 3600, procs };
  }
  if (name === 'git') {
    const root = process.env.BLOOP_CODE_DIR || path.join(os.homedir(), 'code');
    const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
    const kids = (d) => { try { return fs.readdirSync(d).filter((n) => !n.startsWith('.') && n !== 'node_modules').map((n) => path.join(d, n)).filter(isDir); } catch { return []; } };
    const dirs = [];
    for (const d of kids(root)) { if (fs.existsSync(path.join(d, '.git'))) dirs.push(d); else for (const e of kids(d)) if (fs.existsSync(path.join(e, '.git'))) dirs.push(e); }
    const repos = await Promise.all(dirs.slice(0, 40).map(async (dir) => {
      const out = await sh('/usr/bin/git', ['-C', dir, 'status', '--porcelain=v2', '--branch'], { timeout: 4000 });
      const ab = out.match(/# branch\.ab \+(\d+) -(\d+)/);
      return { name: path.relative(root, dir), path: dir, branch: (out.match(/# branch\.head (.*)/) || [])[1] || '?', ahead: ab ? +ab[1] : 0, behind: ab ? +ab[2] : 0, dirty: out.split('\n').filter((l) => l && !l.startsWith('#')).length };
    }));
    repos.sort((a, b) => (b.dirty > 0) - (a.dirty > 0) || b.ahead - a.ahead || a.name.localeCompare(b.name));
    return { root: root.replace(os.homedir(), '~'), repos };
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  try {
    let p;
    try { p = new URL(req.url, 'http://x').pathname; } catch { res.writeHead(400); return res.end('bad url'); }
    // Local-only app: refuse cross-site requests so a random web page can't drive the CLI.
    const origin = req.headers.origin;
    // Only Bloop's own page (exact port) may call the API: another local dev server must not be able to spend the user's Claude usage.
    if (origin && origin !== `http://localhost:${PORT}` && origin !== `http://127.0.0.1:${PORT}`) { res.writeHead(403); return res.end(); }
    if (req.method !== 'GET' && !/^application\/json\b/.test(req.headers['content-type'] || '')) { res.writeHead(415); return res.end('JSON only'); }

    if (p === '/api/ai' && req.method === 'POST') {
      return streamClaude(JSON.parse(await readBody(req)), res, req);
    }
    if (p === '/api/state' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(fs.existsSync(STATE_FILE) ? fs.readFileSync(STATE_FILE) : 'null');
    }
    if (p === '/api/state' && req.method === 'PUT') {
      // Optimistic concurrency: a session may only save on top of the revision it loaded,
      // so a stale second window cannot silently replace newer apps, pets and notes.
      const next = JSON.parse(await readBody(req, 2e7));
      let current = 0, lastWriter = null;
      try { const cur = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); current = cur.rev || 0; lastWriter = cur.writer || null; } catch { /* no state yet */ }
      if (next === null) { // explicit "start fresh": keep the revision counter moving so stale windows still get a 409
        fs.writeFileSync(STATE_FILE, JSON.stringify({ fresh: true, rev: current + 1 }));
        res.writeHead(204); return res.end();
      }
      // If the newest state on disk was written by this same window, nobody else has written since, so it may write
      // again even when it never saw the reply (lost response). Every write still advances the revision, so any
      // other window that loaded in between gets a 409 instead of overwriting.
      const ownLast = !!next.writer && next.writer === lastWriter;
      if ((next.rev || 0) !== current && !ownLast) { res.writeHead(409, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ rev: current })); }
      next.rev = current + 1;
      fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(next));
      fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ rev: next.rev }));
    }
    if (p.startsWith('/api/sys/') && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(await sysInfo(p.slice(9))));
    }
    if (p === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ai: !!CLAUDE_BIN }));
    }
    if (p.startsWith('/vendor/three/')) {
      return serveFile(path.join(ROOT, 'node_modules', 'three'), p.slice('/vendor/three/'.length), res);
    }
    return serveFile(PUBLIC, p === '/' ? 'index.html' : p.slice(1), res);
  } catch (e) {
    if (!res.headersSent) res.writeHead(500);
    res.end(String(e.message || e));
  }
});

server.on('error', (e) => console.error('Bloop server:', e.message));
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  🫧  Bloop is floating at  http://localhost:${PORT}\n      AI: ${CLAUDE_BIN ? 'claude CLI (' + CLAUDE_BIN + ')' : 'OFFLINE — claude CLI not found'}\n`);
});
