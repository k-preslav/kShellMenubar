const { app, BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');
const SoundMixer = require('native-sound-mixer').default;
const { DeviceType } = require('native-sound-mixer');
const { exec } = require('child_process');
const util = require('util');
const execAsync = util.promisify(exec);
const { spawn } = require('child_process');
const readline = require('readline');

const WM_NCACTIVATE = 0x0086;
const WM_ACTIVATE = 0x0006;

let nativeHooksReady = false;
let SetWindowSubclass = null;
let DefSubclassProc = null;
let alwaysActiveProc = null;
let flyoutActiveProc = null;

const ensureNativeHooks = () => {
  if (nativeHooksReady) return true;

  try {
    const koffi = require('koffi');
    const comctl32 = koffi.load('comctl32.dll');

    SetWindowSubclass = comctl32.func('bool __stdcall SetWindowSubclass(void* hWnd, void* pfnSubclass, uintptr_t uIdSubclass, uintptr_t dwRefData)');
    DefSubclassProc = comctl32.func('intptr_t __stdcall DefSubclassProc(void* hWnd, uint32 uMsg, uintptr_t wParam, intptr_t lParam)');

    const SubclassProcProto = koffi.proto('intptr_t __stdcall SubclassProcProto(void* hWnd, uint32 uMsg, uintptr_t wParam, intptr_t lParam, uintptr_t uIdSubclass, uintptr_t dwRefData)');
    const FlyoutSubclassProcProto = koffi.proto('intptr_t __stdcall FlyoutSubclassProcProto(void* hWnd, uint32 uMsg, uintptr_t wParam, intptr_t lParam, uintptr_t uIdSubclass, uintptr_t dwRefData)');

    alwaysActiveProc = koffi.register((hWnd, uMsg, wParam, lParam, uIdSubclass, dwRefData) => {
      if (uMsg === WM_NCACTIVATE) {
        if (!wParam) return 0;
        return DefSubclassProc(hWnd, uMsg, wParam, lParam);
      }
      if (uMsg === WM_ACTIVATE && (Number(wParam) & 0xFFFF) === 0) return 0;
      return DefSubclassProc(hWnd, uMsg, wParam, lParam);
    }, koffi.pointer(SubclassProcProto));

    flyoutActiveProc = koffi.register((hWnd, uMsg, wParam, lParam, uIdSubclass, dwRefData) => {
      if (uMsg === WM_NCACTIVATE) {
        if (!wParam) return 0;
        return DefSubclassProc(hWnd, uMsg, wParam, lParam);
      }
      return DefSubclassProc(hWnd, uMsg, wParam, lParam);
    }, koffi.pointer(FlyoutSubclassProcProto));

    nativeHooksReady = true;
    return true;
  } catch (error) {
    console.error('Failed to initialize native window hooks:', error);
    return false;
  }
};

const keepAlwaysActive = (win) => {
  if (!ensureNativeHooks()) return;
  if (!win || win.isDestroyed()) return;
  SetWindowSubclass(win.getNativeWindowHandle(), alwaysActiveProc, 1, 0);
};

const keepFlyoutActive = (win) => {
  if (!ensureNativeHooks()) return;
  if (!win || win.isDestroyed()) return;
  SetWindowSubclass(win.getNativeWindowHandle(), flyoutActiveProc, 1, 0);
};

const VISIBLE_HEIGHT = 33;
const WINDOW_HEIGHT = 37;
const DEFAULT_FLYOUT_WIDTH = 320;
const DEFAULT_FLYOUT_HEIGHT = 400;
const FLYOUT_MARGIN = 8;
const ANIM_OPEN_MS = 235;
const ANIM_CLOSE_MS = 150;
const ANIM_RESIZE_MS = 220;
const CONTENT_IN_MS = 200;
const CONTENT_OUT_MS = 0;

const DEFAULT_FLYOUT_POSITION = 'right';

const FLYOUT_LAYOUTS = {
  wifi: { width: 320, height: 420, position: 'right' },
  volume: { width: 320, height: 420, position: 'right' },
  battery: { width: 320, height: 84, position: 'right' },
  brightness: { width: 320, height: 420, position: 'right' },
  account: { width: 110, height: 140, position: 'left' },
};

let targetDisplay = null;

let mainWindow = null;
let flyoutWindow = null;
let currentFlyoutLayout = {
  width: DEFAULT_FLYOUT_WIDTH,
  height: DEFAULT_FLYOUT_HEIGHT,
  position: DEFAULT_FLYOUT_POSITION,
};
let flyoutVisible = false;
let currentType = null;
let animTimer = null;
let blurTimer = null;
let isAnimating = false;
let flyoutReady = false;
let pendingOpenRequest = null;

const normalizePosition = (position) => {
  if (position === 'left' || position === 'center' || position === 'right') {
    return position;
  }

  return DEFAULT_FLYOUT_POSITION;
};

const normalizeHeight = (height) => {
  if (typeof height !== 'number' || Number.isNaN(height)) {
    return DEFAULT_FLYOUT_HEIGHT;
  }

  return Math.max(80, Math.min(Math.round(height), 900));
};

const normalizeWidth = (width) => {
  if (typeof width !== 'number' || Number.isNaN(width)) {
    return DEFAULT_FLYOUT_WIDTH;
  }

  return Math.max(80, Math.min(Math.round(width), 900));
};

const resolveFlyoutLayout = (type, layoutOverrides = {}) => {
  const base = FLYOUT_LAYOUTS[type] || {};

  return {
    width: normalizeWidth(layoutOverrides.width ?? base.width),
    height: normalizeHeight(layoutOverrides.height ?? base.height),
    position: normalizePosition(layoutOverrides.position ?? base.position),
  };
};

const getHiddenY = (height) => {
  if (!targetDisplay) return 0;
  return targetDisplay.bounds.y + VISIBLE_HEIGHT - height - 100;
};

const getTargetY = () => {
  if (!targetDisplay) return 0;
  return targetDisplay.bounds.y + VISIBLE_HEIGHT + FLYOUT_MARGIN + 5;
};

const getFlyoutBounds = (layout, y) => ({
  x: getFlyoutX(layout),
  y,
  width: layout.width,
  height: layout.height,
});

const clearAnim = () => {
  if (animTimer) { clearInterval(animTimer); animTimer = null; }
};

const clearBlur = () => {
  if (blurTimer) { clearTimeout(blurTimer); blurTimer = null; }
};

const getFlyoutX = (layout = currentFlyoutLayout) => {
  if (!targetDisplay) return 0;

  const minX = targetDisplay.bounds.x + FLYOUT_MARGIN;
  const maxX = targetDisplay.bounds.x + targetDisplay.workAreaSize.width - layout.width - FLYOUT_MARGIN;

  let x = maxX;

  if (mainWindow) {
    const menubarBounds = mainWindow.getBounds();

    if (layout.position === 'left') {
      x = menubarBounds.x + FLYOUT_MARGIN;
    } else if (layout.position === 'center') {
      x = menubarBounds.x + Math.round((menubarBounds.width - layout.width) / 2);
    } else {
      x = menubarBounds.x + menubarBounds.width - layout.width - FLYOUT_MARGIN;
    }
  }

  return Math.max(minX, Math.min(x, maxX));
};

const setContent = (type) => {
  flyoutWindow.webContents.send('flyout-type', type);
};

const setContentVisible = (visible, options = {}) => {
  flyoutWindow.webContents.send('flyout-content-visible', { visible, ...options });
};

const animateBounds = (startBounds, endBounds, duration, easing, onDone, options = {}) => {
  clearAnim();
  isAnimating = true;
  const animateX = true;

  const start = Date.now();
  animTimer = setInterval(() => {
    if (!flyoutWindow) {
      clearAnim();
      return;
    }

    const t = Math.min((Date.now() - start) / duration, 1);
    const eased = easing(t);
    const nextBounds = {
      x: animateX ? Math.round(startBounds.x + (endBounds.x - startBounds.x) * eased) : endBounds.x,
      y: Math.round(startBounds.y + (endBounds.y - startBounds.y) * eased),
      width: Math.round(startBounds.width + (endBounds.width - startBounds.width) * eased),
      height: Math.round(startBounds.height + (endBounds.height - startBounds.height) * eased),
    };

    flyoutWindow.setBounds(nextBounds);

    if (t >= 1) {
      clearAnim();
      isAnimating = false;
      onDone?.();
    }
  }, 1);
};

const animateOpen = () => {
  const hiddenY = getHiddenY(currentFlyoutLayout.height);
  const targetY = getTargetY();
  const startBounds = getFlyoutBounds(currentFlyoutLayout, hiddenY);
  const endBounds = getFlyoutBounds(currentFlyoutLayout, targetY);

  flyoutWindow.setBounds(startBounds);
  animateBounds(startBounds, endBounds, ANIM_OPEN_MS, (t) => 1 - Math.pow(1 - t, 3));
};

const animateClose = (onDone) => {
  const startY = flyoutWindow.getBounds().y;
  const hiddenY = getHiddenY(currentFlyoutLayout.height);
  const startBounds = getFlyoutBounds(currentFlyoutLayout, startY);
  const endBounds = getFlyoutBounds(currentFlyoutLayout, hiddenY);

  animateBounds(startBounds, endBounds, ANIM_CLOSE_MS, (t) => t * t * t, () => {
    flyoutWindow.setAlwaysOnTop(false);
    onDone?.();
  });
};

const showFlyout = (type, layoutOverrides = {}) => {
  currentFlyoutLayout = resolveFlyoutLayout(type, layoutOverrides);

  if (!flyoutReady) {
    pendingOpenRequest = { type, layoutOverrides };
    return;
  }

  clearBlur();
  flyoutWindow.setAlwaysOnTop(true, 'floating');
  currentType = type;
  flyoutWindow.setBounds(getFlyoutBounds(currentFlyoutLayout, getHiddenY(currentFlyoutLayout.height)));
  flyoutWindow.show();
  flyoutWindow.focus();
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  flyoutVisible = true;
  animateOpen();
  setTimeout(() => {
    setContent(type);
  }, CONTENT_IN_MS);
};

const hideFlyout = () => {
  clearBlur();
  if (!flyoutWindow || !flyoutVisible) return;
  setContentVisible(false);
  flyoutWindow.setAlwaysOnTop(false);
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  setTimeout(() => {
    animateClose(() => {
      flyoutWindow?.hide();
      flyoutVisible = false;
      currentType = null;
    });
  }, CONTENT_OUT_MS);
};

const switchFlyout = (type, layoutOverrides = {}) => {
  clearBlur();
  const nextLayout = resolveFlyoutLayout(type, layoutOverrides);
  const endBounds = getFlyoutBounds(nextLayout, getTargetY());
  const currentBounds = flyoutWindow.getBounds();
  const startBounds = { ...currentBounds, x: endBounds.x };

  flyoutWindow.setBounds(startBounds);
  currentFlyoutLayout = nextLayout;
  currentType = type;
  flyoutWindow.focus();
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  setContentVisible(false, { immediate: true });

  animateBounds(startBounds, endBounds, ANIM_RESIZE_MS, (t) => 1 - Math.pow(1 - t, 3), () => {
    setContent(type);
    setContentVisible(true);
  }, { animateX: false });
};

const createFlyoutWindow = () => {
  flyoutWindow = new BrowserWindow({
    width: currentFlyoutLayout.width,
    height: currentFlyoutLayout.height,
    x: getFlyoutX(currentFlyoutLayout),
    y: getHiddenY(currentFlyoutLayout.height),
    frame: false,
    skipTaskbar: true,
    resizable: false,
    focusable: true,
    backgroundMaterial: 'mica',
    experimentalFeatures: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: false,
      contextIsolation: true,
    },
  });

  if (typeof MAIN_WINDOW_VITE_DEV_SERVER_URL !== 'undefined') {
    flyoutWindow.loadURL(`${MAIN_WINDOW_VITE_DEV_SERVER_URL}?flyout=1`);
  } else {
    flyoutWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
      { query: { flyout: '1' } }
    );
  }

  flyoutWindow.webContents.on('did-finish-load', () => {
    // keepFlyoutActive(flyoutWindow); // Disabled to allow pointer events (slider drag)
    flyoutWindow.setBounds(getFlyoutBounds(currentFlyoutLayout, getHiddenY(currentFlyoutLayout.height)));
    flyoutWindow.showInactive();
    setTimeout(() => {
      flyoutWindow?.hide();
      flyoutReady = true;
      if (pendingOpenRequest) {
        showFlyout(pendingOpenRequest.type, pendingOpenRequest.layoutOverrides);
        pendingOpenRequest = null;
      }
    }, 50);
  });

  flyoutWindow.on('blur', () => {
    flyoutWindow.setAlwaysOnTop(true, 'floating');
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    clearBlur();
    if (isAnimating) {
      blurTimer = setTimeout(hideFlyout, ANIM_OPEN_MS + 50);
      return;
    }
    blurTimer = setTimeout(hideFlyout, 100);
  });

  flyoutWindow.on('closed', () => {
    flyoutWindow = null;
    flyoutVisible = false;
    currentType = null;
  });
};

