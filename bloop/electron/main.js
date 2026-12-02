// Bloop as a desktop overlay: one transparent, always-on-top, click-through window over the real desktop.
// Empty space passes clicks to whatever is underneath; pets, orbs, and bubble windows are interactive.
const { app, session, BrowserWindow, globalShortcut, ipcMain, screen, Tray, Menu, nativeImage, powerMonitor, clipboard, Notification, systemPreferences, desktopCapturer, shell } = require('electron');
const fs = require('fs');
const { execFile } = require('child_process');
const path = require('path');

const PORT = process.env.BLOOP_PORT || '4848';
process.env.BLOOP_PORT = PORT;
const HOTKEY = 'Control+Alt+B';

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
require('../server.js'); // UI + AI bridge + state, in-process

let win = null, tray = null, summoned = false, ignoring = null, visible = true, frontApp = '';
const SANDBOX = path.join(__dirname, '..', 'data', 'sandbox');

// Bloop lives on the desktop itself: one layer above the desktop icons, below every app window.
// Summoning lifts it above everything; leaving drops it back.
const ABOVE_DESKTOP_ICONS = -2147483602;
function toDesktopLayer() { try { win.setAlwaysOnTop(true, 'normal', ABOVE_DESKTOP_ICONS); } catch (e) { console.error('desktop layer:', e.message); win.setAlwaysOnTop(false); } }
function toFront() { win.setAlwaysOnTop(true, 'floating'); }

function setIgnore(ignore) {
  if (!win || ignoring === ignore) return;
  ignoring = ignore;
  win.setIgnoreMouseEvents(ignore, { forward: true });
}

function setSummon(on) {
  if (!win) return;
  summoned = on;
  if (on) {
    if (!visible) toggleVisible();
    toFront(); setIgnore(false);
    app.focus({ steal: true }); win.focus();
  } else {
    toDesktopLayer(); setIgnore(true);
  }
  win.webContents.send('summon', on);
  buildTray();
}

function toggleVisible() {
  visible = !visible;
  if (visible) win.showInactive(); else { if (summoned) setSummon(false); win.hide(); }
  buildTray();
}

function fit() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  win.setBounds({ x, y, width, height });
}

function createWindow() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    x, y, width, height,
    transparent: true, frame: false, hasShadow: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, show: false,
    backgroundColor: '#00000000', roundedCorners: false, acceptFirstMouse: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  toDesktopLayer();
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  setIgnore(true);
  const url = `http://127.0.0.1:${PORT}/`;
  win.webContents.on('did-fail-load', () => setTimeout(() => win.loadURL(url), 500)); // server still starting
  win.loadURL(url);
  win.once('ready-to-show', () => win.showInactive());
  win.on('blur', () => { if (summoned) setSummon(false); });
  screen.on('display-metrics-changed', fit);
  screen.on('display-added', fit); screen.on('display-removed', fit);
}

function buildTray() {
  if (!tray) { tray = new Tray(nativeImage.createEmpty()); tray.setTitle('🫧'); tray.setToolTip('Bloop'); }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: summoned ? 'Back to the desktop' : 'Bring to front — select & create', accelerator: HOTKEY, click: () => setSummon(!summoned) },
    { label: 'Make a wish…', click: () => { setSummon(true); win.webContents.send('command', 'wish'); } },
    { label: 'Hatch a pet…', click: () => { setSummon(true); win.webContents.send('command', 'hatch'); } },
    { type: 'separator' },
    { label: visible ? 'Hide everything' : 'Show Bloop', click: toggleVisible },
    { label: 'Settings…', click: () => { setSummon(true); win.webContents.send('command', 'settings'); } },
    { type: 'separator' },
    { label: 'Quit Bloop', click: () => app.quit() },
  ]));
}

// ---------- what is the human up to? (front app, battery, idle) ----------
function run(cmd, args) { return new Promise((res) => execFile(cmd, args, { timeout: 3000 }, (e, out) => res(e ? '' : String(out)))); }
async function senseContext() {
  if (!win || win.isDestroyed()) return;
  const front = await run('/usr/bin/lsappinfo', ['front']);
  const info = front.trim() ? await run('/usr/bin/lsappinfo', ['info', '-only', 'name', front.trim()]) : '';
  let appName = (info.match(/="(.*)"/) || [])[1] || '';
  if (/^(Electron|Bloop)$/i.test(appName)) appName = '';
  if (appName) frontApp = appName;
  const batt = await run('/usr/bin/pmset', ['-g', 'batt']);
  const pct = (batt.match(/(\d+)%/) || [])[1];
  win.webContents.send('context', {
    app: appName, idle: powerMonitor.getSystemIdleTime(),
    battery: pct ? Number(pct) : null, charging: !/discharging/.test(batt),
  });
}

app.whenReady().then(() => {
  app.dock?.hide();
  // Enforced by the shell, outside any generated document: nothing in this window may talk to anything
  // but Bloop's own local server, and no frame may navigate away.
  const own = [`http://127.0.0.1:${PORT}/`, `http://localhost:${PORT}/`];
  const local = (u) => own.some((o) => u.startsWith(o)) || /^(data|blob|about|devtools|chrome-extension):/.test(u);
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !local(d.url) }));
  app.on('web-contents-created', (_, wc) => {
    wc.on('will-frame-navigate', (e) => { if (!local(e.url)) e.preventDefault(); });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  createWindow(); buildTray();
  globalShortcut.register(HOTKEY, () => setSummon(!summoned));
  ipcMain.on('ignore', (_, v) => { if (!summoned) setIgnore(!!v); });
  ipcMain.on('quit', () => app.quit());
  ipcMain.on('copy', (_, t) => clipboard.writeText(String(t)));
  ipcMain.on('notify', (_, title, body) => {
    if (summoned || frontApp === 'Finder' || !Notification.isSupported()) return; // you can already see the desktop
    const n = new Notification({ title: String(title), body: String(body), silent: true });
    n.on('click', () => setSummon(true)); n.show();
  });
  ipcMain.handle('capture', async (_, r) => {
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
      try { await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }); } catch { /* registers us in the list */ }
      if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
        shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
        return { error: 'permission' };
      }
    }
    const b = win.getBounds(), name = `shot-${Date.now()}.png`, file = path.join(SANDBOX, name);
    win.setOpacity(0); // keep Bloop itself out of the picture
    await new Promise((res) => setTimeout(res, 160));
    await run('/usr/sbin/screencapture', ['-x', '-R', `${b.x + r.x},${b.y + r.y},${r.w},${r.h}`, file]);
    win.setOpacity(1);
    return fs.existsSync(file) ? { image: name } : { error: 'failed' };
  });
  ipcMain.on('summon', (_, v) => setSummon(!!v));
  setInterval(senseContext, 15000); setTimeout(senseContext, 4000);
  powerMonitor.on('resume', () => win.webContents.send('context', { woke: true }));
});
app.on('second-instance', () => setSummon(true));
app.on('window-all-closed', () => app.quit());
// Let the page write its last edits before the process goes away (saves are debounced).
let flushed = false;
app.on('before-quit', (e) => {
  if (flushed || !win || win.isDestroyed()) return;
  e.preventDefault(); flushed = true;
  Promise.race([
    win.webContents.executeJavaScript('window.bloopFlush ? window.bloopFlush() : null').catch(() => {}),
    new Promise((r) => setTimeout(r, 2500)),
  ]).then(() => app.quit());
});
app.on('will-quit', () => globalShortcut.unregisterAll());
