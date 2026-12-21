import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const ANDROID_DIR = path.join(ROOT_DIR, 'android');

function parseJavaMajorVersion(javaBin) {
  try {
    const res = spawnSync(javaBin, ['-version'], { encoding: 'utf8' });
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
    const match = combined.match(/version\s+"(\d+)/);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

function findAndroidSdk() {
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

function findJavaHome() {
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

function ensureLocalProperties(sdkDir) {
  const localPropsPath = path.join(ANDROID_DIR, 'local.properties');
  const escaped = sdkDir.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
  fs.writeFileSync(localPropsPath, `sdk.dir=${escaped}\n`, 'utf8');
}

function runOrFail(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    ...options,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function main() {
  const args = new Set(process.argv.slice(2));
  const isRelease = args.has('--release');
  const shouldInstall = args.has('--install');
  const skipWebSync = args.has('--skip-sync');

  if (!fs.existsSync(ANDROID_DIR)) {
    console.error('未找到 android/ 工程目录，请先运行 npx cap add android');
    process.exit(1);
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

  if (!skipWebSync) {
    console.log('\n[1/2] 构建前端并同步 Capacitor Android 资源...');
    runOrFail('npm', ['run', 'build'], { cwd: ROOT_DIR });
    runOrFail('npx', ['cap', 'sync', 'android'], { cwd: ROOT_DIR });
  }

  const gradleTask = isRelease ? 'assembleRelease' : 'assembleDebug';
  console.log(`\n[2/2] 编译 Android APK (./gradlew ${gradleTask})...`);

  const env = {
    ...process.env,
    ANDROID_HOME: sdkDir,
    ANDROID_SDK_ROOT: sdkDir,
    JAVA_HOME: javaInfo.dir,
    PATH: `${path.join(javaInfo.dir, 'bin')}:${path.join(sdkDir, 'platform-tools')}:${process.env.PATH || ''}`,
  };

  runOrFail(path.join(ANDROID_DIR, 'gradlew'), [gradleTask], {
    cwd: ANDROID_DIR,
    env,
  });

  const apkRelative = isRelease
    ? 'android/app/build/outputs/apk/release/app-release-unsigned.apk'
    : 'android/app/build/outputs/apk/debug/app-debug.apk';
  const apkFullPath = path.join(ROOT_DIR, apkRelative);

  if (fs.existsSync(apkFullPath)) {
    const sizeMb = (fs.statSync(apkFullPath).size / (1024 * 1024)).toFixed(2);
    console.log(`\n✅ APK 构建成功：${apkFullPath} (${sizeMb} MB)`);
  }

  if (shouldInstall && fs.existsSync(apkFullPath)) {
    console.log('\n正在通过 adb 安装到已连接的 Android 设备...');
    runOrFail('adb', ['install', '-r', apkFullPath], { cwd: ROOT_DIR, env });
    console.log('✅ 已安装到真机，正在启动应用...');
    runOrFail(
      'adb',
      ['shell', 'monkey', '-p', 'app.ebbinghaus.vocab', '-c', 'android.intent.category.LAUNCHER', '1'],
      { cwd: ROOT_DIR, env }
    );
  }
}

main();
