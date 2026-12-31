import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  protocol,
  screen,
  shell,
  Tray,
} from 'electron';
import { handleAiProxyRequest } from '../worker/ai-proxy.mjs';
import { handleTtsProxyRequest } from '../worker/tts-proxy.mjs';
import { handleReleaseProxyRequest } from '../worker/release-proxy.mjs';
import { createDesktopUpdater } from './updater.mjs';
import { createElectronOtaUpdater } from './otaUpdater.mjs';
import {
  APP_HOST,
  APP_ORIGIN,
  APP_SCHEME,
  createAppProtocolHandler,
} from './protocolHandler.mjs';
import {
  clampWindowBounds,
  DEFAULT_DESKTOP_PREFS,
  DEFAULT_WINDOW_STATE,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  readJsonFileSafe,
  writeJsonFileSafe,
} from './windowState.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(APP_ROOT, 'dist');
const DEV_SERVER_URL = (process.env.ELECTRON_RENDERER_URL || '').trim();
const TOGGLE_SHORTCUT = 'Alt+Shift+E';
const AUTOSTART_FILENAME = 'ebbinghaus-vocab.desktop';

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;
let tray = null;
let isQuitting = false;
let desktopPrefs = { ...DEFAULT_DESKTOP_PREFS };
let saveBoundsTimer = null;
let desktopUpdater = null;
let desktopOtaUpdater = null;

function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function getPrefsPath() {
  return path.join(app.getPath('userData'), 'desktop-prefs.json');
}

function resolveAssetIcon(filename) {
  const candidates = [
    path.join(DIST_DIR, filename),
    path.join(APP_ROOT, 'public', filename),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return filePath;
    }
  }
  return '';
}

function getLinuxAutostartPath() {
  const xdgConfigHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdgConfigHome, 'autostart', AUTOSTART_FILENAME);
}

function syncLinuxAutostart(enabled) {
  if (process.platform !== 'linux') return;
  const autostartPath = getLinuxAutostartPath();
  try {
    if (!enabled) {
      if (fs.existsSync(autostartPath)) {
        fs.unlinkSync(autostartPath);
      }
      return;
    }
    const execPath = process.env.APPIMAGE || process.execPath;
    const escapedExec = /\s/.test(execPath) ? `"${execPath}"` : execPath;
    const content = [
      '[Desktop Entry]',
      'Type=Application',
      'Version=1.0',
      'Name=艾宾浩斯背单词',
      'Comment=基于艾宾浩斯遗忘曲线的跨端背单词应用',
      `Exec=${escapedExec} --hidden`,
      'Icon=ebbinghaus-vocab',
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      '',
    ].join('\n');
    fs.mkdirSync(path.dirname(autostartPath), { recursive: true });
    fs.writeFileSync(autostartPath, content, 'utf8');
  } catch {
    // 忽略自启目录权限异常
  }
}

function applyLaunchAtLogin(enabled) {
  if (process.platform === 'linux') {
    syncLinuxAutostart(enabled);
    return;
  }
  try {
    if (process.platform === 'win32') {
      app.setLoginItemSettings({
        openAtLogin: Boolean(enabled),
        args: ['--hidden'],
      });
      return;
    }
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
  } catch {
    // ignore unsupported environments
  }
}

function persistPrefs(nextPartial) {
  desktopPrefs = {
    ...desktopPrefs,
    ...nextPartial,
  };
  writeJsonFileSafe(getPrefsPath(), desktopPrefs);
  if (Object.prototype.hasOwnProperty.call(nextPartial, 'launchAtLogin')) {
    applyLaunchAtLogin(Boolean(desktopPrefs.launchAtLogin));
  }
  rebuildTrayMenu();
  return desktopPrefs;
}

function showAndFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow(false);
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
  rebuildTrayMenu();
}

function hideWindowToTray() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.hide();
  rebuildTrayMenu();
}

function toggleWindowVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow(false);
    return;
  }
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    hideWindowToTray();
  } else {
    showAndFocusWindow();
  }
}

function navigateWindow(routePath) {
  showAndFocusWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const targetOrigin = DEV_SERVER_URL ? new URL(DEV_SERVER_URL).origin : APP_ORIGIN;
  void mainWindow.loadURL(`${targetOrigin}${routePath}`);
}

