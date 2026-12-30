const GITHUB_OWNER = 'ruian31';
const GITHUB_REPO = 'ebbinghaus-vocab';
const GITHUB_REPO_WEB_BASE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const GITHUB_LATEST_RELEASE_WEB = `${GITHUB_REPO_WEB_BASE}/releases/latest`;
const GITHUB_RELEASES_ATOM = `${GITHUB_REPO_WEB_BASE}/releases.atom`;
const UPSTREAM_TIMEOUT_MS = 10_000;
const EDGE_CACHE_TTL_SECONDS = 600; // Cloudflare 边缘缓存 10 分钟，避免触碰 GitHub 60 次/小时限流
const CLIENT_CACHE_TTL_SECONDS = 300;
const MEMORY_CACHE_TTL_MS = 5 * 60 * 1000;

const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_BUCKETS = 2000;

const rateLimitBuckets = new Map();
let memoryCacheEntry = null;

export function resetReleaseProxyState() {
  rateLimitBuckets.clear();
  memoryCacheEntry = null;
}

function getClientIp(request) {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
}

function checkRateLimit(request, options) {
  const allowLocalhost = Boolean(options.allowLocalhost);
  const cfg = options.rateLimit;
  if (cfg === false || (allowLocalhost && !cfg)) {
    return { ok: true };
  }

  const maxRequests = Math.max(
    1,
    Number(cfg?.maxRequests ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS)
  );
  const windowMs = Math.max(1000, Number(cfg?.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS));
  const now = typeof options.now === 'function' ? options.now() : Date.now();
  const clientKey = getClientIp(request);
  const cutoff = now - windowMs;

  let timestamps = rateLimitBuckets.get(clientKey);
  timestamps = timestamps ? timestamps.filter((t) => t > cutoff) : [];

  if (timestamps.length >= maxRequests) {
    rateLimitBuckets.set(clientKey, timestamps);
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { ok: false, retryAfterSec };
  }

  timestamps.push(now);
  rateLimitBuckets.set(clientKey, timestamps);

  if (rateLimitBuckets.size > MAX_RATE_LIMIT_BUCKETS) {
    for (const [key, list] of rateLimitBuckets.entries()) {
      const fresh = list.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        rateLimitBuckets.delete(key);
      } else {
        rateLimitBuckets.set(key, fresh);
      }
      if (rateLimitBuckets.size <= MAX_RATE_LIMIT_BUCKETS * 0.75) {
        break;
      }
    }
  }

  return { ok: true };
}

function buildCorsHeaders(request) {
  const origin = (request.headers.get('origin') || '').trim();
  const headers = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept, Cache-Control',
    'Access-Control-Max-Age': '86400',
    'X-Content-Type-Options': 'nosniff',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  } else {
    headers['Access-Control-Allow-Origin'] = '*';
  }
  return headers;
}

function jsonResponse(request, payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(request),
      ...extraHeaders,
    },
  });
}

