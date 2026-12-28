import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  ANDROID_DIR,
  DEBUG_APK_PATH,
  DEBUG_APP_ID,
  RELEASE_APP_ID,
  ROOT_DIR,
  computeNativeFingerprint,
  createAndroidEnv,
  detectLanIpv4,
  ensureLocalProperties,
  findAndroidSdk,
  findJavaHome,
  installApk,
  isAppInstalled,
  launchAndroidApp,
  readGeneratedCapacitorServerUrl,
  readLiveReloadState,
  recordDeviceInstallState,
  removeAdbReverse,
  resolveDevServerUrl,
  resolveTargetDevice,
  runOrFail,
  setupAdbReverse,
  shouldRebuildDevShell,
} from './android-env.mjs';

function printHelp() {
  console.log(`Android 真机热重载开发工具（Live Reload）

用法：
  npm run android:dev                 USB 数据线 + adb reverse（默认，指向 http://localhost:5173）
  npm run android:dev:lan             局域网 Wi-Fi 无线热重载（自动识别本机局域网 IP）

可选参数：
  --lan                               启用局域网 Wi-Fi 模式（拔掉 USB 也能实时刷新）
  --port <端口>                       指定 Vite 开发端口（默认 5173）
  --host <IP>                         手动指定局域网 IP（自动启用 --lan）
  --url <完整URL>                     自定义 CAP_SERVER_URL（如内网穿透地址）
  --device <serial>                   多台手机连接时指定 adb 设备序列号
  --rebuild / --install               强制重新打包并安装调试壳 APK
  --no-install                        跳过 APK 检查与安装，仅配置转发并启动 Vite
  -h, --help                          显示此帮助信息

提示：
  1. 开发版使用独立包名 ${DEBUG_APP_ID}，可与正式版 ${RELEASE_APP_ID} 在手机上共存且数据隔离。
  2. 首次运行会自动安装一次“调试壳 APK”；后续只要原生插件和地址未变，将自动跳过重装。
  3. 可在电脑 Chrome 打开 chrome://inspect 实时查看手机 WebView 控制台和网络请求。
  4. 如需将开发版切回离线包，运行 npm run android:install 或 npm run android:apk。`);
}

function parseArgs(argv) {
  const options = {
    lan: false,
    port: 5173,
    host: '',
    url: '',
    device: process.env.ANDROID_SERIAL?.trim() || '',
    forceRebuild: false,
    skipInstall: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '--lan') {
      options.lan = true;
    } else if (arg === '--rebuild' || arg === '--install') {
      options.forceRebuild = true;
    } else if (arg === '--no-install') {
      options.skipInstall = true;
    } else if (arg === '--port' && argv[i + 1]) {
      options.port = Number(argv[++i]);
    } else if (arg.startsWith('--port=')) {
      options.port = Number(arg.slice('--port='.length));
    } else if (arg === '--host' && argv[i + 1]) {
      options.host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      options.host = arg.slice('--host='.length);
    } else if (arg === '--url' && argv[i + 1]) {
      options.url = argv[++i];
    } else if (arg.startsWith('--url=')) {
      options.url = arg.slice('--url='.length);
    } else if (arg === '--device' && argv[i + 1]) {
      options.device = argv[++i];
    } else if (arg.startsWith('--device=')) {
      options.device = arg.slice('--device='.length);
    } else {
      console.error(`未知参数：${arg}\n使用 --help 查看可用参数。`);
      process.exit(1);
    }
  }

  return options;
}

function ensureDistPlaceholderForSync() {
  const distDir = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(distDir)) {
    return;
  }
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(
    path.join(distDir, 'index.html'),
    '<!doctype html><html><head><meta charset="utf-8"><title>Live Reload Shell</title></head><body><p>Connecting to Vite dev server...</p></body></html>\n',
    'utf8'
  );
}

function buildDevShellApk({ serverUrl, sdkDir, javaInfo }) {
  if (!javaInfo) {
    console.error('未检测到 JDK 17+，无法构建调试壳 APK，请安装 JDK 21 并设置 JAVA_HOME');
    process.exit(1);
  }
  ensureLocalProperties(sdkDir);
  ensureDistPlaceholderForSync();

  const syncEnv = createAndroidEnv(sdkDir, javaInfo, {
    CAP_SERVER_URL: serverUrl,
  });

  console.log(`\n[1/2] 同步热重载配置到 Android 工程 (CAP_SERVER_URL=${serverUrl})...`);
  runOrFail('npx', ['cap', 'sync', 'android'], { cwd: ROOT_DIR, env: syncEnv });

  console.log('\n[2/2] 编译调试壳 APK (./gradlew assembleDebug)...');
  runOrFail(path.join(ANDROID_DIR, 'gradlew'), ['assembleDebug'], {
    cwd: ANDROID_DIR,
    env: syncEnv,
  });

  if (!fs.existsSync(DEBUG_APK_PATH)) {
    console.error(`未找到编译产物：${DEBUG_APK_PATH}`);
    process.exit(1);
  }
}