ipcMain.on('open-flyout', (_, payload) => {
  const type = payload?.type;
  const layoutOverrides = payload?.layout ?? {
    width: payload?.width,
    height: payload?.height,
    position: payload?.position,
  };

  if (!type) return;

  clearBlur();
  if (isAnimating) return;

  if (!flyoutWindow) {
    createFlyoutWindow();
  }

  if (flyoutVisible) {
    if (currentType === type) {
      hideFlyout();
      return;
    }

    const nextLayout = resolveFlyoutLayout(type, layoutOverrides);
    const positionChanged = nextLayout.position !== currentFlyoutLayout.position;

    if (positionChanged) {
      setContentVisible(false, { immediate: true });
      animateClose(() => {
        flyoutWindow?.hide();
        flyoutVisible = false;
        currentType = null;
        showFlyout(type, layoutOverrides);
      });
    } else {
      switchFlyout(type, layoutOverrides);
    }
    return;
  }

  broadcastBattery();
  showFlyout(type, layoutOverrides);
});

// --- BATTERY INFO HANDLER ---
const getBatteryInfo = async () => {
  return new Promise((resolve) => {
    const cmd = `powershell -command "Get-CimInstance -ClassName Win32_Battery | Select-Object EstimatedChargeRemaining, BatteryStatus | ConvertTo-Json"`;
    
    exec(cmd, (err, stdout) => {
      if (err || !stdout) {
        return resolve({ percent: null, status: null });
      }
      try {
        const data = JSON.parse(stdout);
        const info = Array.isArray(data) ? data[0] : data;
        
        resolve({
          percent: info.EstimatedChargeRemaining ?? null,
          status: info.BatteryStatus ?? null
        });
      } catch (e) {
        resolve({ percent: null, status: null });
      }
    });
  });
};
const broadcastBattery = async () => {
  const info = await getBatteryInfo();
  mainWindow?.webContents.send('battery-update', info);
  flyoutWindow?.webContents.send('battery-update', info);
};
setInterval(broadcastBattery, 60000);
ipcMain.handle('get-battery-info', async () => {
  return await getBatteryInfo();
});

