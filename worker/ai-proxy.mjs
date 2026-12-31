import { handleTtsProxyRequest } from './tts-proxy.mjs';
import { handleReleaseProxyRequest } from './release-proxy.mjs';
import { handleAdminApiRequest } from './admin-api.mjs';

const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 28_000;

const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_BUCKETS = 2000;

const ALLOWED_UPSTREAM_HEADERS = new Set([
  'accept',
  'authorization',
  'content-type',
  'x-api-key',
  'x-goog-api-key',
  'anthropic-version',
  'anthropic-dangerous-direct-browser-access',
  'http-referer',
  'x-title',
]);

const AI_AUTH_HEADERS = new Set(['authorization', 'x-api-key', 'x-goog-api-key']);

const ALLOWED_GET_PATH_RE = /\/models\/?$/i;
const ALLOWED_POST_PATH_PATTERNS = [
  { protocol: 'openai', re: /\/chat\/completions\/?$/i },
  { protocol: 'claude', re: /\/messages\/?$/i },
  { protocol: 'gemini', re: /\/models\/[^/?#]+:generateContent\/?$/i },
];

/** 进程/Isolate 级轻量滑动窗口限流桶（防御单 IP 突发刷接口；可配合 Cloudflare WAF 全局限流） */
const rateLimitBuckets = new Map();

export function resetAiProxyRateLimitBuckets() {
  rateLimitBuckets.clear();
}

function isPrivateIpv4(hostname) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) return false;
  const [a, b, c, d] = match.slice(1).map((n) => Number(n));
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true; // 组播与保留地址段
  return false;
}

function isLocalhostHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

function isBlockedHost(hostname, allowLocalhost) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (allowLocalhost && isLocalhostHost(h)) return false;

  if (
    h === 'localhost' ||
    h === '::1' ||
    h === '::' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost')
  ) {
    return true;
  }
  if (isPrivateIpv4(h)) return true;
  // IPv6 unique local / link-local / IPv4-mapped
  if (h.includes(':')) {
    if (
      h.startsWith('fc') ||
      h.startsWith('fd') ||
      h.startsWith('fe8') ||
      h.startsWith('fe9') ||
      h.startsWith('fea') ||
      h.startsWith('feb') ||
      h.startsWith('::ffff:')
    ) {
      return true;
    }
  }
  return false;
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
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

export function parseAllowedOrigins(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(',');
  const result = [];
  for (const item of items) {
    const normalized = normalizeOrigin(item);
    if (normalized) result.push(normalized);
  }
  return result;
}

/**
 * 校验同源调用来源，拒绝外部站点跨站盗用与无来源头的公网开放代理扫描。
 */
function validateRequestOrigin(request, options) {
  const allowLocalhost = Boolean(options.allowLocalhost);
  let requestOrigin = null;
  try {
    requestOrigin = new URL(request.url).origin.toLowerCase();
  } catch {
    return { ok: false, error: '请求来源地址无效' };
  }

  const allowedSet = new Set([requestOrigin, ...parseAllowedOrigins(options.allowedOrigins)]);

  const secFetchSite = (request.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return { ok: false, error: '仅允许本站同源页面调用 AI 转发代理' };
  }

  const originHeader = request.headers.get('origin');
  const refererHeader = request.headers.get('referer');

  if (originHeader !== null) {
    const normalized = normalizeOrigin(originHeader);
    if (!normalized) {
      return { ok: false, error: '请求来源 Origin 无效，拒绝转发' };
    }
    if (allowedSet.has(normalized)) {
      return { ok: true };
    }
    if (allowLocalhost) {
      try {
        const parsedOrigin = new URL(normalized);
        if (isLocalhostHost(parsedOrigin.hostname)) {
          return { ok: true };
        }
      } catch {
        // ignore
      }
    }
    return { ok: false, error: '禁止跨站调用本站 AI 转发代理' };
  }

  if (refererHeader) {
    const normalizedReferer = normalizeOrigin(refererHeader);
    if (normalizedReferer && allowedSet.has(normalizedReferer)) {
      return { ok: true };
    }
    return { ok: false, error: '请求 Referer 非本站来源，拒绝转发' };
  }

  return { ok: false, error: '缺少同源请求头（Origin / Referer），拒绝匿名代理调用' };
}

function validateTargetUrl(rawUrl, allowLocalhost) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: '目标 API 地址格式无效' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: '不允许在目标地址中携带凭证信息' };
  }

  const isHttps = parsed.protocol === 'https:';
  const isAllowedLocalHttp =
    allowLocalhost && parsed.protocol === 'http:' && isLocalhostHost(parsed.hostname);

  if (!isHttps && !isAllowedLocalHttp) {
    return { ok: false, error: '出于安全限制，代理仅支持 HTTPS 接口地址' };
  }

  if (isBlockedHost(parsed.hostname, allowLocalhost)) {
    return { ok: false, error: '目标地址属于受限内网或本机地址，拒绝转发' };
  }

  // 禁止访问非 HTTPS 特权端口（防止端口探测 SSH/SMTP/数据库等服务），放行标准 443 及自定义中转高端口
  if (!allowLocalhost && parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || (portNum !== 443 && portNum < 1024)) {
      return { ok: false, error: '目标端口不在允许范围内' };
    }
  }

  return { ok: true, url: parsed.toString(), parsed };
}

