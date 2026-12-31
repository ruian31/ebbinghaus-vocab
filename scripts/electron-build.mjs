import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const localElectronDist = path.join(rootDir, 'node_modules', 'electron', 'dist');
const electronBuilderCli = path.join(rootDir, 'node_modules', 'electron-builder', 'cli.js');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const isCi = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);

function runStep(cmd, args, env = process.env) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      cwd: rootDir,
      stdio: 'inherit',
      env,
      shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
    });
    proc.on('error', reject);
    proc.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed (${code}): ${cmd} ${args.join(' ')}`));
    });
  });
}

function getLocalElectronBinaryPath() {
  const binaryName = process.platform === 'win32' ? 'electron.exe' : 'electron';
  return path.join(localElectronDist, binaryName);
}

async function ensureLocalElectronDist(logTag) {
  const binaryPath = getLocalElectronBinaryPath();
  if (fs.existsSync(binaryPath)) {
    return true;
  }
  const installScript = path.join(rootDir, 'node_modules', 'electron', 'install.js');
  if (!fs.existsSync(installScript)) {
    return false;
  }
  const env = {
    ...process.env,
    ...(!isCi && !process.env.ELECTRON_MIRROR
      ? { ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/' }
      : {}),
  };
  console.log(`[${logTag}] 未检测到本地 Electron 二进制，正在下载...`);
  await runStep(process.execPath, [installScript], env);
  return fs.existsSync(binaryPath);
}

function parseTarget(rawArgs) {
  let target = process.platform === 'win32' ? 'win' : 'linux';
  const remaining = [];

  for (const arg of rawArgs) {
    if (arg === '--win' || arg === '--target=win') {
      target = 'win';
    } else if (arg === '--linux' || arg === '--target=linux') {
      target = 'linux';
    } else if (arg === '--skip-build') {
      continue;
    } else {
      remaining.push(arg);
    }
  }

  return {
    target,
    skipBuild: rawArgs.includes('--skip-build'),
    builderExtraArgs: remaining,
  };
}

async function main() {
  const { target, skipBuild, builderExtraArgs } = parseTarget(process.argv.slice(2));
  const logTag = target === 'win' ? 'desktop:win' : 'desktop:deb';

  if (!skipBuild) {
    await runStep(npmCmd, ['run', 'build'], {
      ...process.env,
      EBBINGHAUS_EXCLUDE_ADMIN: '1',
    });
    await runStep(process.execPath, [path.join(rootDir, 'scripts', 'build-ota-bundle.mjs'), '--meta-only']);
  }

  const builderArgs =
    target === 'win'
      ? ['--win', 'nsis', '--x64', '--publish', 'never']
      : ['--linux', 'deb', '--publish', 'never'];

  const isSameHostPlatform =
    (target === 'win' && process.platform === 'win32') ||
    (target === 'linux' && process.platform === 'linux');

  if (isSameHostPlatform) {
    const hasLocalDist = await ensureLocalElectronDist(logTag);
    if (hasLocalDist) {
      builderArgs.push(`-c.electronDist=${localElectronDist}`);
    }
  }

  builderArgs.push(...builderExtraArgs);

  const builderEnv = {
    ...process.env,
    ...(!isCi && !process.env.ELECTRON_BUILDER_BINARIES_MIRROR
      ? {
          ELECTRON_BUILDER_BINARIES_MIRROR:
            'https://npmmirror.com/mirrors/electron-builder-binaries/',
        }
      : {}),
    ...(target === 'win' && !process.env.CSC_LINK
      ? { CSC_IDENTITY_AUTO_DISCOVERY: 'false' }
      : {}),
  };

  await runStep(process.execPath, [electronBuilderCli, ...builderArgs], builderEnv);
}

main().catch((err) => {
  console.error('[desktop:build] 打包失败:', err instanceof Error ? err.message : err);
  process.exit(1);
});
