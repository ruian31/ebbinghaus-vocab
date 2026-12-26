import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampWindowBounds,
  DEFAULT_WINDOW_STATE,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
} from '../windowState.mjs';
import {
  APP_ORIGIN,
  createAppProtocolHandler,
  getMimeType,
  resolveStaticAssetPath,
} from '../protocolHandler.mjs';

const tempDirs = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

async function makeTempDist() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ebbinghaus-electron-test-'));
  tempDirs.push(dir);
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.mkdir(path.join(dir, 'dicts'), { recursive: true });
  await fs.writeFile(path.join(dir, 'index.html'), '<!doctype html><html><body>OK</body></html>');
  await fs.writeFile(path.join(dir, 'assets', 'app.js'), 'console.log("ok");');
  await fs.writeFile(path.join(dir, 'dicts', 'index.json'), '{"books":[]}');
  return dir;
}

describe('electron windowState', () => {
  it('enforces minimum size and clamps to primary display workArea', () => {
    const bounds = clampWindowBounds(
      { x: 100, y: 100, width: 400, height: 300, isMaximized: false },
      [{ x: 0, y: 0, width: 1920, height: 1080 }]
    );
    expect(bounds).toEqual({
      x: 100,
      y: 100,
      width: MIN_WINDOW_WIDTH,
      height: MIN_WINDOW_HEIGHT,
      isMaximized: false,
    });
  });

  it('drops saved coordinates when window would be off-screen after monitor disconnect', () => {
    const bounds = clampWindowBounds(
      { x: 3200, y: 200, width: 1200, height: 800, isMaximized: true },
      [{ x: 0, y: 0, width: 1920, height: 1080 }]
    );
    expect(bounds).toEqual({
      width: 1200,
      height: 800,
      isMaximized: true,
    });
  });

  it('falls back to default dimensions when saved state is invalid', () => {
    const bounds = clampWindowBounds({}, []);
    expect(bounds).toEqual(DEFAULT_WINDOW_STATE);
  });
});

describe('electron protocolHandler', () => {
  it('serves static files, falls back SPA routes to index.html, and blocks path traversal', async () => {
    const distDir = await makeTempDist();

    expect(await resolveStaticAssetPath(distDir, '/assets/app.js')).toBe(
      path.join(distDir, 'assets', 'app.js')
    );
    expect(await resolveStaticAssetPath(distDir, '/settings/sync')).toBe(
      path.join(distDir, 'index.html')
    );
    expect(await resolveStaticAssetPath(distDir, '/dicts/missing.json')).toBeNull();
    expect(await resolveStaticAssetPath(distDir, '/../package.json')).toBeNull();
    expect(await resolveStaticAssetPath(distDir, '/%2e%2e/package.json')).toBeNull();
    expect(getMimeType('index.html')).toContain('text/html');
    expect(getMimeType('index.json')).toContain('application/json');
  });

  it('forwards /api/ai-proxy and /api/tts to worker handlers with localhost origin', async () => {
    const distDir = await makeTempDist();
    const handleAiProxy = vi.fn(async (req, opts) => {
      return new Response(
        JSON.stringify({ url: req.url, origin: req.headers.get('origin'), allowLocalhost: opts.allowLocalhost }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    const handleTtsProxy = vi.fn(async (req, opts) => {
      return new Response(
        JSON.stringify({ url: req.url, allowLocalhost: opts.allowLocalhost }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const handler = createAppProtocolHandler({ distDir, handleAiProxy, handleTtsProxy });

    const aiRes = await handler(
      new Request(`${APP_ORIGIN}/api/ai-proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ test: true }),
      })
    );
    expect(aiRes.status).toBe(200);
    expect(await aiRes.json()).toEqual({
      url: 'http://localhost/api/ai-proxy',
      origin: 'http://localhost',
      allowLocalhost: true,
    });

    const ttsRes = await handler(new Request(`${APP_ORIGIN}/api/tts?text=hello&accent=en-US`));
    expect(ttsRes.status).toBe(200);
    expect(await ttsRes.json()).toEqual({
      url: 'http://localhost/api/tts?text=hello&accent=en-US',
      allowLocalhost: true,
    });

    const spaRes = await handler(new Request(`${APP_ORIGIN}/vocab`));
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get('content-type')).toContain('text/html');
    expect(await spaRes.text()).toContain('OK');
  });
});
