import fs from 'node:fs/promises';
import path from 'node:path';

export const APP_SCHEME = 'app';
export const APP_HOST = 'ebbinghaus.local';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
};

export function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

/**
 * 将请求路径安全解析到 distDir 内，防止路径穿越，并支持 SPA History 路由回退到 index.html
 */
export async function resolveStaticAssetPath(distDir, rawPathname) {
  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(rawPathname || '/');
  } catch {
    return null;
  }

  if (decodedPath.includes('\0')) {
    return null;
  }

  const rootResolved = path.resolve(distDir);
  const relative = decodedPath.replace(/^\/+/, '');
  const candidate = path.resolve(rootResolved, relative || 'index.html');

  // 严格限制在 distDir 目录内部
  if (candidate !== rootResolved && !candidate.startsWith(`${rootResolved}${path.sep}`)) {
    return null;
  }

  try {
    const stat = await fs.stat(candidate);
    if (stat.isFile()) {
      return candidate;
    }
  } catch {
    // 继续尝试 SPA 路由回退
  }

  // 带明确文件扩展名的缺失资源直接 404，不回退到 index.html（防止缺失 JSON/JS 被当作 HTML 解析）
  if (path.extname(relative)) {
    return null;
  }

  const indexPath = path.join(rootResolved, 'index.html');
  try {
    const stat = await fs.stat(indexPath);
    if (stat.isFile()) {
      return indexPath;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * 解析带热更叠层的静态资源路径：
 * - 非 /dicts/ 请求：优先从 otaDir 读取（含 SPA index.html 回退），静态资源缺失时再回退到内置 distDir
 * - /dicts/ 请求：优先查 otaDir 精确文件，缺失时回退内置 distDir（无需在热更包里重复携带 43MB 离线词库）
 */
export async function resolveOverlayStaticAssetPath({ distDir, otaDir, pathname }) {
  if (!otaDir) {
    return resolveStaticAssetPath(distDir, pathname);
  }

  const normalizedPath = String(pathname || '/');
  const isDictPath = normalizedPath === '/dicts' || normalizedPath.startsWith('/dicts/');
  if (isDictPath) {
    const otaDict = await resolveStaticAssetPath(otaDir, normalizedPath);
    if (otaDict) return otaDict;
    return resolveStaticAssetPath(distDir, normalizedPath);
  }

  const otaFile = await resolveStaticAssetPath(otaDir, normalizedPath);
  if (otaFile) {
    return otaFile;
  }

  return resolveStaticAssetPath(distDir, normalizedPath);
}

/**
 * 创建 Electron 自定义协议处理器：
 * - /api/ai-proxy、/api/tts 与 /api/releases/latest 直接复用 worker 模块
 * - 其余静态资源与 SPA 路由优先从热更目录（若有）提供，/dicts/* 与缺失静态资产安全回退内置 distDir
 */
export function createAppProtocolHandler({
  distDir,
  getOtaDir,
  handleAiProxy,
  handleTtsProxy,
  handleReleaseProxy,
}) {
  return async (request) => {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    if (url.pathname === '/api/ai-proxy') {
      const forwardedHeaders = new Headers();
      for (const [key, value] of request.headers.entries()) {
        if (key.toLowerCase() === 'host' || key.toLowerCase() === 'origin' || key.toLowerCase() === 'referer') {
          continue;
        }
        forwardedHeaders.set(key, value);
      }
      forwardedHeaders.set('origin', 'http://localhost');
      forwardedHeaders.set('referer', 'http://localhost/');

      const method = request.method || 'POST';
      const body = method === 'GET' || method === 'HEAD' ? undefined : await request.text();
      const forwardedReq = new Request('http://localhost/api/ai-proxy', {
        method,
        headers: forwardedHeaders,
        body,
      });

      return handleAiProxy(forwardedReq, { allowLocalhost: true });
    }

    if (url.pathname === '/api/tts') {
      const forwardedHeaders = new Headers();
      for (const key of ['range', 'accept']) {
        const val = request.headers.get(key);
        if (val) forwardedHeaders.set(key, val);
      }
      forwardedHeaders.set('origin', 'http://localhost');
      forwardedHeaders.set('referer', 'http://localhost/');

      const forwardedReq = new Request(`http://localhost/api/tts${url.search}`, {
        method: request.method || 'GET',
        headers: forwardedHeaders,
      });

      return handleTtsProxy(forwardedReq, { allowLocalhost: true });
    }

    if (url.pathname === '/api/releases/latest' && typeof handleReleaseProxy === 'function') {
      const forwardedReq = new Request(`http://localhost/api/releases/latest${url.search}`, {
        method: request.method || 'GET',
      });
      return handleReleaseProxy(forwardedReq, { allowLocalhost: true });
    }

    const activeOtaDir = typeof getOtaDir === 'function' ? getOtaDir() : null;
    const filePath = await resolveOverlayStaticAssetPath({
      distDir,
      otaDir: activeOtaDir,
      pathname: url.pathname,
    });
    if (!filePath) {
      return new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    const data = await fs.readFile(filePath);
    const isIndex = path.basename(filePath) === 'index.html';
    const isHashedAsset = url.pathname.startsWith('/assets/');
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': getMimeType(filePath),
        'Cache-Control': isIndex
          ? 'no-store'
          : isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      },
    });
  };
}
