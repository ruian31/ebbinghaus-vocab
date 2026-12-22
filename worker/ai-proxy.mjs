const MAX_REQUEST_BYTES = 64 * 1024;
const UPSTREAM_TIMEOUT_MS = 28_000;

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

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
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

  return { ok: true, url: parsed.toString() };
}

/**
 * 无状态 AI 跨域转发处理器（同时供 Cloudflare Worker 与 Vite 本地开发中间件复用）
 * 不记录任何 API Key 或请求体内容，仅做同源跨域转发与 SSRF 安全校验。
 */
export async function handleAiProxyRequest(request, options = {}) {
  const allowLocalhost = Boolean(options.allowLocalhost);

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: { message: 'Method Not Allowed' } }, 405);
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

  if (!envelope || typeof envelope !== 'object') {
    return jsonResponse({ error: { message: '无效的代理请求结构' } }, 400);
  }

  const check = validateTargetUrl(envelope.url, allowLocalhost);
  if (!check.ok) {
    return jsonResponse({ error: { message: check.error } }, 400);
  }

  const upstreamMethod =
    String(envelope.method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST';

  const upstreamHeaders = new Headers();
  if (envelope.headers && typeof envelope.headers === 'object') {
    for (const [k, v] of Object.entries(envelope.headers)) {
      const lower = String(k).toLowerCase();
      if (!ALLOWED_UPSTREAM_HEADERS.has(lower)) continue;
      if (typeof v !== 'string') continue;
      if (upstreamMethod === 'GET' && lower === 'content-type') continue;
      upstreamHeaders.set(lower, v);
    }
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
      signal: controller.signal,
    };
    if (upstreamMethod === 'POST') {
      fetchInit.body =
        typeof envelope.body === 'string'
          ? envelope.body
          : JSON.stringify(envelope.body ?? {});
    }
    const upstreamRes = await fetch(check.url, fetchInit);

    const responseText = await upstreamRes.text();
    const contentType =
      upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';

    return new Response(responseText, {
      status: upstreamRes.status,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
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
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ai-proxy') {
      return handleAiProxyRequest(request, { allowLocalhost: false });
    }
    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
