import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error worker/release-proxy.mjs 为纯 ESM 模块
import { handleReleaseProxyRequest, normalizeGitHubRelease, resetReleaseProxyState } from '../../../worker/release-proxy.mjs';

describe('worker/release-proxy', () => {
  beforeEach(() => {
    resetReleaseProxyState();
  });

  it('normalizes GitHub release response and caches subsequent requests', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v1.2.0',
          name: 'v1.2.0',
          body: '## 更新内容\n- 新增更新弹窗',
          published_at: '2026-12-30T04:00:00Z',
          html_url: 'https://github.com/ruian31/ebbinghaus-vocab/releases/tag/v1.2.0',
          prerelease: false,
          assets: [
            {
              name: 'ebbinghaus-vocab-v1.2.0.apk',
              size: 16_000_000,
              browser_download_url:
                'https://github.com/ruian31/ebbinghaus-vocab/releases/download/v1.2.0/ebbinghaus-vocab-v1.2.0.apk',
              content_type: 'application/vnd.android.package-archive',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const req1 = new Request('https://app.ebbinghaus-vocab.workers.dev/api/releases/latest', {
      method: 'GET',
      headers: { Origin: 'https://localhost' },
    });
    const res1 = await handleReleaseProxyRequest(req1, {
      fetchImpl,
      now: () => 1_000_000,
      rateLimit: false,
    });
    expect(res1.status).toBe(200);
    expect(res1.headers.get('X-Release-Cache')).toBe('MISS');
    expect(res1.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');

    const body1 = await res1.json();
    expect(body1.version).toBe('1.2.0');
    expect(body1.assets).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // 命中进程内缓存，不重复请求 GitHub
    const res2 = await handleReleaseProxyRequest(req1, {
      fetchImpl,
      now: () => 1_010_000,
      rateLimit: false,
    });
    expect(res2.status).toBe(200);
    expect(res2.headers.get('X-Release-Cache')).toBe('HIT-MEM');
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // refresh=1 绕过缓存强制拉取
    const reqRefresh = new Request(
      'https://app.ebbinghaus-vocab.workers.dev/api/releases/latest?refresh=1',
      { method: 'GET' }
    );
    const res3 = await handleReleaseProxyRequest(reqRefresh, {
      fetchImpl,
      now: () => 1_020_000,
      rateLimit: false,
    });
    expect(res3.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('rejects non-GET methods and enforces rate limits', async () => {
    const postRes = await handleReleaseProxyRequest(
      new Request('https://app.ebbinghaus-vocab.workers.dev/api/releases/latest', {
        method: 'POST',
      }),
      { rateLimit: false }
    );
    expect(postRes.status).toBe(405);

    const req = new Request('https://app.ebbinghaus-vocab.workers.dev/api/releases/latest', {
      method: 'GET',
      headers: { 'cf-connecting-ip': '203.0.113.10' },
    });
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 404 }));
    await handleReleaseProxyRequest(req, {
      fetchImpl,
      rateLimit: { maxRequests: 1, windowMs: 60_000 },
      now: () => 5000,
    });
    const limited = await handleReleaseProxyRequest(req, {
      fetchImpl,
      rateLimit: { maxRequests: 1, windowMs: 60_000 },
      now: () => 6000,
    });
    expect(limited.status).toBe(429);
  });

  it('falls back to rate-limit-free GitHub web endpoints when API returns 403', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('api.github.com')) {
        return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 });
      }
      if (url.endsWith('/releases/latest')) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: 'https://github.com/ruian31/ebbinghaus-vocab/releases/tag/v1.1.0',
          },
        });
      }
      if (url.endsWith('/releases.atom')) {
        return new Response(
          `<feed><entry><link href="https://github.com/ruian31/ebbinghaus-vocab/releases/tag/v1.1.0"/><title>v1.1.0</title><updated>2026-12-28T09:20:48Z</updated><content type="html">&lt;h2&gt;新增功能&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;词根查词&lt;/li&gt;&lt;/ul&gt;</content></entry></feed>`,
          { status: 200, headers: { 'Content-Type': 'application/atom+xml' } }
        );
      }
      if (url.includes('/releases/expanded_assets/v1.1.0')) {
        return new Response(
          `<ul><li><a href="/ruian31/ebbinghaus-vocab/releases/download/v1.1.0/ebbinghaus-vocab-v1.1.0.apk">apk</a><span>16.3 MB</span></li><li><a href="/ruian31/ebbinghaus-vocab/releases/download/v1.1.0/ebbinghaus-vocab_1.1.0_amd64.deb">deb</a><span>104 MB</span></li></ul>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const req = new Request('https://app.ebbinghaus-vocab.workers.dev/api/releases/latest', {
      method: 'GET',
    });
    const res = await handleReleaseProxyRequest(req, {
      fetchImpl,
      rateLimit: false,
      now: () => 2_000_000,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Release-Cache')).toBe('FALLBACK-WEB');
    const body = await res.json();
    expect(body.version).toBe('1.1.0');
    expect(body.body).toContain('<h2>新增功能</h2>');
    expect(body.assets).toHaveLength(2);
    expect(body.assets[0].name).toBe('ebbinghaus-vocab-v1.1.0.apk');
    expect(body.assets[0].size).toBeGreaterThan(16_000_000);
  });

  it('returns null for malformed release payload', () => {
    expect(normalizeGitHubRelease(null)).toBeNull();
    expect(normalizeGitHubRelease({})).toBeNull();
  });
});
