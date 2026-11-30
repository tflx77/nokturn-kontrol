// Nocturn Companion: main process.
// Listens for the Nocturn_Automap script's live state (JSON over UDP on 127.0.0.1) and shows it
// in an always-on-top window.

const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const path = require('path');

const UDP_PORT = 9123;
const DESIGN = { width: 1240, height: 660 }; // header + controller, in CSS px

let win = null;
const POPUP_HIDE_MS = 2000; // pop-up mode: hide this long after the last Nocturn activity
const SCROLL_OPACITY = 0.2; // while scrolling tracks (dial pressed and turned), so Live shows through

// mode: 'ontop' = always visible above Live; 'popup' = appears while the Nocturn is in use.
let settings = { theme: 'studio', mode: 'ontop', bounds: null };

// ---------------------------------------------------------------- settings
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
    if (settings.mode !== 'popup') settings.mode = 'ontop';
    delete settings.opacity;
    delete settings.alwaysOnTop;
  } catch (_) {
    // first run: defaults
  }
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (err) {
    console.error('Could not save settings:', err);
  }
}

// ---------------------------------------------------------------- window
function createWindow() {
  const b = settings.bounds || { width: 900, height: Math.round(900 * DESIGN.height / DESIGN.width) };
  win = new BrowserWindow({
    ...b,
    minWidth: 480,
    minHeight: 260,
    title: 'Nocturn Companion',
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 14, y: 13 },
    backgroundColor: '#1b1d20',
    alwaysOnTop: true,
    show: settings.mode === 'ontop',
    webPreferences: {
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  applyOnTop();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  const rememberBounds = () => {
    if (!win.isMinimized() && !win.isFullScreen()) {
      settings.bounds = win.getBounds();
      saveSettings();
    }
  };
  win.on('resized', rememberBounds);
  win.on('moved', rememberBounds);
  win.on('closed', () => { win = null; });
}

function applyOnTop() {
  if (!win) return;
  // In both modes the window floats above Live, including when Live is full screen.
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
}

// ---------------------------------------------------------------- on top / pop up
let hideTimer = null;
let hovering = false;
let holding = false;   // a knob is still touched or a button still held on the Nocturn

function showWindow() {
  if (!win) return;
  if (!win.isVisible()) {
    win.showInactive(); // don't take focus from Live
    applyOnTop();
  }
}

function hideWindow() {
  if (win && win.isVisible()) win.hide();
  hovering = false;
  send('window:hidden');
}

// Pop-up mode: show now, hide once the Nocturn and the pointer have been idle for a while.
function popUp() {
  if (settings.mode !== 'popup') return;
  showWindow();
  scheduleHide();
}

function scheduleHide() {
  clearTimeout(hideTimer);
  if (settings.mode !== 'popup') return;
  hideTimer = setTimeout(() => {
    if (settings.mode === 'popup' && !hovering && !holding) hideWindow();
  }, POPUP_HIDE_MS);
}

// Inst on the Nocturn shows / hides the window in on-top mode.
function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) hideWindow();
  else showWindow();
}

function setMode(mode) {
  settings.mode = mode === 'popup' ? 'popup' : 'ontop';
  saveSettings();
  clearTimeout(hideTimer);
  if (settings.mode === 'ontop') showWindow();
  else scheduleHide();
  buildMenu();
  send('settings', settings);
}