async function probeLocalDevServer(port) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/@vite/client`, {
      signal: controller.signal,
    });
    if (res.ok) {
      const text = await res.text();
      if (text.includes('vite') || text.includes('createHotContext')) {
        return 'vite';
      }
    }
    return 'occupied';
  } catch {
    return 'free';
  } finally {
    clearTimeout(timer);
  }
}

async function waitForViteReady(port, viteChild, timeoutMs = 20000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (viteChild && viteChild.exitCode !== null) {
      throw new Error(`Vite 开发服务器提前退出（退出码 ${viteChild.exitCode}）`);
    }
    const state = await probeLocalDevServer(port);
    if (state === 'vite') {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`等待 Vite 在端口 ${port} 启动超时`);
}

function spawnViteDevServer(port) {
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const args = ['--host', '0.0.0.0', '--port', String(port), '--strictPort'];

  if (fs.existsSync(viteBin)) {
    return spawn(process.execPath, [viteBin, ...args], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      env: process.env,
    });
  }

  return spawn('npx', ['vite', ...args], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    env: process.env,
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  if (!fs.existsSync(ANDROID_DIR)) {
    console.error('未找到 android/ 工程目录，请先运行 npx cap add android');
    process.exit(1);
  }

  let target;
  try {
    target = resolveDevServerUrl({
      lan: options.lan,
      host: options.host,
      port: options.port,
      url: options.url,
      lanIp: options.lan && !options.host ? detectLanIpv4() : null,
    });
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  const sdkDir = findAndroidSdk();
  if (!sdkDir) {
    console.error('未检测到 Android SDK，请安装 Android SDK 或设置 ANDROID_HOME');
    process.exit(1);
  }

  const javaInfo = findJavaHome();
  const baseEnv = createAndroidEnv(sdkDir, javaInfo);
  const nativeFingerprint = computeNativeFingerprint();

  const deviceResult = resolveTargetDevice(baseEnv, options.device);
  if (deviceResult.error) {
    console.error(deviceResult.error);
    process.exit(1);
  }

  const deviceSerial = deviceResult.serial;
  if (target.mode === 'usb' && !deviceSerial) {
    console.error(
      '未检测到已连接的 Android 设备。\n' +
        '- USB 模式：请连接数据线并在手机上开启“USB 调试”。\n' +
        '- 无线模式：如已安装局域网调试壳，可运行 npm run android:dev:lan。'
    );
    process.exit(1);
  }

  const modeLabel =
    target.mode === 'usb'
      ? 'USB + adb reverse（无需同一 Wi-Fi）'
      : target.mode === 'lan'
        ? '局域网 Wi-Fi 无线热重载'
        : '自定义 URL 热重载';

  console.log('==================================================');
  console.log(`热重载模式  : ${modeLabel}`);
  console.log(`热重载地址  : ${target.serverUrl}`);
  console.log(`开发版包名  : ${DEBUG_APP_ID}（与正式版 ${RELEASE_APP_ID} 共存）`);
  console.log(`目标设备    : ${deviceSerial || '未连接 USB（仅启动开发服务器）'}`);
  console.log('==================================================');

  if (!options.skipInstall) {
    if (deviceSerial) {
      const state = readLiveReloadState();
      const decision = shouldRebuildDevShell({
        forceRebuild: options.forceRebuild,
        appInstalled: isAppInstalled(baseEnv, deviceSerial, DEBUG_APP_ID),
        deviceState: state.devices[deviceSerial] || null,
        serverUrl: target.serverUrl,
        nativeFingerprint,
        appId: DEBUG_APP_ID,
      });

      console.log(`调试壳检查  : ${decision.reason}`);
      if (decision.rebuild) {
        buildDevShellApk({
          serverUrl: target.serverUrl,
          sdkDir,
          javaInfo,
        });
        console.log(`\n正在安装开发版调试壳 APK (${DEBUG_APP_ID}) 到设备 ${deviceSerial}...`);
        installApk(baseEnv, deviceSerial, DEBUG_APK_PATH);
        recordDeviceInstallState(deviceSerial, {
          appId: DEBUG_APP_ID,
          mode: 'live-reload',
          serverUrl: target.serverUrl,
          nativeFingerprint,
        });
        console.log('✅ 开发版调试壳 APK 安装完成（后续无需重复安装）');
      }
    } else if (
      options.forceRebuild ||
      readGeneratedCapacitorServerUrl() !== target.serverUrl
    ) {
      console.log('未连接 USB 设备，但当前本地 Android 配置与目标地址不一致，正在生成调试壳 APK...');
      buildDevShellApk({
        serverUrl: target.serverUrl,
        sdkDir,
        javaInfo,
      });
      console.log(`\n✅ 调试壳 APK 已生成：${DEBUG_APK_PATH}`);
      console.log('提示：首次无线调试需将该 APK 安装到手机一次（也可临时插上 USB 重跑本命令自动安装）。');
    } else {
      console.log('调试壳检查  : 未连接 USB，假设手机已安装对应局域网调试壳，直接启动 Vite。');
    }
  } else {
    console.log('调试壳检查  : 已通过 --no-install 跳过 APK 检查与安装');
  }

  let reverseEstablished = false;
  if (target.mode === 'usb' && deviceSerial) {
    console.log(`\n配置端口转发：adb reverse tcp:${target.port} tcp:${target.port}`);
    setupAdbReverse(baseEnv, deviceSerial, target.port);
    reverseEstablished = true;
  }

  const portStatus = await probeLocalDevServer(target.port);
  if (portStatus === 'occupied') {
    console.error(
      `本地端口 ${target.port} 已被其他非 Vite 进程占用，请释放该端口或通过 --port <新端口> 指定其他端口。`
    );
    if (reverseEstablished) {
      removeAdbReverse(baseEnv, deviceSerial, target.port);
    }
    process.exit(1);
  }

  if (portStatus === 'vite') {
    console.log(`\n检测到 Vite 已在端口 ${target.port} 运行，直接复用当前开发服务器。`);
    if (deviceSerial) {
      console.log(`正在手机上拉起并刷新开发版应用 (${DEBUG_APP_ID})...`);
      launchAndroidApp(baseEnv, deviceSerial, { forceStop: true, appId: DEBUG_APP_ID });
    }
    console.log(
      `\n✅ 热重载已就绪！修改代码保存后手机将自动实时更新。\n` +
        `   WebView 控制台调试：在电脑 Chrome 打开 chrome://inspect`
    );
    return;
  }

  console.log(`\n正在启动 Vite 开发服务器（端口 ${target.port}）...`);
  const viteChild = spawnViteDevServer(target.port);

  let cleanedUp = false;
  const cleanup = (signal) => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (reverseEstablished && deviceSerial) {
      removeAdbReverse(baseEnv, deviceSerial, target.port);
    }
    if (viteChild && viteChild.exitCode === null) {
      viteChild.kill(signal || 'SIGTERM');
    }
  };

  process.on('SIGINT', () => {
    cleanup('SIGINT');
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup('SIGTERM');
    process.exit(0);
  });

  try {
    await waitForViteReady(target.port, viteChild);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    cleanup('SIGTERM');
    process.exit(1);
  }

  if (deviceSerial) {
    console.log(`\n✅ Vite 已就绪，正在手机上启动开发版应用 (${DEBUG_APP_ID})...`);
    launchAndroidApp(baseEnv, deviceSerial, { forceStop: true, appId: DEBUG_APP_ID });
  } else {
    console.log('\n✅ Vite 已就绪，请在手机上直接打开开发版（背单词 Dev）调试壳应用。');
  }

  console.log(
    '\n🔥 手机热重载已开启：修改 src/ 下代码保存后自动刷新，无需重装 APK。\n' +
      '   - WebView 调试：电脑 Chrome 打开 chrome://inspect\n' +
      '   - 开发版切回离线包：npm run android:install 或 npm run android:apk\n' +
      '   - 结束调试：按 Ctrl+C\n'
  );

  await new Promise((resolve) => {
    viteChild.on('exit', (code) => {
      if (reverseEstablished && deviceSerial) {
        removeAdbReverse(baseEnv, deviceSerial, target.port);
      }
      resolve(code);
    });
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