/**
 * 约束目标路径与请求结构仅限合法 AI 接口协议，避免沦为通用公网爬虫代理：
 * - GET：仅放行模型列表接口（.../models）
 * - POST：仅放行 OpenAI (/chat/completions)、Claude (/messages)、Gemini (/models/*:generateContent)
 */
function validateAiEndpointAndPayload(parsedUrl, method, body) {
  const pathname = parsedUrl.pathname || '';

  if (method === 'GET') {
    if (!ALLOWED_GET_PATH_RE.test(pathname)) {
      return {
        ok: false,
        error: '代理仅支持转发标准 AI 模型列表接口（/models）',
      };
    }
    return { ok: true, protocol: 'models' };
  }

  const matched = ALLOWED_POST_PATH_PATTERNS.find((entry) => entry.re.test(pathname));
  if (!matched) {
    return {
      ok: false,
      error:
        '代理仅支持转发主流 AI 对话接口（/chat/completions、/messages 或 :generateContent）',
    };
  }

  let parsedBody = body;
  if (typeof body === 'string') {
    try {
      parsedBody = JSON.parse(body);
    } catch {
      return { ok: false, error: 'AI 请求体必须是合法 JSON 对象' };
    }
  }

  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return { ok: false, error: 'AI 请求体必须是 JSON 对象' };
  }

  if (matched.protocol === 'gemini') {
    if (!Array.isArray(parsedBody.contents) || parsedBody.contents.length === 0) {
      return { ok: false, error: 'Gemini 请求体缺少有效的 contents 字段' };
    }
    return { ok: true, protocol: 'gemini', serializedBody: JSON.stringify(parsedBody) };
  }

  if (typeof parsedBody.model !== 'string' || !parsedBody.model.trim()) {
    return { ok: false, error: 'AI 请求体缺少有效的 model 字段' };
  }
  if (!Array.isArray(parsedBody.messages) || parsedBody.messages.length === 0) {
    return { ok: false, error: 'AI 请求体缺少有效的 messages 字段' };
  }

  return { ok: true, protocol: matched.protocol, serializedBody: JSON.stringify(parsedBody) };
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
  if (timestamps) {
    timestamps = timestamps.filter((t) => t > cutoff);
  } else {
    timestamps = [];
  }

  if (timestamps.length >= maxRequests) {
    rateLimitBuckets.set(clientKey, timestamps);
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { ok: false, retryAfterSec };
  }

  timestamps.push(now);
  rateLimitBuckets.set(clientKey, timestamps);

  // 控制内存上限，定期清理过期桶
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

async function readBoundedResponseText(response, maxBytes) {
  const contentLength = Number(response.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false };
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    if (text.length > maxBytes) {
      return { ok: false };
    }
    return { ok: true, text };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let totalBytes = 0;
  let text = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, text };
  } finally {
    reader.releaseLock?.();
  }
}

/**
 * 无状态 AI 跨域转发处理器（同时供 Cloudflare Worker 与 Vite 本地开发中间件复用）
 * 不记录任何 API Key 或请求体内容，内置：
 * - 同源校验（Origin / Referer / Sec-Fetch-Site）
 * - AI 接口路径与请求体结构约束
 * - SSRF 内网/重定向/特权端口防护
 * - Isolate 级滑动窗口限流与响应体积上限
 */
