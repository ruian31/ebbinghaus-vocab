import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZipBuffer } from '../electron/otaZip.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_DIST_DIR = path.join(ROOT_DIR, 'dist');

/**
 * 热更包排除规则：
 * - dicts/：43MB 离线词库，由本地内置兜底 + 独立词库热更管道管理
 * - admin.html & assets/admin-*：仅 Web 后台入口使用，客户端不携带
 * - sw.js / workbox-* / manifest.webmanifest：仅 Web PWA 使用，客户端禁止注册 SW
 * - ota/ / ota-meta.json / _headers / og-cover.png：发布元信息或社交分享图
 */
export function shouldIncludeInOtaBundle(relativePosixPath) {
  const normalized = relativePosixPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return false;
  if (normalized === 'ota' || normalized.startsWith('ota/')) return false;
  if (normalized === 'ota-meta.json') return false;
  if (normalized === 'dicts' || normalized.startsWith('dicts/')) return false;
  if (normalized === 'admin.html') return false;
  if (/^assets\/admin(?:[-.].*)?$/i.test(normalized)) return false;
  if (normalized === 'sw.js' || /^workbox-[^/]+\.js$/i.test(normalized)) return false;
  if (normalized === 'manifest.webmanifest' || normalized === '_headers') return false;
  if (normalized === 'og-cover.png') return false;
  return true;
}

async function collectFilesRecursive(rootDir, currentDir = rootDir, acc = []) {
  const entries = await fs.readdir(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await collectFilesRecursive(rootDir, fullPath, acc);
    } else if (entry.isFile()) {
      const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
      if (shouldIncludeInOtaBundle(relPath)) {
        acc.push({ relPath, fullPath });
      }
    }
  }
  return acc;
}

