/**
 * Hardened Electron 35 desktop shell for Everest Linux.
 *
 * Security invariants:
 * - Single-instance lock prevents conflicting tray/window sessions.
 * - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
 * - Strict CSP injected via `session.webRequest.onHeadersReceived`.
 * - Navigation and `window.open` locked strictly to local UI / `127.0.0.1` loopback.
 * - Zero telemetry, zero auto-update pings, zero bloat.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, Tray } from 'electron';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DAEMON_PORT = Number.parseInt(process.env['EVEREST_DAEMON_PORT'] ?? '13488', 10);
const DAEMON_URL = process.env['EVEREST_DAEMON_URL'] ?? `http://127.0.0.1:${DAEMON_PORT}`;
const START_MINIMIZED = process.argv.includes('--minimized');
const MOCK_MODE = process.argv.includes('--mock');

let mainWindow: BrowserWindow | null = null;
let splashWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let daemonProcess: ChildProcess | null = null;
let isQuitting = false;

const SVG_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#0d1317"/>
  <rect x="10" y="10" width="44" height="40" rx="9" fill="#141e28" stroke="#0094f2" stroke-width="3"/>
  <rect x="16" y="15" width="32" height="26" rx="5" fill="#0044ff" fill-opacity="0.28" stroke="#2c3e50" stroke-width="1.5"/>
  <path d="M23 23L30 28L23 33" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <path d="M33 34H41" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
  <rect x="18" y="54" width="28" height="3" rx="1.5" fill="#0094f2" fill-opacity="0.85"/>
</svg>`;

const SPLASH_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="420" height="220" viewBox="0 0 420 220">
  <rect x="2" y="2" width="416" height="216" rx="16" fill="#0d1317" stroke="#0094f2" stroke-opacity="0.55" stroke-width="2"/>
  <rect x="172" y="38" width="76" height="70" rx="14" fill="#141e28" stroke="#0094f2" stroke-width="3"/>
  <rect x="182" y="47" width="56" height="46" rx="8" fill="#0044ff" fill-opacity="0.28" stroke="#2c3e50" stroke-width="1.5"/>
  <path d="M195 62L206 70L195 78" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <path d="M212 79H225" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round"/>
  <rect x="184" y="114" width="52" height="4" rx="2" fill="#0094f2" fill-opacity="0.85"/>
  <text x="210" y="162" text-anchor="middle" fill="#f2f4f6" font-family="sans-serif" font-size="22" font-weight="600" letter-spacing="4">EVEREST LINUX</text>
  <text x="210" y="186" text-anchor="middle" fill="#6e757a" font-family="sans-serif" font-size="11" letter-spacing="2">INITIALIZING DAEMON…</text>
</svg>`)}`;

function checkDaemonHealth(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`${DAEMON_URL}/api/v1/health`, { timeout: 1000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function checkDaemonServesUi(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`${DAEMON_URL}/`, { timeout: 1000 }, (res) => {
      const ct = res.headers['content-type'] ?? '';
      res.resume();
      resolve(res.statusCode === 200 && ct.includes('text/html'));
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function findLocalUiIndex(): string | null {
  const candidates = [
    path.resolve(process.resourcesPath, 'ui/dist/index.html'),
    path.resolve(__dirname, '../../ui/dist/index.html'),
    path.resolve(__dirname, '../ui/dist/index.html'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

async function ensureDaemonRunning(): Promise<void> {
  if (await checkDaemonHealth()) {
    return;
  }

  const daemonCandidates = [
    path.resolve(process.resourcesPath, 'daemon/dist/everestd.bundle.mjs'),
    path.resolve(__dirname, '../../daemon/dist/everestd.bundle.mjs'),
    path.resolve(__dirname, '../../daemon/dist/bin.js'),
  ];
  const daemonEntry = daemonCandidates.find((p) => fs.existsSync(p));
  if (daemonEntry === undefined) {
    return;
  }

  const args = [daemonEntry, '--tcp', `127.0.0.1:${DAEMON_PORT}`, '--serve-ui'];
  if (MOCK_MODE) args.push('--mock');

  daemonProcess = spawn(process.execPath, args, {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'ignore',
    detached: false,
  });

  for (let i = 0; i < 30; i += 1) {
    if (await checkDaemonHealth()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
}

function getAutostartPath(): string {
  const configHome = process.env['XDG_CONFIG_HOME'] ?? path.join(os.homedir(), '.config');
  return path.join(configHome, 'autostart', 'everest-linux.desktop');
}

function writeAutostartEntry(enabled: boolean, minimized: boolean): boolean {
  if (process.platform !== 'linux') {
    return false;
  }
  const target = getAutostartPath();
  if (!enabled) {
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
    return true;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const execFlag = minimized ? ' --minimized' : '';
  const desktop = `[Desktop Entry]
Type=Application
Name=Everest Linux
Comment=Mountain Everest keyboard control center
Exec=${process.execPath}${execFlag}
Icon=everest-linux
Terminal=false
Categories=Utility;HardwareSettings;
X-GNOME-Autostart-enabled=true
`;
  fs.writeFileSync(target, desktop, { encoding: 'utf8', mode: 0o644 });
  return true;
}

function createSplash(): void {
  splashWindow = new BrowserWindow({
    width: 420,
    height: 220,
    frame: false,
    transparent: true,
    resizable: false,
    center: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  void splashWindow.loadURL(SPLASH_DATA_URL);
}

function createTray(): void {
  const icon = nativeImage.createFromDataURL(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SVG_ICON)}`,
  );
  tray = new Tray(icon.resize({ width: 22, height: 22 }));
  tray.setToolTip('Everest Linux');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Show Control Center',
        click: () => {
          if (mainWindow === null) return;
          mainWindow.show();
          mainWindow.focus();
        },
      },
      { type: 'separator' },
      {
        label: 'Quit Everest Linux',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', () => {
    if (mainWindow === null) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function isTrustedNavigationUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'file:') return true;
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

async function createMainWindow(): Promise<void> {
  const icon = nativeImage.createFromDataURL(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SVG_ICON)}`,
  );

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 1280,
    minHeight: 720,
    frame: false,
    show: false,
    backgroundColor: '#0d1317',
    icon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedNavigationUrl(targetUrl)) {
      event.preventDefault();
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray !== null) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (splashWindow !== null) {
      splashWindow.close();
      splashWindow = null;
    }
    if (!START_MINIMIZED) {
      mainWindow?.show();
    }
  });

  if (await checkDaemonServesUi()) {
    void mainWindow.loadURL(DAEMON_URL);
  } else {
    const localIndex = findLocalUiIndex();
    if (localIndex !== null) {
      void mainWindow.loadFile(localIndex);
    } else {
      void mainWindow.loadURL(DAEMON_URL);
    }
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize();
  });
  ipcMain.handle('window:toggle-maximize', () => {
    if (mainWindow === null) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('window:close', () => {
    mainWindow?.close();
  });
  ipcMain.handle('daemon:get-url', () => DAEMON_URL);
  ipcMain.handle('app:set-autostart', (_ev, enabled: boolean, minimized: boolean) =>
    writeAutostartEntry(enabled, minimized),
  );
  ipcMain.handle('dialog:open', async (_ev, filters?: { name: string; extensions: string[] }[]) => {
    if (mainWindow === null) return null;
    const opts: Electron.OpenDialogOptions =
      filters !== undefined ? { properties: ['openFile'], filters } : { properties: ['openFile'] };
    const res = await dialog.showOpenDialog(mainWindow, opts);
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });
  ipcMain.handle('dialog:save', async (_ev, defaultName: string) => {
    if (mainWindow === null) return null;
    const res = await dialog.showSaveDialog(mainWindow, { defaultPath: defaultName });
    return res.canceled ? null : res.filePath;
  });
}

function configureCsp(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const csp = [
      "default-src 'self'",
      `connect-src 'self' ${DAEMON_URL} ws://127.0.0.1:${DAEMON_PORT} http://127.0.0.1:* ws://127.0.0.1:*`,
      "img-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "object-src 'none'",
      "frame-ancestors 'none'",
    ].join('; ');

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow !== null) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app
    .whenReady()
    .then(async () => {
      configureCsp();
      registerIpcHandlers();
      if (!START_MINIMIZED) createSplash();
      await ensureDaemonRunning();
      createTray();
      await createMainWindow();
    })
    .catch(() => {
      app.quit();
    });

  app.on('before-quit', () => {
    isQuitting = true;
    if (daemonProcess !== null) {
      daemonProcess.kill('SIGTERM');
      daemonProcess = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && tray === null) {
      app.quit();
    }
  });
}
