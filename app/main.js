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
const WAKE_MS = 5000;   // full view after Nocturn activity, then back to the chosen opacity
const LEAVE_MS = 1000;  // after the pointer leaves the window
const FADE_MS = 300;

let settings = { theme: 'studio', alwaysOnTop: true, bounds: null, opacity: 1 };

// ---------------------------------------------------------------- settings
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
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
    alwaysOnTop: settings.alwaysOnTop,
    webPreferences: {
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  applyOnTop();
  win.setOpacity(restingOpacity());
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
  // 'floating' keeps it above Live, and visibleOnFullScreen keeps it there when Live is full screen.
  win.setAlwaysOnTop(settings.alwaysOnTop, 'floating');
  win.setVisibleOnAllWorkspaces(settings.alwaysOnTop, { visibleOnFullScreen: true });
}

// ---------------------------------------------------------------- see-through window
// The window rests at the chosen opacity and becomes fully visible while the Nocturn is in use
// or the pointer is over it.
let shown = 1;          // opacity on screen now
let fadeTimer = null;
let restTimer = null;
let hovering = false;
let previewing = false;

function restingOpacity() {
  return Math.min(1, Math.max(0.15, Number(settings.opacity) || 1));
}

function fadeTo(target) {
  if (!win || win.isDestroyed()) return;
  clearInterval(fadeTimer);
  const from = shown;
  const start = Date.now();
  fadeTimer = setInterval(() => {
    const t = Math.min(1, (Date.now() - start) / FADE_MS);
    shown = from + (target - from) * t;
    if (win && !win.isDestroyed()) win.setOpacity(shown);
    if (t >= 1) clearInterval(fadeTimer);
  }, 16);
}

function rest(afterMs) {
  clearTimeout(restTimer);
  restTimer = setTimeout(() => {
    if (!hovering && !previewing) fadeTo(restingOpacity());
  }, afterMs);
}

function wake(holdMs = WAKE_MS) {
  if (previewing) return;
  fadeTo(1);
  rest(holdMs);
}

// Inst on the Nocturn shows / hides the window without taking focus from Live.
function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) {
    win.hide();
  } else {
    win.showInactive();
    applyOnTop();
    wake();
  }
}

// The script sends running counts; act only when they change, not on the first message.
let lastActivity = null;
let lastToggle = null;
function handleCounters(state) {
  if (typeof state.appToggle === 'number') {
    if (lastToggle !== null && state.appToggle !== lastToggle) toggleWindow();
    lastToggle = state.appToggle;
  }
  if (typeof state.activity === 'number') {
    if (lastActivity !== null && state.activity !== lastActivity) wake();
    lastActivity = state.activity;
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
          label: 'Always on Top',
          type: 'checkbox',
          checked: settings.alwaysOnTop,
          accelerator: 'CmdOrCtrl+T',
          click: (item) => setOnTop(item.checked),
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

function setOnTop(on) {
  settings.alwaysOnTop = on;
  saveSettings();
  applyOnTop();
  buildMenu();
  send('settings', settings);
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('settings:get', () => settings);
ipcMain.handle('settings:theme', (_e, theme) => {
  settings.theme = String(theme);
  saveSettings();
  return settings;
});
ipcMain.handle('window:on-top', (_e, on) => { setOnTop(Boolean(on)); return settings; });
ipcMain.handle('script:install', () => installScript());
ipcMain.handle('settings:opacity', (_e, value) => {
  settings.opacity = Math.min(1, Math.max(0.15, Number(value) || 1));
  saveSettings();
  return settings;
});
// While the slider is being dragged, show the chosen opacity so it can be judged.
ipcMain.on('window:preview-opacity', (_e, value) => {
  previewing = value !== null;
  if (previewing) {
    clearInterval(fadeTimer);
    clearTimeout(restTimer);
    shown = Math.min(1, Math.max(0.15, Number(value)));
    win.setOpacity(shown);
  } else if (hovering) {
    fadeTo(1);
  } else {
    rest(LEAVE_MS);
  }
});
ipcMain.on('window:pointer', (_e, inside) => {
  hovering = Boolean(inside);
  if (hovering) {
    if (!previewing) { clearTimeout(restTimer); fadeTo(1); }
  } else {
    rest(LEAVE_MS);
  }
});

// ---------------------------------------------------------------- app lifecycle
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { win.show(); win.focus(); wake(); }
  });
  app.whenReady().then(() => {
    loadSettings();
    buildMenu();
    createWindow();
    startListener();
    // Clicking the Dock icon brings a hidden window back.
    app.on('activate', () => {
      if (!win) createWindow();
      else if (!win.isVisible()) { win.show(); wake(); }
    });
  });
  app.on('window-all-closed', () => app.quit());
}
