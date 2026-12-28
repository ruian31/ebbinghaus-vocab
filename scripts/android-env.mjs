import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const ROOT_DIR = process.cwd();
export const ANDROID_DIR = path.join(ROOT_DIR, 'android');
export const APP_ID = 'app.ebbinghaus.vocab';
export const RELEASE_APP_ID = APP_ID;
export const DEBUG_APP_ID = `${APP_ID}.debug`;

export function resolveAndroidAppId(variant = 'debug') {
  return variant === 'release' ? RELEASE_APP_ID : DEBUG_APP_ID;
}

export function resolveMainActivityComponent(appId = APP_ID) {
  return `${appId}/${APP_ID}.MainActivity`;
}

export const MAIN_ACTIVITY = resolveMainActivityComponent(APP_ID);
export const LIVE_RELOAD_STATE_PATH = path.join(ANDROID_DIR, '.live-reload-state.json');
export const CAPACITOR_GENERATED_CONFIG_PATH = path.join(
  ANDROID_DIR,
  'app',
  'src',
  'main',
  'assets',
  'capacitor.config.json'
);
export const DEBUG_APK_PATH = path.join(
  ANDROID_DIR,
  'app',
  'build',
  'outputs',
  'apk',
  'debug',
  'app-debug.apk'
);
export const RELEASE_SIGNED_APK_PATH = path.join(
  ANDROID_DIR,
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk'
);
export const RELEASE_UNSIGNED_APK_PATH = path.join(
  ANDROID_DIR,
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release-unsigned.apk'
);
export const RELEASE_APK_PATH = RELEASE_UNSIGNED_APK_PATH;
export const KEYSTORE_PROPERTIES_PATH = path.join(ANDROID_DIR, 'keystore.properties');

const VIRTUAL_INTERFACE_PATTERNS = [
  /^lo$/i,
  /^docker/i,
  /^br-/i,
  /^veth/i,
  /^virbr/i,
  /^vmnet/i,
  /^vbox/i,
  /^tun/i,
  /^tap/i,
  /^utun/i,
  /^wg/i,
  /^tailscale/i,
  /^zt/i,
  /^podman/i,
  /^cni/i,
  /^flannel/i,
  /^kube/i,
];

const PREFERRED_INTERFACE_PATTERNS = [
  /^wlan/i,
  /^wlp/i,
  /^wi-?fi/i,
  /^en\d/i,
  /^eth/i,
  /^eno/i,
  /^enp/i,
  /^ens/i,
];

export function parseJavaMajorVersion(javaBin) {
  try {
    const res = spawnSync(javaBin, ['-version'], { encoding: 'utf8' });
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
    const match = combined.match(/version\s+"(\d+)/);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

export function findAndroidSdk() {
  const home = os.homedir();
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(home, 'Android', 'Sdk'),
    path.join(home, 'android-sdk'),
    '/opt/android-sdk',
    '/usr/lib/android-sdk',
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'platforms'))) {
      return dir;
    }
  }
  return null;
}

export function findJavaHome() {
  const home = os.homedir();
  const jdksDir = path.join(home, '.jdks');
  const discoveredJdks = fs.existsSync(jdksDir)
    ? fs
        .readdirSync(jdksDir)
        .map((name) => path.join(jdksDir, name))
        .filter((p) => fs.existsSync(path.join(p, 'bin', 'java')))
    : [];

  const jvmDir = '/usr/lib/jvm';
  const systemJvms = fs.existsSync(jvmDir)
    ? fs
        .readdirSync(jvmDir)
        .map((name) => path.join(jvmDir, name))
        .filter((p) => fs.existsSync(path.join(p, 'bin', 'java')))
    : [];

  const candidates = [
    process.env.JAVA_HOME,
    ...discoveredJdks,
    ...systemJvms,
    '/opt/android-studio/jbr',
  ].filter((p) => p && fs.existsSync(path.join(p, 'bin', 'java')));

  const ranked = candidates
    .map((dir) => ({
      dir,
      major: parseJavaMajorVersion(path.join(dir, 'bin', 'java')),
    }))
    .filter((item) => item.major >= 17);

  // 优先选择 Java 21 LTS（Capacitor 9 / AGP 8.13~9.x 最佳兼容），其次 22~24，再其次 25+，最后 17
  const preferred =
    ranked.find((r) => r.major === 21) ||
    ranked.find((r) => r.major >= 21 && r.major <= 24) ||
    ranked.find((r) => r.major > 24) ||
    ranked[0];

  return preferred || null;
}

