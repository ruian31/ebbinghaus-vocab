const BAIDU_TTS_ENDPOINT = 'https://fanyi.baidu.com/gettts';
const MAX_TEXT_LENGTH = 240;
const MIN_AUDIO_BYTES = 128;
const MAX_AUDIO_BYTES = 512 * 1024;
const UPSTREAM_TIMEOUT_MS = 8_000;
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 天强缓存，全站相同词库例句只合成一次

const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 60;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_BUCKETS = 2000;

const rateLimitBuckets = new Map();

export function resetTtsProxyRateLimitBuckets() {
  rateLimitBuckets.clear();
}

function jsonError(message, status = 400, extraHeaders = {}) {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function normalizeOrigin(rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return null;
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function parseAllowedOrigins(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(',');
  const result = [];
  for (const item of items) {
    const normalized = normalizeOrigin(item);
    if (normalized) result.push(normalized);
  }
  return result;
}

function isLocalhostHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

function isCapacitorOrigin(rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return false;
  const lower = rawOrigin.trim().toLowerCase();
  return (
    lower === 'https://localhost' ||
    lower === 'http://localhost' ||
    lower === 'capacitor://localhost' ||
    lower.startsWith('https://localhost/') ||
    lower.startsWith('http://localhost/') ||
    lower.startsWith('capacitor://localhost/')
  );
}

/**
 * 校验同源与防盗链（兼容浏览器 <audio> 请求可能省略 Origin、以及 Capacitor 原生 App 兜底回源）
 */
function validateTtsOrigin(request, options) {
  const allowLocalhost = Boolean(options.allowLocalhost);
  let requestOrigin = null;
  try {
    requestOrigin = new URL(request.url).origin.toLowerCase();
  } catch {
    return { ok: false, error: '请求地址无效' };
  }

  const allowedSet = new Set([requestOrigin, ...parseAllowedOrigins(options.allowedOrigins)]);

  const isAllowedOriginValue = (raw) => {
    if (isCapacitorOrigin(raw)) return true;
    const normalized = normalizeOrigin(raw);
    if (!normalized) return false;
    if (allowedSet.has(normalized)) return true;
    if (allowLocalhost) {
      try {
        return isLocalhostHost(new URL(normalized).hostname);
      } catch {
        return false;
      }
    }
    return false;
  };

  const secFetchSite = (request.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    const originHeader = request.headers.get('origin');
    const refererHeader = request.headers.get('referer');
    if (
      !(originHeader && isAllowedOriginValue(originHeader)) &&
      !(refererHeader && isAllowedOriginValue(refererHeader))
    ) {
      return { ok: false, error: '禁止跨站盗链调用本站语音接口' };
    }
  }

  const originHeader = request.headers.get('origin');
  if (originHeader !== null && !isAllowedOriginValue(originHeader)) {
    return { ok: false, error: '请求 Origin 非本站来源，拒绝访问' };
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader && !isAllowedOriginValue(refererHeader)) {
    return { ok: false, error: '请求 Referer 非本站来源，拒绝访问' };
  }

  return { ok: true };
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

  const maxRequests = Math.max(1, Number(cfg?.maxRequests ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS));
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

/**
 * 校验并规整待合成的英文例句与口音参数
 */
export function parseTtsQueryParams(url) {
  const rawText = (url.searchParams.get('text') || '').trim().replace(/\s+/g, ' ');
  if (!rawText) {
    return { ok: false, error: '缺少待朗读文本 text 参数' };
  }
  if (rawText.length > MAX_TEXT_LENGTH) {
    return { ok: false, error: `待朗读文本超出长度限制（最多 ${MAX_TEXT_LENGTH} 字符）` };
  }
  if (!/[a-zA-Z]/.test(rawText)) {
    return { ok: false, error: '仅支持英文单词与例句朗读' };
  }
  if (/[\u4e00-\u9fff]/.test(rawText) || /[\u0000-\u001f\u007f]/.test(rawText)) {
    return { ok: false, error: '待朗读文本包含不支持的字符' };
  }

  const rawAccent = (url.searchParams.get('accent') || 'en-US').trim();
  const accent = rawAccent === 'en-GB' ? 'en-GB' : 'en-US';
  return { ok: true, text: rawText, accent };
}

/**
 * 构造上游百度翻译语音 URL（支持 uk 英音 / en 美音；后端代拉不携带前端 Referer 以绕开防盗链）
 * 后续若切换 Cloudflare Workers AI / Azure Speech，只需替换本函数与下方拉流逻辑即可。
 */
export function buildBaiduTtsUpstreamUrl(text, accent) {
  const lan = accent === 'en-GB' ? 'uk' : 'en';
  return `${BAIDU_TTS_ENDPOINT}?lan=${lan}&text=${encodeURIComponent(text)}&spd=3&source=web`;
}

async function fetchBaiduTtsAudio(text, accent, fetchImpl, signal) {
  const upstreamUrl = buildBaiduTtsUpstreamUrl(text, accent);
  const upstreamRes = await fetchImpl(upstreamUrl, {
    method: 'GET',
    headers: {
      Accept: 'audio/mpeg, audio/*;q=0.9',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
    redirect: 'manual',
    signal,
  });

  if (upstreamRes.status !== 200) {
    return { ok: false, status: 502, error: `上游语音服务返回异常状态（${upstreamRes.status}）` };
  }

  const contentType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('audio/')) {
    return { ok: false, status: 502, error: '上游语音服务未返回有效音频流' };
  }

  const bytes = await upstreamRes.arrayBuffer();
  if (bytes.byteLength < MIN_AUDIO_BYTES || bytes.byteLength > MAX_AUDIO_BYTES) {
    return { ok: false, status: 502, error: '上游语音音频体积极端异常' };
  }

  return {
    ok: true,
    bytes,
    contentType: contentType.split(';')[0] || 'audio/mpeg',
  };
}

/**
 * 解析 HTTP Byte Range 头（iOS Safari / WebKit 的 <audio> 强制先发 Range: bytes=0-1 探测，
 * 必须返回 206 Partial Content + Content-Range 才能正常起播）。
 */
export function parseSingleByteRange(rangeHeader, totalLength) {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return { invalid: true };

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return { invalid: true };

  let start;
  let end;
  if (rawStart === '') {
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return { invalid: true };
    start = Math.max(0, totalLength - suffixLen);
    end = totalLength - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === '' ? totalLength - 1 : Math.min(totalLength - 1, Number(rawEnd));
  }

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start >= totalLength ||
    end < start
  ) {
    return { invalid: true };
  }

  return { invalid: false, start, end };
}

function buildAudioRangeAwareResponse(bytes, contentType, request) {
  const totalLength = bytes.byteLength;
  const baseHeaders = {
    'Content-Type': contentType,
    'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}, immutable`,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  };

  const rangeHeader = request.headers.get('range');
  if (rangeHeader) {
    const parsedRange = parseSingleByteRange(rangeHeader, totalLength);
    if (parsedRange?.invalid) {
      return new Response(null, {
        status: 416,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes */${totalLength}`,
        },
      });
    }
    if (parsedRange) {
      const sliced = bytes.slice(parsedRange.start, parsedRange.end + 1);
      const partialHeaders = {
        ...baseHeaders,
        'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${totalLength}`,
        'Content-Length': String(sliced.byteLength),
      };
      if (request.method === 'HEAD') {
        return new Response(null, { status: 206, headers: partialHeaders });
      }
      return new Response(sliced, { status: 206, headers: partialHeaders });
    }
  }

  const fullHeaders = {
    ...baseHeaders,
    'Content-Length': String(totalLength),
  };
  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers: fullHeaders });
  }
  return new Response(bytes, { status: 200, headers: fullHeaders });
}

function getDefaultEdgeCache(options) {
  if (options.cache !== undefined) return options.cache;
  if (typeof caches !== 'undefined' && caches && caches.default) {
    return caches.default;
  }
  return null;
}

/**
 * 同源英文例句语音代理处理器（供 Cloudflare Worker 与 Vite 本地开发中间件共用）：
 * - 防跨站盗链（Sec-Fetch-Site / Origin / Referer）
 * - 严格英文长度/字符校验与 Isolate 级滑动窗口限流
 * - Cloudflare Edge Cache 30 天强缓存（同一词库例句全站只合成一次）
 */
export async function handleTtsProxyRequest(request, options = {}) {
  const originCheck = validateTtsOrigin(request, options);
  if (!originCheck.ok) {
    return jsonError(originCheck.error, 403);
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonError('Method Not Allowed', 405);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(request.url);
  } catch {
    return jsonError('请求地址无效', 400);
  }

  const queryCheck = parseTtsQueryParams(parsedUrl);
  if (!queryCheck.ok) {
    return jsonError(queryCheck.error, 400);
  }

  const { text, accent } = queryCheck;
  const edgeCache = getDefaultEdgeCache(options);
  const cacheKeyUrl = `https://tts-cache.ebbinghaus.internal/api/tts?accent=${accent}&text=${encodeURIComponent(
    text.toLowerCase()
  )}`;
  const cacheKey = new Request(cacheKeyUrl, { method: 'GET' });

  // 1. 优先命中 Cloudflare 边缘缓存（免限流扣减与回源，同时按需切片响应 iOS Safari Range 请求）
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        if (request.headers.get('range')) {
          const cachedBytes = await cached.arrayBuffer();
          const cachedType = cached.headers.get('content-type') || 'audio/mpeg';
          return buildAudioRangeAwareResponse(cachedBytes, cachedType, request);
        }
        if (request.method === 'HEAD') {
          return new Response(null, { status: 200, headers: cached.headers });
        }
        return cached;
      }
    } catch {
      // 缓存读取异常不影响正常回源
    }
  }

  // 2. 限流校验（仅针对未命中边缘缓存的回源请求）
  const rateCheck = checkRateLimit(request, options);
  if (!rateCheck.ok) {
    return jsonError('语音请求过于频繁，请稍后再试', 429, {
      'Retry-After': String(rateCheck.retryAfterSec),
    });
  }

  // 3. 回源合成音频
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeoutMs = Math.max(1000, Number(options.timeoutMs ?? UPSTREAM_TIMEOUT_MS));
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const result = await fetchBaiduTtsAudio(text, accent, fetchImpl, controller.signal);
    if (!result.ok) {
      return jsonError(result.error, result.status);
    }

    const cacheHeaders = {
      'Content-Type': result.contentType,
      'Content-Length': String(result.bytes.byteLength),
      'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}, immutable`,
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
    };

    if (edgeCache) {
      const fullCacheResponse = new Response(result.bytes.slice(0), {
        status: 200,
        headers: cacheHeaders,
      });
      const putPromise = edgeCache.put(cacheKey, fullCacheResponse).catch(() => {});
      if (options.ctx && typeof options.ctx.waitUntil === 'function') {
        options.ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    }

    return buildAudioRangeAwareResponse(result.bytes, result.contentType, request);
  } catch (err) {
    const isTimeout = err && typeof err === 'object' && err.name === 'AbortError';
    return jsonError(
      isTimeout ? '语音合成超时，请稍后重试' : '无法连接到上游语音服务',
      isTimeout ? 504 : 502
    );
  } finally {
    clearTimeout(timer);
  }
}
