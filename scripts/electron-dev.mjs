import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const PORT = Number(process.env.ELECTRON_DEV_PORT || 5173);
const DEV_URL = `http://127.0.0.1:${PORT}`;

function checkServerReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await checkServerReady(url)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function main() {
  let viteProc = null;
  const alreadyRunning = await checkServerReady(DEV_URL);

  if (!alreadyRunning) {
    console.log(`[desktop:dev] 启动 Vite 开发服务器 (${DEV_URL})...`);
    viteProc = spawn(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['vite', '--port', String(PORT), '--strictPort'],
      {
        cwd: rootDir,
        stdio: 'inherit',
      }
    );
  } else {
    console.log(`[desktop:dev] 复用已运行的 Vite 服务器 (${DEV_URL})`);
  }

  const ready = await waitForServer(DEV_URL);
  if (!ready) {
    console.error(`[desktop:dev] 等待 Vite 就绪超时: ${DEV_URL}`);
    viteProc?.kill('SIGTERM');
    process.exit(1);
  }

  console.log('[desktop:dev] 启动 Electron 桌面窗口...');
  const electronProc = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['electron', '.'],
    {
      cwd: rootDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        ELECTRON_RENDERER_URL: DEV_URL,
      },
    }
  );

  const cleanup = () => {
    if (viteProc && !viteProc.killed) {
      viteProc.kill('SIGTERM');
    }
  };

  electronProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });

  process.on('SIGINT', () => {
    electronProc.kill('SIGINT');
    cleanup();
  });
  process.on('SIGTERM', () => {
    electronProc.kill('SIGTERM');
    cleanup();
  });
}

main().catch((err) => {
  console.error('[desktop:dev] 启动失败:', err);
  process.exit(1);
});