// --- AUDIO CONTROLLER IPC HANDLERS ---
const iconCache = new Map();
const pendingIconRequests = new Map();
const chromiumExecutables = new Set(['chrome', 'msedge', 'brave', 'opera', 'vivaldi']);

const toTitleCase = (value) => value
  .replace(/[-_]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/\b\w/g, char => char.toUpperCase());

const escapePowerShellString = (value) => String(value).replace(/'/g, "''");

const deriveDisplayName = (fullPath, sessionName) => {
  const parsedPath = path.parse(fullPath);
  const executableName = parsedPath.name.toLowerCase();
  const trimmedSessionName = typeof sessionName === 'string' ? sessionName.trim() : '';

  if (trimmedSessionName && trimmedSessionName.toLowerCase() !== executableName) {
    return trimmedSessionName;
  }

  if (chromiumExecutables.has(executableName)) {
    const parentDir = path.basename(path.dirname(fullPath));
    const grandparentDir = path.basename(path.dirname(path.dirname(fullPath)));
    const candidate = parentDir.toLowerCase() === 'application' ? grandparentDir : parentDir;

    if (candidate && candidate.toLowerCase() !== executableName) {
      return toTitleCase(candidate);
    }
  }

  return toTitleCase(parsedPath.name);
};

const psScript = `
  Add-Type -AssemblyName System.Drawing
  while ($true) {
    $reqPath = [Console]::In.ReadLine()
    if ([string]::IsNullOrWhiteSpace($reqPath)) { continue }
    try {
      $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($reqPath)
      if ($icon) {
        $bitmap = $icon.ToBitmap()
        $stream = New-Object System.IO.MemoryStream
        $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
        [Console]::Out.WriteLine("$reqPath|" + [Convert]::ToBase64String($stream.ToArray()))
        $stream.Dispose()
        $bitmap.Dispose()
      } else {
        [Console]::Out.WriteLine("$reqPath|ERROR")
      }
    } catch {
      [Console]::Out.WriteLine("$reqPath|ERROR")
    }
  }
`;

const encodedCommand = Buffer.from(psScript, 'utf16le').toString('base64');
const psProcess = spawn('powershell', ['-NoProfile', '-EncodedCommand', encodedCommand], {
  windowsHide: true
});

// 2. Listen for PowerShell sending the base64 images back
const rl = readline.createInterface({
  input: psProcess.stdout,
  terminal: false
});

rl.on('line', (line) => {
  const delimIndex = line.indexOf('|');
  if (delimIndex === -1) return;
  
  const reqPath = line.substring(0, delimIndex);
  const base64 = line.substring(delimIndex + 1);

  let iconDataUrl = null;
  if (base64 !== 'ERROR') {
    iconDataUrl = `data:image/png;base64,${base64}`;
    iconCache.set(reqPath, iconDataUrl); // Cache it forever
  }

  // Resolve EVERY duplicate request that was waiting for this image
  if (pendingIconRequests.has(reqPath)) {
    const resolvers = pendingIconRequests.get(reqPath);
    for (const resolve of resolvers) {
      resolve(iconDataUrl);
    }
    pendingIconRequests.delete(reqPath);
  }
});

// 3. Your completely rewritten, fast function
const getFileIconDataUrl = async (fullPath) => {
  if (!fullPath) return null;

  const normalizedPath = path.normalize(fullPath);

  // Instant return if we already have it
  if (iconCache.has(normalizedPath)) {
    return iconCache.get(normalizedPath);
  }

  return new Promise((resolve) => {
    // If we are already asking for this icon, just wait in line
    if (pendingIconRequests.has(normalizedPath)) {
      pendingIconRequests.get(normalizedPath).push(resolve);
      return;
    }

    // New request: Create the waiting list and ask PowerShell for it
    pendingIconRequests.set(normalizedPath, [resolve]);
    psProcess.stdin.write(normalizedPath + '\n');
  });
};

ipcMain.handle('get-audio-sessions', async () => {
  const device = SoundMixer.getDefaultDevice(DeviceType.RENDER);
  if (!device) return { master: null, sessions: [] };

  const master = {
    volume: Math.round(device.volume * 100),
    mute: device.mute
  };

  const sessionsMap = new Map();
  const importantApps = ['chrome', 'helium', 'firefox', 'msedge', 'spotify', 'discord', 'brave', 'opera'];
  const excludedApps = ['flow.launcher', 'blip', 'flowlauncher'];

  for (const session of device.sessions) {
    if (!session.appName) continue;

    const fullPath = path.normalize(session.appName);
    const executableName = path.parse(fullPath).name.toLowerCase();
    const sessionKey = fullPath.toLowerCase();

    if (excludedApps.some(ex => fullPath.toLowerCase().includes(ex) || executableName.includes(ex))) continue;

    if (!sessionsMap.has(sessionKey)) {
      const base64Icon = await getFileIconDataUrl(fullPath);

      sessionsMap.set(sessionKey, {
        appName: fullPath,
        key: sessionKey,
        name: deriveDisplayName(fullPath, session.name),
        volume: Math.round(session.volume * 100),
        mute: session.mute,
        icon: base64Icon,
        isImportant: importantApps.some(important => fullPath.toLowerCase().includes(important) || executableName.includes(important))
      });
    }
  }

  // Sort: Important apps first, then by name
  const sessions = Array.from(sessionsMap.values()).sort((a, b) => {
    if (a.isImportant && !b.isImportant) return -1;
    if (!a.isImportant && b.isImportant) return 1;
    return a.appName.localeCompare(b.appName);
  });

  return { master, sessions };
});

ipcMain.on('set-master-volume', (event, { volume }) => {
  const device = SoundMixer.getDefaultDevice(DeviceType.RENDER);
  if (device) device.volume = volume / 100;
});

ipcMain.on('toggle-master-mute', () => {
  const device = SoundMixer.getDefaultDevice(DeviceType.RENDER);
  if (device) device.mute = !device.mute;
});

ipcMain.on('set-app-volume', (event, { appName, volume }) => {
  const device = SoundMixer.getDefaultDevice(DeviceType.RENDER);
  if (!device) return;

  const matchingSessions = device.sessions.filter(session => {
    if (!session.appName) return false;
    return path.normalize(session.appName).toLowerCase() === String(appName).toLowerCase();
  });

  matchingSessions.forEach(session => {
    session.volume = volume / 100;
  });
});

ipcMain.on('toggle-app-mute', (event, { appName }) => {
  const device = SoundMixer.getDefaultDevice(DeviceType.RENDER);
  if (!device) return;

  const matchingSessions = device.sessions.filter(session => {
    if (!session.appName) return false;
    return path.normalize(session.appName).toLowerCase() === String(appName).toLowerCase();
  });

  if (matchingSessions.length === 0) {
    return;
  }

  const nextMute = !matchingSessions.every(session => session.mute);
  matchingSessions.forEach(session => {
    session.mute = nextMute;
  });
});

const createWindow = () => {
  const { width } = targetDisplay.workAreaSize;

  mainWindow = new BrowserWindow({
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y - (WINDOW_HEIGHT - VISIBLE_HEIGHT),
    width: width,
    height: WINDOW_HEIGHT,
    backgroundMaterial: 'acrylic',
    skipTaskbar: true,
    type: 'toolbar',
    frame: false,
    titleBarStyle: 'hidden',
    thickFrame: false,
    resizable: false,
    transparent: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: false,
      contextIsolation: true,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true);
  mainWindow.setMenu(null);

  if (typeof MAIN_WINDOW_VITE_DEV_SERVER_URL !== 'undefined') {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }

  mainWindow.webContents.on('did-finish-load', () => {
    keepAlwaysActive(mainWindow);
  });
};

app.on('ready', () => {
  targetDisplay = screen.getPrimaryDisplay();

  createWindow();
});