export async function handleAiProxyRequest(request, options = {}) {
  const allowLocalhost = Boolean(options.allowLocalhost);

  const originCheck = validateRequestOrigin(request, options);
  if (!originCheck.ok) {
    return jsonResponse({ error: { message: originCheck.error } }, 403);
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

  if (request.method !== 'POST') {
    return jsonResponse({ error: { message: 'Method Not Allowed' } }, 405);
  }

  const rateCheck = checkRateLimit(request, options);
  if (!rateCheck.ok) {
    return jsonResponse(
      { error: { message: '请求过于频繁，请稍后再试' } },
      429,
      { 'Retry-After': String(rateCheck.retryAfterSec) }
    );
  }

  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch {
    return jsonResponse({ error: { message: '无法读取请求内容' } }, 400);
  }

  if (rawBody.length > MAX_REQUEST_BYTES) {
    return jsonResponse({ error: { message: '请求体超出限制（最大 64KB）' } }, 413);
  }

  let envelope;
  try {
    envelope = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: { message: '请求体必须是合法 JSON' } }, 400);
  }

  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return jsonResponse({ error: { message: '无效的代理请求结构' } }, 400);
  }

  const check = validateTargetUrl(envelope.url, allowLocalhost);
  if (!check.ok) {
    return jsonResponse({ error: { message: check.error } }, 400);
  }

  const rawMethod = String(envelope.method || 'POST').toUpperCase();
  if (rawMethod !== 'GET' && rawMethod !== 'POST') {
    return jsonResponse({ error: { message: '代理仅支持 GET 或 POST 请求' } }, 400);
  }
  const upstreamMethod = rawMethod;

  const endpointCheck = validateAiEndpointAndPayload(check.parsed, upstreamMethod, envelope.body);
  if (!endpointCheck.ok) {
    return jsonResponse({ error: { message: endpointCheck.error } }, 400);
  }

  const upstreamHeaders = new Headers();
  let hasAiAuthHeader = false;
  if (envelope.headers && typeof envelope.headers === 'object') {
    for (const [k, v] of Object.entries(envelope.headers)) {
      const lower = String(k).toLowerCase();
      if (!ALLOWED_UPSTREAM_HEADERS.has(lower)) continue;
      if (typeof v !== 'string') continue;
      const trimmedVal = v.trim();
      if (!trimmedVal) continue;
      if (upstreamMethod === 'GET' && lower === 'content-type') continue;
      if (AI_AUTH_HEADERS.has(lower)) {
        hasAiAuthHeader = true;
      }
      upstreamHeaders.set(lower, trimmedVal);
    }
  }

  if (!allowLocalhost && !hasAiAuthHeader) {
    return jsonResponse({ error: { message: '缺少 AI 接口认证头（API Key），拒绝转发' } }, 400);
  }

  if (upstreamMethod === 'POST' && !upstreamHeaders.has('content-type')) {
    upstreamHeaders.set('content-type', 'application/json');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const fetchInit = {
      method: upstreamMethod,
      headers: upstreamHeaders,
      redirect: 'manual',
      signal: controller.signal,
    };
    if (upstreamMethod === 'POST') {
      fetchInit.body = endpointCheck.serializedBody;
    }
    const upstreamRes = await fetch(check.url, fetchInit);

    // 拒绝跟随上游 3xx 重定向，防止重定向绕过 SSRF 与 AI 路径校验
    if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
      return jsonResponse(
        { error: { message: '上游接口返回重定向，出于安全限制已拒绝跟随，请检查 Base URL' } },
        502
      );
    }

    const bounded = await readBoundedResponseText(upstreamRes, MAX_RESPONSE_BYTES);
    if (!bounded.ok) {
      return jsonResponse(
        { error: { message: '上游接口返回内容过大（超过 1MB），已终止转发' } },
        502
      );
    }

    const contentType =
      upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';

    return new Response(bounded.text, {
      status: upstreamRes.status,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    const isTimeout = err && typeof err === 'object' && err.name === 'AbortError';
    return jsonResponse(
      {
        error: {
          message: isTimeout
            ? '代理转发超时，上游 AI 服务响应过慢'
            : '代理无法连接到目标 AI 接口，请检查 Base URL 是否正确',
        },
      },
      isTimeout ? 504 : 502
    );
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ai-proxy') {
      return handleAiProxyRequest(request, {
        allowLocalhost: false,
        allowedOrigins: env?.AI_PROXY_ALLOWED_ORIGINS,
      });
    }
    if (url.pathname === '/api/tts') {
      return handleTtsProxyRequest(request, {
        allowLocalhost: false,
        allowedOrigins: env?.AI_PROXY_ALLOWED_ORIGINS,
        ctx,
      });
    }
    if (url.pathname === '/api/releases/latest') {
      return handleReleaseProxyRequest(request, {
        allowLocalhost: false,
        githubToken: env?.GITHUB_RELEASE_TOKEN,
        ctx,
      });
    }
    if (url.pathname === '/api/admin' || url.pathname.startsWith('/api/admin/')) {
      return handleAdminApiRequest(request, {
        allowLocalhost: false,
        supabaseUrl: env?.SUPABASE_URL || env?.VITE_SUPABASE_URL,
        serviceRoleKey: env?.SUPABASE_SERVICE_ROLE_KEY,
        adminUserIds: env?.ADMIN_USER_IDS,
        adminUsernames: env?.ADMIN_USERNAMES,
      });
    }
    if (
      (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) &&
      env?.ASSETS &&
      typeof env.ASSETS.fetch === 'function'
    ) {
      const adminUrl = new URL('/admin.html', url.origin);
      const assetRes = await env.ASSETS.fetch(new Request(adminUrl.toString(), { method: 'GET' }));
      const headers = new Headers(assetRes.headers);
      headers.set('Cache-Control', 'no-store');
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }
    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