export async function readOtaConfig(rootDir = ROOT_DIR) {
  const pkgRaw = await fs.readFile(path.join(rootDir, 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw);
  const appVersion = String(pkg.version || '1.0.0').trim();

  let config = {};
  try {
    const configRaw = await fs.readFile(path.join(rootDir, 'ota.config.json'), 'utf8');
    config = JSON.parse(configRaw);
  } catch {
    config = {};
  }

  const minNativeVersion = String(config.minNativeVersion || appVersion).trim();
  const nativeApiVersion = Number.isInteger(Number(config.nativeApiVersion))
    ? Math.max(1, Number(config.nativeApiVersion))
    : 1;

  return {
    appVersion,
    minNativeVersion,
    nativeApiVersion,
  };
}

function formatUtcCompactStamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}`
  );
}

/**
 * 校验热更包内部引用完整性：
 * 扫描 index.html 引用的 /assets/* 及所有打包 JS/CSS 的相对静态 chunk 引用，
 * 确保绝不会因为过滤规则误删被主入口依赖的 chunk（如 Rollup 共享块）而导致线上白屏。
 */
export function verifyBundleAssetReferences(zipEntries) {
  const entrySet = new Set(zipEntries.map((e) => e.name));
  const missing = new Set();

  const indexEntry = zipEntries.find((e) => e.name === 'index.html');
  if (!indexEntry) {
    throw new Error('热更包缺少 index.html');
  }
  const indexHtml = indexEntry.data.toString('utf8');
  for (const match of indexHtml.matchAll(/(?:src|href)=["']\/(assets\/[^"'?#]+)["']/g)) {
    const ref = match[1];
    if (!entrySet.has(ref)) {
      missing.add(`index.html -> ${ref}`);
    }
  }

  for (const entry of zipEntries) {
    if (!entry.name.startsWith('assets/') || !entry.name.endsWith('.js')) continue;
    const code = entry.data.toString('utf8');
    // 匹配 ESM 静态/动态 chunk 引用，例如 from"./foo-abc.js" 或 import("./bar-123.js")
    for (const match of code.matchAll(/["'](?:\.\/|\/assets\/)([A-Za-z0-9_.-]+\.(?:js|css))["']/g)) {
      const ref = `assets/${match[1]}`;
      if (!entrySet.has(ref)) {
        missing.add(`${entry.name} -> ${ref}`);
      }
    }
  }

  if (missing.size > 0) {
    throw new Error(
      `热更包存在缺失的依赖 chunk，已中止构建以防客户端白屏：\n  - ${Array.from(missing).join('\n  - ')}`
    );
  }
}

/**
 * 为构建产物生成 OTA 元信息（dist/ota-meta.json）以及可选的完整热更包（dist/ota/bundle-<hash>.zip + manifest.json）
 */
export async function buildOtaArtifacts({
  distDir = DEFAULT_DIST_DIR,
  outputDistDir = distDir,
  rootDir = ROOT_DIR,
  metaOnly = false,
  notes = [],
  now = new Date(),
} = {}) {
  const config = await readOtaConfig(rootDir);
  const collected = await collectFilesRecursive(distDir);
  collected.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));

  if (!collected.some((item) => item.relPath === 'index.html')) {
    throw new Error(`未在 ${distDir} 中找到 index.html，请先执行 npm run build`);
  }

  const hash = crypto.createHash('sha256');
  const zipEntries = [];

  for (const item of collected) {
    const data = await fs.readFile(item.fullPath);
    hash.update(item.relPath, 'utf8');
    hash.update('\0');
    hash.update(data);
    zipEntries.push({ name: item.relPath, data });
  }

  verifyBundleAssetReferences(zipEntries);

  const bundleHash = hash.digest('hex').slice(0, 12);
  const bundleVersion = `${config.appVersion}-ota.${formatUtcCompactStamp(now)}.${bundleHash.slice(0, 6)}`;
  const publishedAt = now.toISOString();

  const meta = {
    schemaVersion: 1,
    bundleVersion,
    bundleHash,
    minNativeVersion: config.minNativeVersion,
    nativeApiVersion: config.nativeApiVersion,
    publishedAt,
  };

  const metaJson = `${JSON.stringify(meta, null, 2)}\n`;
  await fs.writeFile(path.join(outputDistDir, 'ota-meta.json'), metaJson, 'utf8');

  if (metaOnly) {
    // 清理可能残留的 dist/ota/，避免客户端离线打包把旧 zip 一起打进去
    await fs.rm(path.join(outputDistDir, 'ota'), { recursive: true, force: true });
    return {
      meta,
      manifest: null,
      zipPath: null,
      fileCount: collected.length,
    };
  }

  // 把 ota-meta.json 一并打进热更包，使客户端激活后能直接读到当前运行的 bundleVersion / bundleHash
  zipEntries.push({
    name: 'ota-meta.json',
    data: Buffer.from(metaJson, 'utf8'),
  });

  const zipBuffer = createZipBuffer(zipEntries);
  const sha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');

  const otaDir = path.join(outputDistDir, 'ota');
  await fs.rm(otaDir, { recursive: true, force: true });
  await fs.mkdir(otaDir, { recursive: true });

  const zipFileName = `bundle-${bundleHash}.zip`;
  const zipPath = path.join(otaDir, zipFileName);
  await fs.writeFile(zipPath, zipBuffer);

  const manifest = {
    schemaVersion: 1,
    bundleVersion,
    bundleHash,
    minNativeVersion: config.minNativeVersion,
    nativeApiVersion: config.nativeApiVersion,
    bundleUrl: `/ota/${zipFileName}`,
    sha256,
    size: zipBuffer.length,
    publishedAt,
    notes: Array.isArray(notes) ? notes.filter((n) => typeof n === 'string' && n.trim()) : [],
  };

  await fs.writeFile(
    path.join(otaDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );

  return {
    meta,
    manifest,
    zipPath,
    fileCount: zipEntries.length,
  };
}

function parseCliArgs(argv) {
  const metaOnly = argv.includes('--meta-only');
  const buildClient = argv.includes('--build-client');
  const notes = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--note' && argv[i + 1]) {
      notes.push(argv[++i]);
    }
  }
  return { metaOnly, buildClient, notes };
}

function buildIsolatedClientDist(tempOutDir) {
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const res = spawnSync(
    process.execPath,
    [viteBin, 'build', '--outDir', tempOutDir, '--emptyOutDir'],
    {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      env: {
        ...process.env,
        EBBINGHAUS_EXCLUDE_ADMIN: '1',
      },
    }
  );
  if (res.status !== 0) {
    throw new Error(`隔离客户端 OTA 构建失败（exit ${res.status ?? 1}）`);
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const { metaOnly, buildClient, notes } = parseCliArgs(process.argv.slice(2));
  (async () => {
    if (buildClient && !metaOnly) {
      const tempClientDir = path.join(ROOT_DIR, '.ota-client-dist');
      try {
        console.log('[build-ota] 使用 EBBINGHAUS_EXCLUDE_ADMIN=1 独立构建客户端热更产物...');
        buildIsolatedClientDist(tempClientDir);
        const result = await buildOtaArtifacts({
          distDir: tempClientDir,
          outputDistDir: DEFAULT_DIST_DIR,
          metaOnly: false,
          notes,
        });
        const kb = ((result.manifest?.size || 0) / 1024).toFixed(1);
        console.log(
          `[build-ota] 已生成热更包 dist/ota/bundle-${result.meta.bundleHash}.zip (${kb} KB, ${result.fileCount} files) 与 manifest.json`
        );
      } finally {
        await fs.rm(tempClientDir, { recursive: true, force: true });
      }
      return;
    }

    const result = await buildOtaArtifacts({ metaOnly, notes });
    if (metaOnly) {
      console.log(
        `[build-ota] 已写入 dist/ota-meta.json (hash=${result.meta.bundleHash}, files=${result.fileCount})`
      );
    } else {
      const kb = ((result.manifest?.size || 0) / 1024).toFixed(1);
      console.log(
        `[build-ota] 已生成热更包 dist/ota/bundle-${result.meta.bundleHash}.zip (${kb} KB, ${result.fileCount} files) 与 manifest.json`
      );
    }
  })().catch((err) => {
    console.error('[build-ota] 构建失败:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