// The script sends running counts; act only when they change, not on the first message.
let seeThrough = false;
let lastActivity = null;
let lastToggle = null;
function handleCounters(state) {
  if (typeof state.appToggle === 'number') {
    if (lastToggle !== null && state.appToggle !== lastToggle && settings.mode === 'ontop') toggleWindow();
    lastToggle = state.appToggle;
  }
  if (typeof state.activity === 'number') {
    if (lastActivity !== null && state.activity !== lastActivity) popUp();
    lastActivity = state.activity;
  }
  // Stay up while a knob is touched or a button held; the 2-second countdown starts on release.
  const nowHolding = Boolean(state.holding);
  if (nowHolding && !holding) popUp();
  if (!nowHolding && holding) scheduleHide();
  holding = nowHolding;

  // See-through while the speed dial is pressed and turned to scroll tracks.
  const scrolling = Boolean(state.dial && state.dial.scrolling);
  if (win && !win.isDestroyed() && scrolling !== seeThrough) {
    seeThrough = scrolling;
    win.setOpacity(scrolling ? SCROLL_OPACITY : 1);
  }
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// ---------------------------------------------------------------- UDP listener
function startListener() {
  const socket = dgram.createSocket('udp4');
  socket.on('message', (msg) => {
    try {
      const state = JSON.parse(msg.toString('utf8'));
      handleCounters(state);
      send('state', state);
    } catch (_) {
      // ignore anything that isn't our JSON
    }
  });
  socket.on('error', (err) => {
    const text = err.code === 'EADDRINUSE'
      ? `Port ${UDP_PORT} is already in use. Is another copy of Nocturn Companion running?`
      : `Can't listen for Live: ${err.message}`;
    send('listener-error', text);
  });
  socket.bind(UDP_PORT, '127.0.0.1');
}

// ---------------------------------------------------------------- Live script installer
function bundledScriptDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'Nocturn_Automap')
    : path.join(__dirname, '..', 'live-script', 'Nocturn_Automap');
}

async function installScript() {
  let userLibrary = path.join(os.homedir(), 'Music', 'Ableton', 'User Library');
  if (!fs.existsSync(userLibrary)) {
    const pick = await dialog.showOpenDialog(win, {
      title: 'Choose your Ableton User Library folder',
      message: 'Choose your Ableton User Library folder (Live: Settings › Library shows where it is).',
      properties: ['openDirectory'],
    });
    if (pick.canceled || !pick.filePaths.length) return;
    userLibrary = pick.filePaths[0];
  }
  const target = path.join(userLibrary, 'Remote Scripts', 'Nocturn_Automap');
  const exists = fs.existsSync(target);
  const confirm = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: [exists ? 'Update' : 'Install', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    message: exists ? 'Update the Nocturn_Automap script?' : 'Install the Nocturn_Automap script?',
    detail: `It will be copied to:\n${target}`,
  });
  if (confirm.response !== 0) return;
  try {
    fs.mkdirSync(target, { recursive: true });
    const src = bundledScriptDir();
    for (const name of fs.readdirSync(src)) {
      if (name.endsWith('.py') || name.endsWith('.md')) {
        fs.copyFileSync(path.join(src, name), path.join(target, name));
      }
    }
    await dialog.showMessageBox(win, {
      type: 'info',
      message: exists ? 'Script updated' : 'Script installed',
      detail: 'Restart Live, then in Settings › Link, Tempo & MIDI set Control Surface 1 to Nocturn_Automap '
        + 'with Nocturn as input and output. Start the Nocturn app before Live.',
    });
  } catch (err) {
    dialog.showErrorBox('Could not install the script', String(err.message || err));
  }
}

// ---------------------------------------------------------------- menu
function buildMenu() {
  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Install Live Script…', click: installScript },
        { label: 'Show / Hide Window', accelerator: 'CmdOrCtrl+Shift+N', click: toggleWindow },
        {
          label: 'Pop-up Mode',
          type: 'checkbox',
          checked: settings.mode === 'popup',
          accelerator: 'CmdOrCtrl+T',
          click: (item) => setMode(item.checked ? 'popup' : 'ontop'),
        },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('settings:get', () => settings);
ipcMain.handle('settings:theme', (_e, theme) => {
  settings.theme = String(theme);
  saveSettings();
  return settings;
});
ipcMain.handle('window:mode', (_e, mode) => { setMode(mode); return settings; });
ipcMain.handle('script:install', () => installScript());
// Pop-up mode keeps the window up while the pointer is over it.
ipcMain.on('window:pointer', (_e, inside) => {
  hovering = Boolean(inside);
  if (hovering) clearTimeout(hideTimer);
  else scheduleHide();
});

// ---------------------------------------------------------------- app lifecycle
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { win.show(); win.focus(); scheduleHide(); }
  });
  app.whenReady().then(() => {
    loadSettings();
    buildMenu();
    createWindow();
    startListener();
    // Clicking the Dock icon brings a hidden window back.
    app.on('activate', () => {
      if (!win) createWindow();
      else if (!win.isVisible()) { win.show(); scheduleHide(); }
    });
  });
  app.on('window-all-closed', () => app.quit());
}
