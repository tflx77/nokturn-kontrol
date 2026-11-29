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
let settings = { theme: 'studio', alwaysOnTop: true, bounds: null };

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
  // 'floating' keeps it above Live, and visibleOnFullScreen keeps it there when Live is full screen.
  win.setAlwaysOnTop(settings.alwaysOnTop, 'floating');
  win.setVisibleOnAllWorkspaces(settings.alwaysOnTop, { visibleOnFullScreen: true });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// ---------------------------------------------------------------- UDP listener
function startListener() {
  const socket = dgram.createSocket('udp4');
  socket.on('message', (msg) => {
    try {
      send('state', JSON.parse(msg.toString('utf8')));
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

// ---------------------------------------------------------------- app lifecycle
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { win.show(); win.focus(); }
  });
  app.whenReady().then(() => {
    loadSettings();
    buildMenu();
    createWindow();
    startListener();
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}
