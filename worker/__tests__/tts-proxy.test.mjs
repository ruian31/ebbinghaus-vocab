import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildBaiduTtsUpstreamUrl,
  handleTtsProxyRequest,
  parseTtsQueryParams,
  resetTtsProxyRateLimitBuckets,
} from '../tts-proxy.mjs';

function makeFakeAudioBytes(size = 512) {
  const bytes = new Uint8Array(size);
  bytes[0] = 0xff;
  bytes[1] = 0xfb;
  return bytes;
}

describe('worker/tts-proxy', () => {
  beforeEach(() => {
    resetTtsProxyRateLimitBuckets();
  });

  it('validates English text, rejects Chinese/empty/oversized inputs, and builds Baidu uk/en URLs', () => {
    expect(
      parseTtsQueryParams(new URL('https://app.test/api/tts?text=Hi,%20Kelly.%20How%20are%20you%3F&accent=en-GB'))
    ).toEqual({
      ok: true,
      text: 'Hi, Kelly. How are you?',
      accent: 'en-GB',
    });

    expect(parseTtsQueryParams(new URL('https://app.test/api/tts?text=Hello')).ok).toBe(true);
    expect(parseTtsQueryParams(new URL('https://app.test/api/tts?text=')).ok).toBe(false);
    expect(parseTtsQueryParams(new URL('https://app.test/api/tts?text=你好世界')).ok).toBe(false);
    expect(
      parseTtsQueryParams(new URL(`https://app.test/api/tts?text=${'a'.repeat(241)}`)).ok
    ).toBe(false);

    expect(buildBaiduTtsUpstreamUrl('Hi, Kelly. How are you?', 'en-GB')).toBe(
      'https://fanyi.baidu.com/gettts?lan=uk&text=Hi%2C%20Kelly.%20How%20are%20you%3F&spd=3&source=web'
    );
    expect(buildBaiduTtsUpstreamUrl('Hi, Kelly. How are you?', 'en-US')).toBe(
      'https://fanyi.baidu.com/gettts?lan=en&text=Hi%2C%20Kelly.%20How%20are%20you%3F&spd=3&source=web'
    );
  });

  it('blocks cross-site hotlinking while allowing same-origin audio requests', async () => {
    const fetchSpy = vi.fn();

    const blockedRes = await handleTtsProxyRequest(
      new Request('https://app.test/api/tts?text=Hello%20world&accent=en-GB', {
        headers: {
          'sec-fetch-site': 'cross-site',
          referer: 'https://evil.example.com/page',
        },
      }),
      { cache: null, fetchImpl: fetchSpy }
    );
    expect(blockedRes.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();

    const blockedReferer = await handleTtsProxyRequest(
      new Request('https://app.test/api/tts?text=Hello%20world&accent=en-GB', {
        headers: {
          referer: 'https://other-site.com/',
        },
      }),
      { cache: null, fetchImpl: fetchSpy }
    );
    expect(blockedReferer.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('proxies audio/mpeg, populates edge cache via waitUntil, and serves subsequent hits from cache', async () => {
    const cacheStore = new Map();
    const fakeCache = {
      match: vi.fn(async (req) => cacheStore.get(req.url)?.clone() ?? undefined),
      put: vi.fn(async (req, res) => {
        cacheStore.set(req.url, res.clone());
      }),
    };
    const waitUntilPromises = [];
    const fetchSpy = vi.fn(async () => {
      return new Response(makeFakeAudioBytes(1024), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      });
    });

    const req1 = new Request('https://app.test/api/tts?text=Hi%2C%20Kelly.%20How%20are%20you%3F&accent=en-GB', {
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    const res1 = await handleTtsProxyRequest(req1, {
      cache: fakeCache,
      fetchImpl: fetchSpy,
      ctx: { waitUntil: (p) => waitUntilPromises.push(p) },
    });

    expect(res1.status).toBe(200);
    expect(res1.headers.get('content-type')).toBe('audio/mpeg');
    expect(res1.headers.get('cache-control')).toContain('max-age=2592000');
    expect((await res1.arrayBuffer()).byteLength).toBe(1024);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await Promise.all(waitUntilPromises);
    expect(fakeCache.put).toHaveBeenCalledTimes(1);

    // Second request hits edge cache without calling upstream
    const req2 = new Request('https://app.test/api/tts?accent=en-GB&text=hi%2C%20kelly.%20how%20are%20you%3F', {
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    const res2 = await handleTtsProxyRequest(req2, {
      cache: fakeCache,
      fetchImpl: fetchSpy,
    });
    expect(res2.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('returns 502 when upstream responds with HTML anti-hotlink page and enforces rate limit on misses', async () => {
    const htmlFetch = vi.fn(async () => {
      return new Response('<html>blocked</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=UTF-8' },
      });
    });

    const badRes = await handleTtsProxyRequest(
      new Request('https://app.test/api/tts?text=Hello%20world&accent=en-GB', {
        headers: { 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': '1.2.3.4' },
      }),
      { cache: null, fetchImpl: htmlFetch, rateLimit: { maxRequests: 1, windowMs: 60_000 } }
    );
    expect(badRes.status).toBe(502);

    const limitedRes = await handleTtsProxyRequest(
      new Request('https://app.test/api/tts?text=Another%20sentence&accent=en-GB', {
        headers: { 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': '1.2.3.4' },
      }),
      { cache: null, fetchImpl: htmlFetch, rateLimit: { maxRequests: 1, windowMs: 60_000 } }
    );
    expect(limitedRes.status).toBe(429);
    expect(Number(limitedRes.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  });

  it('returns 206 Partial Content for iOS Safari byte-range probe requests (bytes=0-1)', async () => {
    const fetchSpy = vi.fn(async () => {
      return new Response(makeFakeAudioBytes(1024), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      });
    });

    const rangeReq = new Request('https://app.test/api/tts?text=Hi%2C%20Kelly.&accent=en-GB', {
      headers: {
        'sec-fetch-site': 'same-origin',
        range: 'bytes=0-1',
      },
    });
    const res = await handleTtsProxyRequest(rangeReq, {
      cache: null,
      fetchImpl: fetchSpy,
    });

    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 0-1/1024');
    expect(res.headers.get('content-length')).toBe('2');
    expect((await res.arrayBuffer()).byteLength).toBe(2);
  });
});