export function ensureLocalProperties(sdkDir) {
  const localPropsPath = path.join(ANDROID_DIR, 'local.properties');
  const escaped = sdkDir.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
  fs.writeFileSync(localPropsPath, `sdk.dir=${escaped}\n`, 'utf8');
}

export function createAndroidEnv(sdkDir, javaInfo = null, extraEnv = {}) {
  const env = { ...process.env };
  // 默认清除 CAP_SERVER_URL，避免开发期环境变量意外泄露到离线包构建中
  delete env.CAP_SERVER_URL;

  const pathParts = [];
  if (javaInfo?.dir) {
    env.JAVA_HOME = javaInfo.dir;
    pathParts.push(path.join(javaInfo.dir, 'bin'));
  }
  if (sdkDir) {
    env.ANDROID_HOME = sdkDir;
    env.ANDROID_SDK_ROOT = sdkDir;
    pathParts.push(path.join(sdkDir, 'platform-tools'));
  }
  if (process.env.PATH) {
    pathParts.push(process.env.PATH);
  }
  env.PATH = pathParts.join(path.delimiter);

  for (const [key, value] of Object.entries(extraEnv)) {
    if (value === undefined || value === null) {
      delete env[key];
    } else {
      env[key] = String(value);
    }
  }
  return env;
}

export function runOrFail(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    ...options,
  });
  if (res.error) {
    console.error(`执行命令失败：${cmd} ${args.join(' ')} (${res.error.message})`);
    process.exit(1);
  }
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

export function parseAdbDevicesOutput(stdout) {
  const result = {
    online: [],
    unauthorized: [],
    offline: [],
    other: [],
  };

  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('List of devices') || line.startsWith('*')) {
      continue;
    }
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state] = parts;
    if (state === 'device') {
      result.online.push(serial);
    } else if (state === 'unauthorized') {
      result.unauthorized.push(serial);
    } else if (state === 'offline') {
      result.offline.push(serial);
    } else {
      result.other.push({ serial, state });
    }
  }

  return result;
}

export function listConnectedAdbDevices(env) {
  const res = spawnSync('adb', ['devices'], {
    cwd: ROOT_DIR,
    env,
    encoding: 'utf8',
  });
  if (res.error || res.status !== 0) {
    return {
      ok: false,
      error: res.error?.message || res.stderr?.trim() || '无法执行 adb devices',
      online: [],
      unauthorized: [],
      offline: [],
      other: [],
    };
  }
  return {
    ok: true,
    error: null,
    ...parseAdbDevicesOutput(res.stdout),
  };
}

export function resolveTargetDevice(env, requestedSerial = process.env.ANDROID_SERIAL?.trim() || '') {
  const devices = listConnectedAdbDevices(env);
  if (!devices.ok) {
    return { serial: null, devices, error: devices.error };
  }

  if (requestedSerial) {
    if (devices.online.includes(requestedSerial)) {
      return { serial: requestedSerial, devices, error: null };
    }
    return {
      serial: null,
      devices,
      error: `未找到在线设备 "${requestedSerial}"。当前在线设备：${devices.online.join(', ') || '无'}`,
    };
  }

  if (devices.online.length === 1) {
    return { serial: devices.online[0], devices, error: null };
  }

  if (devices.online.length > 1) {
    return {
      serial: null,
      devices,
      error: `检测到多台 Android 设备（${devices.online.join(', ')}），请使用 --device <serial> 指定目标设备。`,
    };
  }

  if (devices.unauthorized.length > 0) {
    return {
      serial: null,
      devices,
      error: `检测到未授权设备（${devices.unauthorized.join(', ')}），请在手机弹窗中点击“允许 USB 调试”后重试。`,
    };
  }

  if (devices.offline.length > 0) {
    return {
      serial: null,
      devices,
      error: `检测到离线设备（${devices.offline.join(', ')}），请重新插拔数据线或重启 adb 后重试。`,
    };
  }

  return { serial: null, devices, error: null };
}

