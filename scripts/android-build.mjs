import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_DIR,
  DEBUG_APK_PATH,
  DEBUG_APP_ID,
  RELEASE_SIGNED_APK_PATH,
  RELEASE_UNSIGNED_APK_PATH,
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
  resolveAndroidAppId,
  resolveBuiltReleaseApkPath,
  resolveReleaseSigningConfig,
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

  let releaseSigning = null;
  if (options.isRelease) {
    releaseSigning = resolveReleaseSigningConfig({ androidDir: ANDROID_DIR, env });
    if (releaseSigning.partiallyConfigured) {
      if (releaseSigning.missingFields.length > 0) {
        console.error(
          `❌ Release 签名配置不完整（来源：${releaseSigning.source}），缺少字段：${releaseSigning.missingFields.join(', ')}`
        );
      }
      if (releaseSigning.keystorePath && !releaseSigning.keystoreExists) {
        console.error(`❌ 找不到签名证书文件：${releaseSigning.keystorePath}`);
      }
      console.error('   请检查 android/keystore.properties 或 ANDROID_KEYSTORE_* 环境变量后重试。');
      process.exit(1);
    }

    if (releaseSigning.configured) {
      console.log(`签名配置    : 已启用（${releaseSigning.source}）`);
    } else {
      console.warn(
        '\n⚠️  未检测到 Release 签名配置，本次将产出未签名 APK（app-release-unsigned.apk，无法直接安装到手机）。\n' +
          '   如需打出可公开分发的正式签名包，请先生成证书并创建 android/keystore.properties（已被 .gitignore 忽略）：\n' +
          '   1) keytool -genkeypair -v -keystore android/release.keystore -alias ebbinghaus -keyalg RSA -keysize 2048 -validity 10000\n' +
          '   2) 在 android/keystore.properties 写入：\n' +
          '      storeFile=release.keystore\n' +
          '      storePassword=<你的密钥库密码>\n' +
          '      keyAlias=ebbinghaus\n' +
          '      keyPassword=<你的密钥密码>\n'
      );
      if (options.shouldInstall) {
        console.error('❌ 未签名的 Release APK 无法通过 adb 直接安装，请先配置签名或改用 npm run android:install。');
        process.exit(1);
      }
    }
  }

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
    console.log('\n[1/2] 构建前端（排除 Web 后台入口）并同步 Capacitor Android 离线资源...');
    runOrFail('npm', ['run', 'build'], {
      cwd: ROOT_DIR,
      env: { ...env, EBBINGHAUS_EXCLUDE_ADMIN: '1' },
    });
    runOrFail(process.execPath, [path.join(ROOT_DIR, 'scripts', 'build-ota-bundle.mjs'), '--meta-only'], {
      cwd: ROOT_DIR,
      env,
    });
    runOrFail('npx', ['cap', 'sync', 'android'], { cwd: ROOT_DIR, env });
  }

  const gradleTask = options.isRelease ? 'assembleRelease' : 'assembleDebug';
  console.log(`\n[2/2] 编译 Android APK (./gradlew ${gradleTask})...`);

  runOrFail(path.join(ANDROID_DIR, 'gradlew'), [gradleTask], {
    cwd: ANDROID_DIR,
    env,
  });

  const releaseResult = options.isRelease
    ? resolveBuiltReleaseApkPath({
        signedPath: RELEASE_SIGNED_APK_PATH,
        unsignedPath: RELEASE_UNSIGNED_APK_PATH,
      })
    : null;
  const apkFullPath = options.isRelease ? releaseResult?.apkPath : DEBUG_APK_PATH;
  if (apkFullPath && fs.existsSync(apkFullPath)) {
    const sizeMb = (fs.statSync(apkFullPath).size / (1024 * 1024)).toFixed(2);
    const kindLabel = options.isRelease
      ? releaseResult?.signed
        ? '正式签名 Release APK'
        : '未签名 Release APK'
      : 'Debug APK';
    console.log(`\n✅ ${kindLabel} 构建成功：${apkFullPath} (${sizeMb} MB)`);
  }

  if (options.shouldInstall && fs.existsSync(apkFullPath)) {
    const deviceResult = resolveTargetDevice(env, options.device);
    if (deviceResult.error || !deviceResult.serial) {
      console.error(deviceResult.error || '未检测到已连接的 Android 设备，请连接 USB 并开启 USB 调试。');
      process.exit(1);
    }

    const targetAppId = resolveAndroidAppId(options.isRelease ? 'release' : 'debug');
    console.log(`\n正在通过 adb 安装离线包 (${targetAppId}) 到设备 ${deviceResult.serial}...`);
    installApk(env, deviceResult.serial, apkFullPath);
    if (!options.isRelease) {
      recordDeviceInstallState(deviceResult.serial, {
        appId: DEBUG_APP_ID,
        mode: 'static',
        serverUrl: null,
        nativeFingerprint: computeNativeFingerprint(),
      });
    }
    console.log(`✅ 已安装到真机，正在启动应用 (${targetAppId})...`);
    launchAndroidApp(env, deviceResult.serial, { forceStop: true, appId: targetAppId });
  }
}

main();
