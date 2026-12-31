import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createZipBuffer, extractZipBufferSafe, sanitizeZipEntryName } from '../otaZip.mjs';
import {
  compareSemver,
  createElectronOtaUpdater,
  isOtaManifestCompatible,
  parseOtaManifest,
} from '../otaUpdater.mjs';
import {
  APP_ORIGIN,
  createAppProtocolHandler,
  resolveOverlayStaticAssetPath,
} from '../protocolHandler.mjs';
import {
  buildOtaArtifacts,
  shouldIncludeInOtaBundle,
  verifyBundleAssetReferences,
} from '../../scripts/build-ota-bundle.mjs';

const tempDirs = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

async function makeTempDir(prefix = 'ebbinghaus-ota-test-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeMockDist(htmlBody = 'BUILT-IN') {
  const dir = await makeTempDir('ebbinghaus-ota-dist-');
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.mkdir(path.join(dir, 'dicts'), { recursive: true });
  await fs.writeFile(path.join(dir, 'index.html'), `<!doctype html><html><body>${htmlBody}</body></html>`);
  await fs.writeFile(path.join(dir, 'assets', 'main-abc.js'), `console.log("${htmlBody}");`);
  await fs.writeFile(path.join(dir, 'assets', 'admin-xyz.js'), 'console.log("admin");');
  await fs.writeFile(path.join(dir, 'admin.html'), '<html>admin</html>');
  await fs.writeFile(path.join(dir, 'sw.js'), 'self.skipWaiting();');
  await fs.writeFile(path.join(dir, 'dicts', 'cet4-core.json'), '[{"w":"test"}]');
  return dir;
}

describe('otaZip & build-ota-bundle', () => {
  it('filters out dicts, admin, sw, and ota artifacts from bundle', () => {
    expect(shouldIncludeInOtaBundle('index.html')).toBe(true);
    expect(shouldIncludeInOtaBundle('assets/main-123.js')).toBe(true);
    expect(shouldIncludeInOtaBundle('pwa-192x192.png')).toBe(true);
    expect(shouldIncludeInOtaBundle('dicts/cet4-core.json')).toBe(false);
    expect(shouldIncludeInOtaBundle('admin.html')).toBe(false);
    expect(shouldIncludeInOtaBundle('assets/admin-123.js')).toBe(false);
    expect(shouldIncludeInOtaBundle('sw.js')).toBe(false);
    expect(shouldIncludeInOtaBundle('workbox-abc.js')).toBe(false);
    expect(shouldIncludeInOtaBundle('ota/manifest.json')).toBe(false);
    expect(shouldIncludeInOtaBundle('ota-meta.json')).toBe(false);
  });

  it('round-trips zip archive and blocks zip slip traversal paths', async () => {
    expect(sanitizeZipEntryName('../evil.js')).toBeNull();
    expect(sanitizeZipEntryName('assets/../../evil.js')).toBeNull();
    expect(sanitizeZipEntryName('/etc/passwd')).toBe('etc/passwd');
    expect(sanitizeZipEntryName('C:\\evil.js')).toBeNull();
    expect(sanitizeZipEntryName('assets/app.js')).toBe('assets/app.js');

    const zipBuf = createZipBuffer([
      { name: 'index.html', data: Buffer.from('<h1>Hello OTA</h1>', 'utf8') },
      { name: 'assets/app.js', data: Buffer.from('console.log(123);'.repeat(50), 'utf8') },
    ]);

    const extractDir = await makeTempDir('ebbinghaus-ota-extract-');
    const res = await extractZipBufferSafe(zipBuf, extractDir);
    expect(res.extractedFiles).toBe(2);
    expect(await fs.readFile(path.join(extractDir, 'index.html'), 'utf8')).toBe('<h1>Hello OTA</h1>');
    expect(await fs.readFile(path.join(extractDir, 'assets', 'app.js'), 'utf8')).toBe(
      'console.log(123);'.repeat(50)
    );
  });

  it('generates manifest.json, bundle zip, and ota-meta.json while excluding dicts & admin', async () => {
    const distDir = await makeMockDist('V1');
    const result = await buildOtaArtifacts({
      distDir,
      notes: ['支持自定义练习数量'],
      now: new Date('2026-12-31T08:00:00Z'),
    });

    expect(result.manifest).not.toBeNull();
    expect(result.manifest.bundleHash).toHaveLength(12);
    expect(result.manifest.bundleUrl).toBe(`/ota/bundle-${result.manifest.bundleHash}.zip`);
    expect(result.manifest.notes).toEqual(['支持自定义练习数量']);

    const extracted = await makeTempDir('ebbinghaus-ota-verify-');
    const zipBytes = await fs.readFile(result.zipPath);
    const actualSha = crypto.createHash('sha256').update(zipBytes).digest('hex');
    expect(actualSha).toBe(result.manifest.sha256);

    await extractZipBufferSafe(zipBytes, extracted);
    expect(await fs.readFile(path.join(extracted, 'index.html'), 'utf8')).toContain('V1');
    expect(await fs.readFile(path.join(extracted, 'ota-meta.json'), 'utf8')).toContain(
      result.manifest.bundleHash
    );
    await expect(fs.stat(path.join(extracted, 'dicts', 'cet4-core.json'))).rejects.toThrow();
    await expect(fs.stat(path.join(extracted, 'admin.html'))).rejects.toThrow();
  });

  it('rejects OTA bundle when index.html or main chunk references an excluded asset', () => {
    expect(() =>
      verifyBundleAssetReferences([
        {
          name: 'index.html',
          data: Buffer.from(
            '<script type="module" src="/assets/main-abc.js"></script><link rel="modulepreload" href="/assets/admin-charts-123.js">'
          ),
        },
        {
          name: 'assets/main-abc.js',
          data: Buffer.from('import"./admin-charts-123.js";'),
        },
      ])
    ).toThrow(/缺失的依赖 chunk/);
  });
});