export function isAppInstalled(env, serial, appId = DEBUG_APP_ID) {
  const args = serial
    ? ['-s', serial, 'shell', 'pm', 'path', appId]
    : ['shell', 'pm', 'path', appId];
  const res = spawnSync('adb', args, {
    cwd: ROOT_DIR,
    env,
    encoding: 'utf8',
  });
  return res.status === 0 && /package:/i.test(res.stdout || '');
}

export function setupAdbReverse(env, serial, port) {
  const args = serial
    ? ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`]
    : ['reverse', `tcp:${port}`, `tcp:${port}`];
  runOrFail('adb', args, { cwd: ROOT_DIR, env });
}

export function removeAdbReverse(env, serial, port) {
  const args = serial
    ? ['-s', serial, 'reverse', '--remove', `tcp:${port}`]
    : ['reverse', '--remove', `tcp:${port}`];
  spawnSync('adb', args, { cwd: ROOT_DIR, env, stdio: 'ignore' });
}

export function installApk(env, serial, apkPath) {
  const args = serial ? ['-s', serial, 'install', '-r', apkPath] : ['install', '-r', apkPath];
  runOrFail('adb', args, { cwd: ROOT_DIR, env });
}

export function launchAndroidApp(
  env,
  serial,
  { forceStop = false, appId = DEBUG_APP_ID } = {}
) {
  const prefix = serial ? ['-s', serial] : [];
  const mainActivity = resolveMainActivityComponent(appId);
  if (forceStop) {
    spawnSync('adb', [...prefix, 'shell', 'am', 'force-stop', appId], {
      cwd: ROOT_DIR,
      env,
      stdio: 'ignore',
    });
  }

  const startRes = spawnSync(
    'adb',
    [...prefix, 'shell', 'am', 'start', '-n', mainActivity],
    {
      cwd: ROOT_DIR,
      env,
      encoding: 'utf8',
    }
  );
  if (startRes.status === 0 && !/Error:/i.test(startRes.stderr || '')) {
    return;
  }

  runOrFail(
    'adb',
    [...prefix, 'shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1'],
    { cwd: ROOT_DIR, env }
  );
}

function isPrivateLanIpv4(address) {
  if (address.startsWith('192.168.') || address.startsWith('10.')) {
    return true;
  }
  const match = address.match(/^172\.(\d+)\./);
  if (match) {
    const second = Number(match[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

export function pickBestLanIpv4(networkInterfaces) {
  const candidates = [];

  for (const [name, entries] of Object.entries(networkInterfaces || {})) {
    if (!Array.isArray(entries)) continue;
    const isVirtual = VIRTUAL_INTERFACE_PATTERNS.some((re) => re.test(name));
    const isPreferred = PREFERRED_INTERFACE_PATTERNS.some((re) => re.test(name));

    for (const entry of entries) {
      const family = typeof entry.family === 'string' ? entry.family : String(entry.family);
      if (family !== 'IPv4' && family !== '4') continue;
      if (entry.internal) continue;
      if (!entry.address || entry.address.startsWith('169.254.')) continue;

      let score = 0;
      if (!isVirtual) score += 100;
      if (isPreferred) score += 40;
      if (isPrivateLanIpv4(entry.address)) score += 20;
      if (entry.address.startsWith('192.168.')) score += 10;

      candidates.push({ name, address: entry.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || null;
}

export function detectLanIpv4() {
  return pickBestLanIpv4(os.networkInterfaces());
}

export function resolveDevServerUrl({
  lan = false,
  host = '',
  port = 5173,
  url = '',
  lanIp = null,
}) {
  const normalizedUrl = url.trim().replace(/\/+$/, '');
  if (normalizedUrl) {
    let parsed;
    try {
      parsed = new URL(normalizedUrl);
    } catch {
      throw new Error(`无效的开发服务器地址：${normalizedUrl}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`开发服务器地址必须以 http:// 或 https:// 开头：${normalizedUrl}`);
    }
    const resolvedPort = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
    return {
      mode: 'custom',
      serverUrl: normalizedUrl,
      port: resolvedPort,
    };
  }

  const normalizedPort = Number(port);
  if (!Number.isInteger(normalizedPort) || normalizedPort < 1 || normalizedPort > 65535) {
    throw new Error(`无效的端口号：${port}`);
  }

  const normalizedHost = host.trim();
  if (lan || normalizedHost) {
    const resolvedHost = normalizedHost || lanIp;
    if (!resolvedHost) {
      throw new Error(
        '未能自动识别本机局域网 IPv4 地址，请通过 --host <本机IP> 手动指定（例如 --host 192.168.1.10）。'
      );
    }
    return {
      mode: 'lan',
      serverUrl: `http://${resolvedHost}:${normalizedPort}`,
      port: normalizedPort,
    };
  }

  return {
    mode: 'usb',
    serverUrl: `http://localhost:${normalizedPort}`,
    port: normalizedPort,
  };
}

function collectFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

export function computeNativeFingerprint(rootDir = ROOT_DIR) {
  const hash = crypto.createHash('sha256');

  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const nativeDeps = {};
      for (const field of ['dependencies', 'devDependencies']) {
        const deps = pkg[field] || {};
        for (const key of Object.keys(deps).sort()) {
          if (key.includes('capacitor')) {
            nativeDeps[`${field}:${key}`] = deps[key];
          }
        }
      }
      hash.update(JSON.stringify(nativeDeps));
    } catch {
      hash.update(fs.readFileSync(pkgPath));
    }
  }

  const watchedFiles = [
    path.join(rootDir, 'capacitor.config.ts'),
    path.join(rootDir, 'android', 'app', 'build.gradle'),
    path.join(rootDir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
    ...collectFilesRecursive(path.join(rootDir, 'android', 'app', 'src', 'main', 'java')),
    ...collectFilesRecursive(path.join(rootDir, 'android', 'app', 'src', 'debug')),
  ];

  for (const filePath of watchedFiles) {
    if (!fs.existsSync(filePath)) continue;
    hash.update(path.relative(rootDir, filePath));
    hash.update('\0');
    hash.update(fs.readFileSync(filePath));
    hash.update('\0');
  }

  return hash.digest('hex').slice(0, 12);
}

export function readLiveReloadState(statePath = LIVE_RELOAD_STATE_PATH) {
  if (!fs.existsSync(statePath)) {
    return { devices: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.devices && typeof parsed.devices === 'object') {
      return parsed;
    }
    return { devices: {} };
  } catch {
    return { devices: {} };
  }
}

export function writeLiveReloadState(state, statePath = LIVE_RELOAD_STATE_PATH) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

export function recordDeviceInstallState(serial, record, statePath = LIVE_RELOAD_STATE_PATH) {
  if (!serial) return;
  const state = readLiveReloadState(statePath);
  state.devices[serial] = {
    ...record,
    updatedAt: new Date().toISOString(),
  };
  writeLiveReloadState(state, statePath);
}

export function shouldRebuildDevShell({
  forceRebuild = false,
  appInstalled = false,
  deviceState = null,
  serverUrl,
  nativeFingerprint,
  appId = DEBUG_APP_ID,
}) {
  if (forceRebuild) {
    return { rebuild: true, reason: '已指定强制重装调试壳 APK' };
  }
  if (!appInstalled) {
    return { rebuild: true, reason: `设备上尚未安装开发版应用（${appId}）` };
  }
  if (!deviceState || deviceState.mode !== 'live-reload') {
    return { rebuild: true, reason: '设备当前开发版不是热重载调试壳（可能为离线调试包）' };
  }
  if (deviceState.appId && deviceState.appId !== appId) {
    return {
      rebuild: true,
      reason: `调试壳包名已变更（${deviceState.appId} -> ${appId}）`,
    };
  }
  if (deviceState.serverUrl !== serverUrl) {
    return {
      rebuild: true,
      reason: `热重载地址已变更（${deviceState.serverUrl || '无'} -> ${serverUrl}）`,
    };
  }
  if (deviceState.nativeFingerprint !== nativeFingerprint) {
    return { rebuild: true, reason: '检测到 Capacitor 插件或 Android 原生配置变更' };
  }
  return {
    rebuild: false,
    reason: '设备已安装匹配的调试壳 APK，跳过重新打包与安装',
  };
}