function decodeXmlEntities(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseHumanByteSize(raw) {
  const match = /(\d+(?:\.\d+)?)\s*(Bytes|B|KB|MB|GB)/i.exec(String(raw || ''));
  if (!match) return 0;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return 0;
  const unit = match[2].toUpperCase();
  if (unit === 'GB') return Math.round(value * 1024 * 1024 * 1024);
  if (unit === 'MB') return Math.round(value * 1024 * 1024);
  if (unit === 'KB') return Math.round(value * 1024);
  return Math.round(value);
}

export function parseExpandedAssetsHtml(html, tagName) {
  if (!html || typeof html !== 'string' || !tagName) return [];
  const escapedTag = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hrefRe = new RegExp(
    `href="(/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${escapedTag}/([^"]+))"`,
    'g'
  );
  const items = [];
  const seen = new Set();
  const rows = html.split(/<li\b/i);

  for (const row of rows) {
    hrefRe.lastIndex = 0;
    const linkMatch = hrefRe.exec(row);
    if (!linkMatch) continue;
    const relPath = linkMatch[1];
    const encodedName = linkMatch[2];
    let name = encodedName;
    try {
      name = decodeURIComponent(encodedName);
    } catch {
      // keep raw
    }
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const sizeMatch = />(\d+(?:\.\d+)?\s*(?:Bytes|B|KB|MB|GB))<\/span>/i.exec(row);
    items.push({
      name,
      size: sizeMatch ? parseHumanByteSize(sizeMatch[1]) : 0,
      downloadUrl: `https://github.com${relPath}`,
      contentType: '',
    });
  }

  return items;
}

export function parseReleaseAtomEntry(atomXml, tagName) {
  if (!atomXml || typeof atomXml !== 'string') return null;
  const entries = atomXml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
  const encodedTag = encodeURIComponent(tagName);

  const matched =
    entries.find(
      (entry) =>
        entry.includes(`/releases/tag/${tagName}"`) ||
        entry.includes(`/releases/tag/${encodedTag}"`) ||
        entry.includes(`/${tagName}</id>`)
    ) || entries[0];

  if (!matched) return null;

  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(matched);
  const updatedMatch = /<updated[^>]*>([\s\S]*?)<\/updated>/i.exec(matched);
  const contentMatch = /<content[^>]*>([\s\S]*?)<\/content>/i.exec(matched);

  return {
    name: titleMatch ? decodeXmlEntities(titleMatch[1]).trim() : tagName,
    publishedAt: updatedMatch ? updatedMatch[1].trim() : '',
    body: contentMatch ? decodeXmlEntities(contentMatch[1]).trim() : '',
  };
}

/**
 * 无限流兜底：通过 github.com 公开页面（releases/latest 重定向 + releases.atom + expanded_assets）解析最新 Release，
 * 彻底绕开 api.github.com 未登录单 IP 60 次/小时限流（代理/Cloudflare 共享出口 IP 常见 403）。
 */
async function fetchReleaseFromWebFallback(fetchImpl, signal) {
  const webHeaders = {
    'User-Agent': 'ebbinghaus-vocab-updater/1.0',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  };

  const latestRes = await fetchImpl(GITHUB_LATEST_RELEASE_WEB, {
    method: 'GET',
    headers: webHeaders,
    redirect: 'manual',
    signal,
  });

  let tagName = '';
  const location = latestRes.headers.get('location') || latestRes.url || '';
  const tagMatch = /\/releases\/tag\/([^/?#]+)/i.exec(location);
  if (tagMatch) {
    try {
      tagName = decodeURIComponent(tagMatch[1]).trim();
    } catch {
      tagName = tagMatch[1].trim();
    }
  }

  if (!tagName) {
    if (latestRes.status === 404) {
      return { notFound: true };
    }
    return null;
  }

  const version = tagName.replace(/^v/i, '').trim();
  if (!version) return null;

  const assetsUrl = `${GITHUB_REPO_WEB_BASE}/releases/expanded_assets/${encodeURIComponent(tagName)}`;
  const [atomRes, assetsRes] = await Promise.all([
    fetchImpl(GITHUB_RELEASES_ATOM, { method: 'GET', headers: webHeaders, signal }).catch(() => null),
    fetchImpl(assetsUrl, { method: 'GET', headers: webHeaders, signal }).catch(() => null),
  ]);

  const atomXml = atomRes && atomRes.ok ? await atomRes.text() : '';
  const assetsHtml = assetsRes && assetsRes.ok ? await assetsRes.text() : '';
  const entry = parseReleaseAtomEntry(atomXml, tagName);
  const assets = parseExpandedAssetsHtml(assetsHtml, tagName);

  return {
    release: {
      tagName,
      version,
      name: entry?.name || tagName,
      body: entry?.body || '',
      publishedAt: entry?.publishedAt || '',
      htmlUrl: `${GITHUB_REPO_WEB_BASE}/releases/tag/${encodeURIComponent(tagName)}`,
      prerelease: false,
      assets,
    },
  };
}

export function normalizeGitHubRelease(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const tagName = typeof raw.tag_name === 'string' ? raw.tag_name.trim() : '';
  if (!tagName) return null;

  const version = tagName.replace(/^v/i, '').trim();
  if (!version) return null;

  const assets = Array.isArray(raw.assets)
    ? raw.assets
        .filter((asset) => asset && typeof asset === 'object')
        .map((asset) => ({
          name: typeof asset.name === 'string' ? asset.name.trim() : '',
          size: typeof asset.size === 'number' && Number.isFinite(asset.size) ? asset.size : 0,
          downloadUrl:
            typeof asset.browser_download_url === 'string'
              ? asset.browser_download_url.trim()
              : '',
          contentType: typeof asset.content_type === 'string' ? asset.content_type.trim() : '',
        }))
        .filter((asset) => asset.name && /^https?:\/\//i.test(asset.downloadUrl))
    : [];

  return {
    tagName,
    version,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : tagName,
    body: typeof raw.body === 'string' ? raw.body : '',
    publishedAt: typeof raw.published_at === 'string' ? raw.published_at : '',
    htmlUrl:
      typeof raw.html_url === 'string' && /^https?:\/\//i.test(raw.html_url)
        ? raw.html_url
        : `${GITHUB_REPO_WEB_BASE}/releases/tag/${encodeURIComponent(tagName)}`,
    prerelease: Boolean(raw.prerelease),
    assets,
  };
}

/**
 * 固定仓库的 GitHub Latest Release 边缘缓存代理（仅读 ruian31/ebbinghaus-vocab，防止限流与国内直连不稳定）
 */
export async function handleReleaseProxyRequest(request, options = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...buildCorsHeaders(request),
        'Cache-Control': 'no-store',
      },
    });
  }

  if (request.method !== 'GET') {
    return jsonResponse(
      request,
      { error: { message: 'Method Not Allowed' } },
      405,
      { 'Cache-Control': 'no-store' }
    );
  }

  const rateCheck = checkRateLimit(request, options);
  if (!rateCheck.ok) {
    return jsonResponse(
      request,
      { error: { message: '检查更新过于频繁，请稍后再试' } },
      429,
      {
        'Cache-Control': 'no-store',
        'Retry-After': String(rateCheck.retryAfterSec),
      }
    );
  }

  const now = typeof options.now === 'function' ? options.now() : Date.now();
  const forceRefresh = new URL(request.url).searchParams.get('refresh') === '1';

  // 1. Cloudflare Edge Cache（所有客户端共享，彻底规避 GitHub API 60 次/小时限制）
  const edgeCache =
    typeof caches !== 'undefined' && caches && caches.default ? caches.default : null;
  const cacheKey = new Request(
    `https://cache.ebbinghaus.internal/releases/latest/${GITHUB_OWNER}/${GITHUB_REPO}`,
    { method: 'GET' }
  );

  if (edgeCache && !forceRefresh) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const bodyText = await cached.text();
        return new Response(bodyText, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${CLIENT_CACHE_TTL_SECONDS}, s-maxage=${EDGE_CACHE_TTL_SECONDS}`,
            'X-Release-Cache': 'HIT-EDGE',
            ...buildCorsHeaders(request),
          },
        });
      }
    } catch {
      // 忽略边缘缓存异常，继续回源
    }
  }

  // 2. 进程内短缓存（供 Electron / Vite 本地开发 / Isolate 复用）
  if (!forceRefresh && memoryCacheEntry && now - memoryCacheEntry.fetchedAt < MEMORY_CACHE_TTL_MS) {
    return jsonResponse(request, memoryCacheEntry.payload, 200, {
      'Cache-Control': `public, max-age=${CLIENT_CACHE_TTL_SECONDS}`,
      'X-Release-Cache': 'HIT-MEM',
    });
  }

  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ebbinghaus-vocab-updater/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const token =
      typeof options.githubToken === 'string' && options.githubToken.trim()
        ? options.githubToken.trim()
        : '';
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let normalized = null;
    let sourceLabel = 'MISS';
    let lastStatus = 502;

    const upstreamRes = await fetchImpl(GITHUB_LATEST_RELEASE_API, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    lastStatus = upstreamRes.status;

    if (upstreamRes.status === 404) {
      return jsonResponse(
        request,
        { error: { message: '尚未发布任何正式版本' } },
        404,
        { 'Cache-Control': 'no-store' }
      );
    }

    if (upstreamRes.ok) {
      const raw = await upstreamRes.json();
      normalized = normalizeGitHubRelease(raw);
    } else if (upstreamRes.status === 403 || upstreamRes.status === 429 || upstreamRes.status >= 500) {
      // GitHub API 触发 IP 限流或临时波动时，自动切到无限流 Web 端点兜底
      const webFallback = await fetchReleaseFromWebFallback(fetchImpl, controller.signal).catch(
        () => null
      );
      if (webFallback?.notFound) {
        return jsonResponse(
          request,
          { error: { message: '尚未发布任何正式版本' } },
          404,
          { 'Cache-Control': 'no-store' }
        );
      }
      if (webFallback?.release) {
        normalized = webFallback.release;
        sourceLabel = 'FALLBACK-WEB';
      }
    }

    if (!normalized) {
      if (memoryCacheEntry) {
        return jsonResponse(request, memoryCacheEntry.payload, 200, {
          'Cache-Control': 'public, max-age=60',
          'X-Release-Cache': 'STALE-MEM',
        });
      }
      return jsonResponse(
        request,
        { error: { message: `版本服务暂时不可用（HTTP ${lastStatus}）` } },
        lastStatus === 403 ? 503 : 502,
        { 'Cache-Control': 'no-store' }
      );
    }

    memoryCacheEntry = { payload: normalized, fetchedAt: now };

    if (edgeCache) {
      const cacheRes = new Response(JSON.stringify(normalized), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
        },
      });
      const putPromise = edgeCache.put(cacheKey, cacheRes).catch(() => {});
      if (options.ctx && typeof options.ctx.waitUntil === 'function') {
        options.ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    }

    return jsonResponse(request, normalized, 200, {
      'Cache-Control': `public, max-age=${CLIENT_CACHE_TTL_SECONDS}, s-maxage=${EDGE_CACHE_TTL_SECONDS}`,
      'X-Release-Cache': sourceLabel,
    });
  } catch (err) {
    if (memoryCacheEntry) {
      return jsonResponse(request, memoryCacheEntry.payload, 200, {
        'Cache-Control': 'public, max-age=60',
        'X-Release-Cache': 'STALE-MEM',
      });
    }
    const isTimeout = err && typeof err === 'object' && err.name === 'AbortError';
    return jsonResponse(
      request,
      {
        error: {
          message: isTimeout ? '检查更新超时，请稍后再试' : '无法连接到版本服务器，请检查网络',
        },
      },
      isTimeout ? 504 : 502,
      { 'Cache-Control': 'no-store' }
    );
  } finally {
    clearTimeout(timer);
  }
}
