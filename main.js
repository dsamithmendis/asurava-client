// ASURAVA, the app. A window onto the game's server (https://asurava.onrender.com): the page, the sign-in and
// the game all come from there, so the app always runs the newest game. What it adds:
//
// - It marks every request it makes to the server, the WebSocket's included, with X-Asurava-Client. The server
//   gives the game only to requests that carry it (browsers get a page to download this app).
// - It carries the game's content: the sealed bundles (base.v1.bin and so on) as the server had them when this
//   app was built. When the page asks the server for one of those, the app answers from its own copy, so
//   nothing big is downloaded. The bundles are sealed: they open only with keys the server releases to a
//   signed-in player, as the game reaches each part of the isle. A bundle the app doesn't have (newer content)
//   comes from the server as usual.
// - While the server wakes up (the free plan sleeps when nobody plays), it shows a page saying so.

const { app, BrowserWindow, Menu, net, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const SERVER = (process.env.ASURAVA_SERVER || 'https://asurava.onrender.com').replace(/\/$/, '');
const origin = new URL(SERVER).origin;
const scheme = new URL(SERVER).protocol.replace(':', '');           // https (http only for a local server)
const wsOrigin = origin.replace(/^http/, 'ws');
const CLIENT = `asurava/${app.getVersion()} (${process.platform}-${process.arch})`;
const BUNDLES = app.isPackaged ? path.join(process.resourcesPath, 'bundles') : path.join(__dirname, 'bundles');
const BUNDLE = /^\/bundles\/([a-z0-9_-]+\.v\d+\.bin)$/;

// Ubuntu 24.04 and later stop programs making the "user namespaces" Chromium's sandbox is built on, and an
// AppImage can't carry the sandbox's fallback helper, so there the app would not open at all. In just that case
// it runs without Chromium's process sandbox (the page is still kept apart from the computer: no Node, isolated
// context, and the window only ever shows the game's server).
if (process.platform === 'linux' && process.env.APPIMAGE) {
  const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
  if (read('/proc/sys/kernel/apparmor_restrict_unprivileged_userns') === '1' || read('/proc/sys/kernel/unprivileged_userns_clone') === '0') {
    app.commandLine.appendSwitch('no-sandbox');
  }
}

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 960, minHeight: 600,
    title: 'ASURAVA', backgroundColor: '#0b0e14', show: false, autoHideMenuBar: true,
    icon: process.platform === 'linux' ? path.join(__dirname, 'build', 'icon.png') : undefined,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: !app.isPackaged, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  // Links away from the game open in the computer's own browser; the window stays on the game.
  win.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== origin && !url.startsWith('file:')) { e.preventDefault(); openOutside(url); }
  });
  win.webContents.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (isMain && url.startsWith(origin)) connect(`The connection dropped (${desc}). Trying again…`);
  });
  win.on('closed', () => { win = null; });
  connect();
}

function openOutside(url) {
  if (/^https?:\/\//.test(url)) shell.openExternal(url);
}

// connect shows the waiting page, then the game as soon as the server answers (it may take up to a minute to
// wake), trying again every few seconds for as long as the window is open.
async function connect(note) {
  if (!win) return;
  await win.loadFile(path.join(__dirname, 'splash.html'));
  const say = (text) => win && win.webContents.executeJavaScript(`window.say && window.say(${JSON.stringify(text)})`).catch(() => {});
  if (note) say(note);
  for (let attempt = 0; win; attempt++) {
    try {
      const res = await net.fetch(`${SERVER}/api/hello`, { headers: { 'X-Asurava-Client': CLIENT }, signal: AbortSignal.timeout(75000) });
      if (res.ok) { await win.loadURL(`${SERVER}/`); return; }
      say(res.status === 403 ? 'The server turned this app away. Is there a newer version of ASURAVA?' : `The server answered ${res.status}. Trying again…`);
    } catch {
      say(attempt === 0 ? 'Waking the server. This can take up to a minute…' : 'Still waiting for the server…');
    }
    await new Promise((r) => setTimeout(r, attempt === 0 ? 1000 : 5000));
  }
}

function menu() {
  const mac = process.platform === 'darwin';
  const template = [
    ...(mac ? [{ role: 'appMenu' }] : [{ label: 'ASURAVA', submenu: [{ role: 'quit' }] }]),
    { role: 'editMenu' },   // copy and paste in the chat and the sign-in
    { label: 'View', submenu: [{ label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => connect() }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  const ses = session.defaultSession;
  // Every request to the server says it comes from the app, the WebSocket's handshake included.
  ses.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`, `${wsOrigin}/*`] }, (d, done) => {
    d.requestHeaders['X-Asurava-Client'] = CLIENT;
    done({ requestHeaders: d.requestHeaders });
  });
  // The sealed bundles from the app's own copy; everything else from the network, as it was.
  protocol.handle(scheme, async (req) => {
    const u = new URL(req.url);
    const m = u.origin === origin && req.method === 'GET' && BUNDLE.exec(u.pathname);
    if (m) {
      const file = path.join(BUNDLES, m[1]);
      if (fs.existsSync(file)) {
        const res = await net.fetch(pathToFileURL(file).toString());
        return new Response(res.body, { status: 200, headers: { 'content-type': 'application/octet-stream', 'x-asurava-local': '1' } });
      }
    }
    return net.fetch(req, { bypassCustomProtocolHandlers: true });
  });
  // The game may lock the pointer (looking around) and go full screen; nothing else is granted.
  ses.setPermissionRequestHandler((wc, perm, done) => done(['pointerLock', 'fullscreen', 'clipboard-sanitized-write'].includes(perm)));
  menu();
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});

app.on('window-all-closed', () => app.quit());
