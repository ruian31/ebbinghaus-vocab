import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const localElectronDist = path.join(rootDir, 'node_modules', 'electron', 'dist');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function runStep(cmd, args, env = process.env) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      cwd: rootDir,
      stdio: 'inherit',
      env,
    });
    proc.on('error', reject);
    proc.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed (${code}): ${cmd} ${args.join(' ')}`));
    });
  });
}

async function ensureLocalElectronDist() {
  if (fs.existsSync(path.join(localElectronDist, 'electron'))) {
    return true;
  }
  const installScript = path.join(rootDir, 'node_modules', 'electron', 'install.js');
  if (!fs.existsSync(installScript)) {
    return false;
  }
  const env = {
    ...process.env,
    ELECTRON_MIRROR: process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/',
  };
  console.log('[desktop:deb] 未检测到本地 Electron 二进制，正在下载...');
  await runStep(process.execPath, [installScript], env);
  return fs.existsSync(path.join(localElectronDist, 'electron'));
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const skipBuild = rawArgs.includes('--skip-build');
  const builderExtraArgs = rawArgs.filter((arg) => arg !== '--skip-build');

  if (!skipBuild) {
    await runStep(npmCmd, ['run', 'build']);
  }

  const hasLocalDist = await ensureLocalElectronDist();
  const builderArgs = ['electron-builder', '--linux', 'deb'];
  if (hasLocalDist) {
    builderArgs.push(`-c.electronDist=${localElectronDist}`);
  }
  builderArgs.push(...builderExtraArgs);

  const builderEnv = {
    ...process.env,
    ...(process.env.ELECTRON_BUILDER_BINARIES_MIRROR
      ? {}
      : { ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/' }),
  };

  await runStep(npxCmd, builderArgs, builderEnv);
}

main().catch((err) => {
  console.error('[desktop:deb] 打包失败:', err instanceof Error ? err.message : err);
  process.exit(1);
});