export function readGeneratedCapacitorServerUrl(configPath = CAPACITOR_GENERATED_CONFIG_PATH) {
  if (!fs.existsSync(configPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const url = parsed?.server?.url;
    return typeof url === 'string' && url.trim() ? url.trim() : null;
  } catch {
    return null;
  }
}

export function parseKeystoreProperties(content) {
  const result = {};
  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) {
      continue;
    }
    const separatorIdx = line.search(/[=:]/);
    if (separatorIdx <= 0) continue;
    const key = line.slice(0, separatorIdx).trim();
    const value = line.slice(separatorIdx + 1).trim();
    if (key) {
      result[key] = value;
    }
  }
  return result;
}

const RELEASE_SIGNING_FIELDS = [
  { env: 'ANDROID_KEYSTORE_FILE', prop: 'storeFile' },
  { env: 'ANDROID_KEYSTORE_PASSWORD', prop: 'storePassword' },
  { env: 'ANDROID_KEY_ALIAS', prop: 'keyAlias' },
  { env: 'ANDROID_KEY_PASSWORD', prop: 'keyPassword' },
];

export function resolveReleaseSigningConfig({
  androidDir = ANDROID_DIR,
  env = process.env,
  existsSync = fs.existsSync,
  readFileSync = fs.readFileSync,
} = {}) {
  const propsPath = path.join(androidDir, 'keystore.properties');
  const hasPropsFile = existsSync(propsPath);
  const props = hasPropsFile ? parseKeystoreProperties(readFileSync(propsPath, 'utf8')) : {};

  let usedEnv = false;
  let usedFile = false;
  const resolved = {};
  const missingFields = [];

  for (const field of RELEASE_SIGNING_FIELDS) {
    const envVal = typeof env[field.env] === 'string' ? env[field.env].trim() : '';
    const propVal = typeof props[field.prop] === 'string' ? props[field.prop].trim() : '';
    if (envVal) {
      resolved[field.prop] = envVal;
      usedEnv = true;
    } else if (propVal) {
      resolved[field.prop] = propVal;
      usedFile = true;
    } else {
      resolved[field.prop] = '';
      missingFields.push(field.prop);
    }
  }

  const anyProvided = usedEnv || usedFile;
  const source = usedEnv && usedFile
    ? '环境变量 + android/keystore.properties'
    : usedEnv
    ? '环境变量'
    : usedFile
    ? 'android/keystore.properties'
    : 'none';

  const keystorePath = resolved.storeFile
    ? path.isAbsolute(resolved.storeFile)
      ? resolved.storeFile
      : path.resolve(androidDir, resolved.storeFile)
    : null;
  const keystoreExists = Boolean(keystorePath && existsSync(keystorePath));

  return {
    configured: anyProvided && missingFields.length === 0 && keystoreExists,
    partiallyConfigured: anyProvided && (missingFields.length > 0 || !keystoreExists),
    source,
    propsPath,
    keystorePath,
    keystoreExists,
    missingFields,
  };
}

export function resolveBuiltReleaseApkPath({
  signedPath = RELEASE_SIGNED_APK_PATH,
  unsignedPath = RELEASE_UNSIGNED_APK_PATH,
  existsSync = fs.existsSync,
} = {}) {
  if (existsSync(signedPath)) {
    return { apkPath: signedPath, signed: true };
  }
  if (existsSync(unsignedPath)) {
    return { apkPath: unsignedPath, signed: false };
  }
  return { apkPath: null, signed: false };
}
