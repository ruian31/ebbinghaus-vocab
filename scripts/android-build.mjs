import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_DIR,
  DEBUG_APK_PATH,
  RELEASE_APK_PATH,
  ROOT_DIR,
  computeNativeFingerprint,
  createAndroidEnv,
  ensureLocalProperties,
  findAndroidSdk,
  findJavaHome,
  installApk,
  launchAndroidApp,
  readGeneratedCapacitorServerUrl,
  recordDeviceInstallState,
  resolveTargetDevice,
  runOrFail,
} from './android-env.mjs';

function parseArgs(argv) {
  const options = {
    isRelease: false,
    shouldInstall: false,
    skipWebSync: false,
    device: process.env.ANDROID_SERIAL?.trim() || '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--release') {
      options.isRelease = true;
    } else if (arg === '--install') {
      options.shouldInstall = true;
    } else if (arg === '--skip-sync') {
      options.skipWebSync = true;
    } else if (arg === '--device' && argv[i + 1]) {
      options.device = argv[++i];
    } else if (arg.startsWith('--device=')) {
      options.device = arg.slice('--device='.length);
    }
  }

  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(ANDROID_DIR)) {
    console.error('未找到 android/ 工程目录，请先运行 npx cap add android');
    process.exit(1);
  }

  if (process.env.CAP_SERVER_URL?.trim()) {
    console.warn(
      `⚠️  检测到环境变量 CAP_SERVER_URL=${process.env.CAP_SERVER_URL}，离线包构建已自动忽略该变量以防误打进 APK。\n` +
        '   如需真机热重载请运行：npm run android:dev 或 npm run android:dev:lan'
    );
  }

  const sdkDir = findAndroidSdk();
  if (!sdkDir) {
    console.error('未检测到 Android SDK，请安装 Android SDK 或设置 ANDROID_HOME');
    process.exit(1);
  }

  const javaInfo = findJavaHome();
  if (!javaInfo) {
    console.error('未检测到 JDK 17+，请安装 JDK 21 并设置 JAVA_HOME');
    process.exit(1);
  }

  ensureLocalProperties(sdkDir);
  console.log(`Android SDK : ${sdkDir}`);
  console.log(`JAVA_HOME   : ${javaInfo.dir} (Java ${javaInfo.major})`);

  const env = createAndroidEnv(sdkDir, javaInfo);

  let needWebSync = !options.skipWebSync;
  if (!needWebSync) {
    const leftoverServerUrl = readGeneratedCapacitorServerUrl();
    if (leftoverServerUrl) {
      console.warn(
        `\n⚠️  检测到本地 Android 配置仍残留热重载地址（${leftoverServerUrl}），为避免离线 APK 白屏，将自动执行完整前端构建与同步。`
      );
      needWebSync = true;
    }
  }

  if (needWebSync) {
    console.log('\n[1/2] 构建前端并同步 Capacitor Android 离线资源...');
    runOrFail('npm', ['run', 'build'], { cwd: ROOT_DIR, env });
    runOrFail('npx', ['cap', 'sync', 'android'], { cwd: ROOT_DIR, env });
  }

  const gradleTask = options.isRelease ? 'assembleRelease' : 'assembleDebug';
  console.log(`\n[2/2] 编译 Android APK (./gradlew ${gradleTask})...`);

  runOrFail(path.join(ANDROID_DIR, 'gradlew'), [gradleTask], {
    cwd: ANDROID_DIR,
    env,
  });

  const apkFullPath = options.isRelease ? RELEASE_APK_PATH : DEBUG_APK_PATH;
  if (fs.existsSync(apkFullPath)) {
    const sizeMb = (fs.statSync(apkFullPath).size / (1024 * 1024)).toFixed(2);
    console.log(`\n✅ APK 构建成功：${apkFullPath} (${sizeMb} MB)`);
  }

  if (options.shouldInstall && fs.existsSync(apkFullPath)) {
    const deviceResult = resolveTargetDevice(env, options.device);
    if (deviceResult.error || !deviceResult.serial) {
      console.error(deviceResult.error || '未检测到已连接的 Android 设备，请连接 USB 并开启 USB 调试。');
      process.exit(1);
    }

    console.log(`\n正在通过 adb 安装离线包到设备 ${deviceResult.serial}...`);
    installApk(env, deviceResult.serial, apkFullPath);
    recordDeviceInstallState(deviceResult.serial, {
      mode: 'static',
      serverUrl: null,
      nativeFingerprint: computeNativeFingerprint(),
    });
    console.log('✅ 已安装到真机，正在启动应用...');
    launchAndroidApp(env, deviceResult.serial, { forceStop: true });
  }
}

main();