function rebuildTrayMenu() {
  if (!tray) return;
  const isVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());

  const contextMenu = Menu.buildFromTemplate([
    {
      label: isVisible ? `隐藏到托盘 (${TOGGLE_SHORTCUT})` : `显示主窗口 (${TOGGLE_SHORTCUT})`,
      click: () => {
        if (isVisible) {
          hideWindowToTray();
        } else {
          showAndFocusWindow();
        }
      },
    },
    {
      label: '开始背词',
      click: () => navigateWindow('/'),
    },
    {
      label: '检查更新',
      click: () => {
        showAndFocusWindow();
        void desktopUpdater?.check({ forceRefresh: true, userInitiated: true });
      },
    },
    { type: 'separator' },
    {
      label: '关闭窗口时最小化到托盘',
      type: 'checkbox',
      checked: Boolean(desktopPrefs.closeToTray),
      click: (item) => {
        persistPrefs({ closeToTray: item.checked });
      },
    },
    {
      label: '开机自动启动',
      type: 'checkbox',
      checked: Boolean(desktopPrefs.launchAtLogin),
      click: (item) => {
        persistPrefs({ launchAtLogin: item.checked });
      },
    },
    { type: 'separator' },
    {
      label: '退出艾宾浩斯背单词',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

function setupTray() {
  const iconPath = resolveAssetIcon('pwa-192x192.png') || resolveAssetIcon('pwa-512x512.png');
  const baseImage = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  const traySize = process.platform === 'win32' ? 32 : 22;
  const trayIcon = baseImage.isEmpty()
    ? baseImage
    : baseImage.resize({ width: traySize, height: traySize, quality: 'best' });

  tray = new Tray(trayIcon);
  tray.setToolTip('艾宾浩斯背单词');
  tray.on('click', () => {
    toggleWindowVisibility();
  });
  tray.on('double-click', () => {
    showAndFocusWindow();
  });
  rebuildTrayMenu();
}

function scheduleSaveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (saveBoundsTimer) {
    clearTimeout(saveBoundsTimer);
  }
  saveBoundsTimer = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    writeJsonFileSafe(getWindowStatePath(), {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized,
    });
  }, 250);
}

function isAllowedInternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === `${APP_SCHEME}:` && parsed.host === APP_HOST) {
      return true;
    }
    if (DEV_SERVER_URL) {
      return parsed.origin === new URL(DEV_SERVER_URL).origin;
    }
  } catch {
    return false;
  }
  return false;
}