describe('electron otaUpdater & protocol overlay', () => {
  it('validates semver and manifest compatibility', () => {
    expect(compareSemver('1.3.0', '1.3.0')).toBe(0);
    expect(compareSemver('1.3.1', '1.3.0')).toBe(1);
    expect(compareSemver('1.2.9', '1.3.0')).toBe(-1);

    const manifest = parseOtaManifest(
      {
        schemaVersion: 1,
        bundleVersion: '1.3.0-ota.1',
        bundleHash: 'abcdef123456',
        minNativeVersion: '1.3.0',
        nativeApiVersion: 1,
        bundleUrl: '/ota/bundle-abcdef123456.zip',
        sha256: 'a'.repeat(64),
        size: 1024,
      },
      'https://app.ebbinghaus-vocab.workers.dev/ota/manifest.json'
    );
    expect(manifest?.bundleUrl).toBe(
      'https://app.ebbinghaus-vocab.workers.dev/ota/bundle-abcdef123456.zip'
    );
    expect(isOtaManifestCompatible(manifest, { nativeVersion: '1.3.0', nativeApiVersion: 1 })).toBe(
      true
    );
    expect(isOtaManifestCompatible(manifest, { nativeVersion: '1.2.0', nativeApiVersion: 1 })).toBe(
      false
    );
    expect(isOtaManifestCompatible(manifest, { nativeVersion: '1.4.0', nativeApiVersion: 0 })).toBe(
      false
    );
  });

  it('downloads silently, activates on next boot, confirms ready, and auto-rolls back bad boot', async () => {
    const builtInDist = await makeMockDist('BUILT-IN');
    await buildOtaArtifacts({ distDir: builtInDist, metaOnly: true });

    const remoteDistV2 = await makeMockDist('OTA-V2');
    const builtV2 = await buildOtaArtifacts({
      distDir: remoteDistV2,
      now: new Date('2026-12-31T09:00:00Z'),
    });
    const zipV2 = await fs.readFile(builtV2.zipPath);

    const remoteDistV3Bad = await makeMockDist('OTA-V3-CRASH');
    const builtV3 = await buildOtaArtifacts({
      distDir: remoteDistV3Bad,
      now: new Date('2026-12-31T10:00:00Z'),
    });
    const zipV3 = await fs.readFile(builtV3.zipPath);

    const userDataDir = await makeTempDir('ebbinghaus-ota-userdata-');
    let activeManifest = builtV2.manifest;
    let activeZip = zipV2;

    const mockFetch = vi.fn(async (url) => {
      if (String(url).endsWith('/manifest.json')) {
        return new Response(JSON.stringify(activeManifest), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(activeZip, { status: 200 });
    });

    const testNativeVersion = builtV2.manifest.minNativeVersion;
    const upgradedNativeVersion = '99.0.0';

    // 1. 首次启动：内置包，后台静默检查下载 V2（不立即切换当前运行的目录）
    const boot1 = createElectronOtaUpdater({
      userDataDir,
      distDir: builtInDist,
      nativeVersion: testNativeVersion,
      nativeApiVersion: 1,
      fetchImpl: mockFetch,
    });
    await boot1.initOnBoot();
    expect(boot1.getActiveOtaDir()).toBeNull();

    const checkRes1 = await boot1.checkAndDownload();
    expect(checkRes1.status).toBe('ready');
    expect(boot1.getActiveOtaDir()).toBeNull(); // 当前会话保持不变，下次启动自动生效
    expect(boot1.getState().pendingBundleHash).toBe(builtV2.manifest.bundleHash);

    // 2. 第二次冷启动：自动切到 V2，且前端调用 confirmReady() 晋升为 active
    const boot2 = createElectronOtaUpdater({
      userDataDir,
      distDir: builtInDist,
      nativeVersion: testNativeVersion,
      nativeApiVersion: 1,
      fetchImpl: mockFetch,
    });
    await boot2.initOnBoot();
    expect(boot2.getActiveOtaDir()).toContain(builtV2.manifest.bundleHash);
    expect(boot2.getState().isUsingOta).toBe(true);
    await boot2.confirmReady();
    expect(boot2.getState().pendingBundleHash).toBeNull();

    // 验证 protocolHandler 叠层：SPA 走热更 V2，/dicts/* 自动回退内置 distDir
    const handler = createAppProtocolHandler({
      distDir: builtInDist,
      getOtaDir: () => boot2.getActiveOtaDir(),
      handleAiProxy: async () => new Response('ok'),
      handleTtsProxy: async () => new Response('ok'),
    });
    const spaRes = await handler(new Request(`${APP_ORIGIN}/stats`));
    expect(await spaRes.text()).toContain('OTA-V2');
    const dictRes = await handler(new Request(`${APP_ORIGIN}/dicts/cet4-core.json`));
    expect(dictRes.status).toBe(200);
    expect(await dictRes.text()).toContain('"test"');

    // 3. 推送坏包 V3：下载后重启尝试加载，但不调用 confirmReady()（模拟启动白屏崩溃）
    activeManifest = builtV3.manifest;
    activeZip = zipV3;
    expect((await boot2.checkAndDownload()).status).toBe('ready');

    const boot3Crash = createElectronOtaUpdater({
      userDataDir,
      distDir: builtInDist,
      nativeVersion: testNativeVersion,
      nativeApiVersion: 1,
      fetchImpl: mockFetch,
    });
    await boot3Crash.initOnBoot();
    expect(boot3Crash.getActiveOtaDir()).toContain(builtV3.manifest.bundleHash);
    // 故意不调用 boot3Crash.confirmReady()

    // 4. 第四次冷启动：看门狗发现 V3 未确认，自动回滚到 V2 并拉黑 V3
    const boot4Recovered = createElectronOtaUpdater({
      userDataDir,
      distDir: builtInDist,
      nativeVersion: testNativeVersion,
      nativeApiVersion: 1,
      fetchImpl: mockFetch,
    });
    await boot4Recovered.initOnBoot();
    expect(boot4Recovered.getActiveOtaDir()).toContain(builtV2.manifest.bundleHash);
    expect(boot4Recovered.getState().rolledBackFrom).toBe(builtV3.manifest.bundleVersion);
    // 坏版本已被拉黑，静默检查不再重复下载 V3
    expect((await boot4Recovered.checkAndDownload()).status).toBe('up-to-date');

    // 5. 原生壳升级到更高版本：自动清理旧热更包，使用新版内置前端
    const boot5UpgradedShell = createElectronOtaUpdater({
      userDataDir,
      distDir: builtInDist,
      nativeVersion: upgradedNativeVersion,
      nativeApiVersion: 1,
      fetchImpl: mockFetch,
    });
    await boot5UpgradedShell.initOnBoot();
    expect(boot5UpgradedShell.getActiveOtaDir()).toBeNull();
    expect(boot5UpgradedShell.getState().isUsingOta).toBe(false);
  });

  it('auto-rolls back and reloads via in-process watchdog when applyNow fails to confirm ready', async () => {
    const builtInDist = await makeMockDist('BUILT-IN');
    await buildOtaArtifacts({ distDir: builtInDist, metaOnly: true });

    const badDist = await makeMockDist('BAD-BUNDLE');
    const builtBad = await buildOtaArtifacts({
      distDir: badDist,
      now: new Date('2026-12-31T11:00:00Z'),
    });
    const badZip = await fs.readFile(builtBad.zipPath);

    const userDataDir = await makeTempDir('ebbinghaus-ota-watchdog-');
    const onReloadWindow = vi.fn(async () => {});
    const mockFetch = vi.fn(async (url) => {
      if (String(url).endsWith('/manifest.json')) {
        return new Response(JSON.stringify(builtBad.manifest), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(badZip, { status: 200 });
    });

    const updater = createElectronOtaUpdater({
      userDataDir,
      distDir: builtInDist,
      nativeVersion: builtBad.manifest.minNativeVersion,
      nativeApiVersion: 1,
      fetchImpl: mockFetch,
      onReloadWindow,
      bootWatchdogTimeoutMs: 40,
    });
    await updater.initOnBoot();
    expect((await updater.checkAndDownload()).status).toBe('ready');

    const applied = await updater.applyNow();
    expect(applied.ok).toBe(true);
    expect(updater.getActiveOtaDir()).toContain(builtBad.manifest.bundleHash);

    // 模拟前端未调用 confirmReady()，等待看门狗触发自动回滚与重载
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(updater.getActiveOtaDir()).toBeNull();
    expect(updater.getState().rolledBackFrom).toBe(builtBad.manifest.bundleVersion);
    expect(onReloadWindow).toHaveBeenCalledTimes(2);
  });

  it('resolves overlay static assets with fallback to built-in dist', async () => {
    const builtInDist = await makeMockDist('BUILT-IN');
    const otaDir = await makeTempDir('ebbinghaus-ota-overlay-');
    await fs.writeFile(path.join(otaDir, 'index.html'), '<html>OTA</html>');

    expect(
      await resolveOverlayStaticAssetPath({ distDir: builtInDist, otaDir, pathname: '/study' })
    ).toBe(path.join(otaDir, 'index.html'));
    expect(
      await resolveOverlayStaticAssetPath({
        distDir: builtInDist,
        otaDir,
        pathname: '/dicts/cet4-core.json',
      })
    ).toBe(path.join(builtInDist, 'dicts', 'cet4-core.json'));
  });
});