function createMainWindow(startHidden) {
  const workAreas = screen.getAllDisplays().map((d) => d.workArea);
  const saved = readJsonFileSafe(getWindowStatePath(), DEFAULT_WINDOW_STATE);
  const bounds = clampWindowBounds(saved, workAreas);
  const iconPath = resolveAssetIcon('pwa-512x512.png') || resolveAssetIcon('pwa-192x192.png');
  const windowIcon = iconPath ? nativeImage.createFromPath(iconPath) : undefined;

  mainWindow = new BrowserWindow({
    title: '艾宾浩斯背单词',
    width: bounds.width,
    height: bounds.height,
    ...(typeof bounds.x === 'number' && typeof bounds.y === 'number'
      ? { x: bounds.x, y: bounds.y }
      : {}),
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0d11' : '#f6f7f9',
    icon: windowIcon && !windowIcon.isEmpty() ? windowIcon : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (bounds.isMaximized) {
      mainWindow.maximize();
    }
    if (!startHidden) {
      mainWindow.show();
    }
    rebuildTrayMenu();
  });

  mainWindow.on('resize', scheduleSaveWindowState);
  mainWindow.on('move', scheduleSaveWindowState);
  mainWindow.on('maximize', scheduleSaveWindowState);
  mainWindow.on('unmaximize', scheduleSaveWindowState);
  mainWindow.on('show', rebuildTrayMenu);
  mainWindow.on('hide', rebuildTrayMenu);

  mainWindow.on('close', (event) => {
    if (!isQuitting && desktopPrefs.closeToTray && tray) {
      event.preventDefault();
      hideWindowToTray();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    rebuildTrayMenu();
  });

  // 外部链接统一用系统默认浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !isAllowedInternalUrl(url)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedInternalUrl(url)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) {
        void shell.openExternal(url);
      }
    }
  });

  // 快捷键支持：Ctrl+Q 彻底退出；开发模式支持 F12 / Ctrl+Shift+I
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if ((input.control || input.meta) && input.key.toLowerCase() === 'q') {
      event.preventDefault();
      isQuitting = true;
      app.quit();
      return;
    }
    if (
      DEV_SERVER_URL &&
      (input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i'))
    ) {
      event.preventDefault();
      mainWindow?.webContents.toggleDevTools();
    }
  });

  const entryUrl = DEV_SERVER_URL || `${APP_ORIGIN}/`;
  void mainWindow.loadURL(entryUrl);
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:get-version', () => app.getVersion());
  ipcMain.handle('desktop:get-prefs', () => desktopPrefs);
  ipcMain.handle('desktop:update-prefs', (_event, partial) => {
    if (!partial || typeof partial !== 'object') return desktopPrefs;
    const sanitized = {};
    if (typeof partial.closeToTray === 'boolean') {
      sanitized.closeToTray = partial.closeToTray;
    }
    if (typeof partial.launchAtLogin === 'boolean') {
      sanitized.launchAtLogin = partial.launchAtLogin;
    }
    return persistPrefs(sanitized);
  });
  ipcMain.handle('desktop:show-window', () => showAndFocusWindow());
  ipcMain.handle('desktop:hide-to-tray', () => hideWindowToTray());
  ipcMain.handle('desktop:update-get-state', () => desktopUpdater?.getState() ?? null);
  ipcMain.handle('desktop:update-check', (_event, options) =>
    desktopUpdater?.check(options) ?? null
  );
  ipcMain.handle('desktop:update-download', () => desktopUpdater?.download() ?? null);
  ipcMain.handle('desktop:update-cancel', () => desktopUpdater?.cancelDownload() ?? null);
  ipcMain.handle('desktop:update-install', () =>
    desktopUpdater?.installAndRestart() ?? { ok: false, error: '更新服务未就绪' }
  );
  ipcMain.handle('desktop:update-open-file', () =>
    desktopUpdater?.openDownloadedFile() ?? { ok: false, error: '更新服务未就绪' }
  );
  ipcMain.handle('desktop:update-show-folder', () =>
    desktopUpdater?.showDownloadedInFolder() ?? { ok: false }
  );
  ipcMain.handle('desktop:ota-get-state', () => desktopOtaUpdater?.getState() ?? null);
  ipcMain.handle('desktop:ota-check', (_event, options) =>
    desktopOtaUpdater?.checkAndDownload(options || {}) ?? { status: 'error', errorMessage: '热更新服务未就绪' }
  );
  ipcMain.handle('desktop:ota-apply', () =>
    desktopOtaUpdater?.applyNow() ?? { ok: false, error: '热更新服务未就绪' }
  );
  ipcMain.handle('desktop:ota-confirm-ready', () =>
    desktopOtaUpdater?.confirmReady() ?? null
  );
  ipcMain.handle('desktop:ota-rollback', () =>
    desktopOtaUpdater?.rollbackToBuiltIn() ?? { ok: false, error: '热更新服务未就绪' }
  );
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusWindow();
  });

  app.whenReady().then(async () => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('app.ebbinghaus.vocab');
    }
    Menu.setApplicationMenu(null);

    desktopPrefs = readJsonFileSafe(getPrefsPath(), DEFAULT_DESKTOP_PREFS);
    if (process.platform === 'linux') {
      const hasAutostartFile = fs.existsSync(getLinuxAutostartPath());
      if (hasAutostartFile !== desktopPrefs.launchAtLogin) {
        desktopPrefs.launchAtLogin = hasAutostartFile;
      }
    } else if (process.platform === 'win32') {
      try {
        const loginSettings = app.getLoginItemSettings({ args: ['--hidden'] });
        if (typeof loginSettings.openAtLogin === 'boolean') {
          desktopPrefs.launchAtLogin = loginSettings.openAtLogin;
        }
      } catch {
        // ignore unsupported environments
      }
    }

    if (!DEV_SERVER_URL) {
      let nativeApiVersion = 1;
      try {
        const otaCfg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'ota.config.json'), 'utf8'));
        const parsedApi = Number(otaCfg?.nativeApiVersion);
        if (Number.isInteger(parsedApi) && parsedApi > 0) {
          nativeApiVersion = parsedApi;
        }
      } catch {
        // default to 1
      }

      desktopOtaUpdater = createElectronOtaUpdater({
        userDataDir: app.getPath('userData'),
        distDir: DIST_DIR,
        nativeVersion: app.getVersion(),
        nativeApiVersion,
        onReloadWindow: async () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            await mainWindow.loadURL(`${APP_ORIGIN}/`);
          }
        },
      });
      await desktopOtaUpdater.initOnBoot();

      protocol.handle(
        APP_SCHEME,
        createAppProtocolHandler({
          distDir: DIST_DIR,
          getOtaDir: () => desktopOtaUpdater?.getActiveOtaDir() ?? null,
          handleAiProxy: handleAiProxyRequest,
          handleTtsProxy: handleTtsProxyRequest,
          handleReleaseProxy: handleReleaseProxyRequest,
        })
      );
    }

    desktopUpdater = createDesktopUpdater({
      app,
      shell,
      getMainWindow: () => mainWindow,
      onBeforeQuitForUpdate: () => {
        isQuitting = true;
      },
      onCancelQuitForUpdate: () => {
        isQuitting = false;
      },
    });

    registerIpcHandlers();
    setupTray();

    try {
      globalShortcut.register(TOGGLE_SHORTCUT, () => {
        toggleWindowVisibility();
      });
    } catch {
      // 快捷键被系统或其他软件占用时静默忽略
    }

    const startHidden = process.argv.includes('--hidden');
    createMainWindow(startHidden);
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (!desktopPrefs.closeToTray || isQuitting) {
      app.quit();
    }
  });
}
