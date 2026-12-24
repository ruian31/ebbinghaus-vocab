import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiMnemonicConfig, WordItem } from '../../types/vocab';
import {
  AI_PROXY_ENDPOINT,
  buildListModelsRequest,
  buildMnemonicPrompts,
  buildProviderRequest,
  DEFAULT_AI_CONFIG,
  extractTextFromProviderResponse,
  formatAiStyleBadge,
  formatAiStyleSummary,
  generateAiMnemonics,
  normalizeAiConfig,
  parseAiMnemonicResponse,
  parseAvailableModelsResponse,
  toggleAiMnemonicStyle,
} from '../aiMnemonic';
// @ts-expect-error 纯 ESM Cloudflare Worker 模块，在 Vitest 中直接单测其安全校验逻辑
import { handleAiProxyRequest, resetAiProxyRateLimitBuckets } from '../../../worker/ai-proxy.mjs';

const sampleWord: Pick<
  WordItem,
  'word' | 'phonetic' | 'pos' | 'meaning' | 'mnemonic' | 'mnemonics'
> = {
  word: 'resilient',
  phonetic: '/rɪˈzɪliənt/',
  pos: 'adj.',
  meaning: '有韧性的；能迅速恢复的',
  mnemonic: 're(回) + sil(跳) → 弹回来',
  mnemonics: ['re(回) + sil(跳) → 弹回来'],
};

describe('aiMnemonic prompt builder and response parser', () => {
  it('builds single-item prompt when no styles or one style is selected and includes existing mnemonics to avoid duplicates', () => {
    const autoPrompt = buildMnemonicPrompts(sampleWord, []);
    expect(autoPrompt.expectedCount).toBe(1);
    expect(autoPrompt.userPrompt).toContain('resilient');
    expect(autoPrompt.userPrompt).toContain('re(回) + sil(跳)');
    expect(autoPrompt.userPrompt).toContain('自动选择最有效');

    const singlePrompt = buildMnemonicPrompts(sampleWord, ['phonetic']);
    expect(singlePrompt.expectedCount).toBe(1);
    expect(singlePrompt.userPrompt).toContain('谐音联想');
  });

  it('builds multi-item JSON array prompt when multiple styles are selected (capped at 3)', () => {
    const multiPrompt = buildMnemonicPrompts(sampleWord, [
      'root',
      'phonetic',
      'scene',
      'contrast',
    ]);
    expect(multiPrompt.expectedCount).toBe(3);
    expect(multiPrompt.userPrompt).toContain('JSON 字符串数组');
    expect(multiPrompt.userPrompt).toContain('词根词缀');
    expect(multiPrompt.userPrompt).toContain('谐音联想');
    expect(multiPrompt.userPrompt).toContain('场景画面');
    expect(multiPrompt.userPrompt).not.toContain('形近对比');
  });

  it('strips thinking tags, code fences, and parses JSON arrays or numbered fallbacks cleanly', () => {
    const thinkingSingle = '<think>分析一下词根</think>\n```text\n助记："词根：re(回)+sil(跳)→摔倒弹回，有韧性"\n```';
    expect(parseAiMnemonicResponse(thinkingSingle, 1)).toEqual([
      '词根：re(回)+sil(跳)→摔倒弹回，有韧性',
    ]);

    const jsonArray = '```json\n["词根：re+sil 弹回", "谐音：日日练→练出韧性"]\n```';
    expect(parseAiMnemonicResponse(jsonArray, 2)).toEqual([
      '词根：re+sil 弹回',
      '谐音：日日练→练出韧性',
    ]);

    const numberedFallback = '1. 词根：re(回)+sil(跳) 弹回\n2. 谐音：日思连天，越挫越勇';
    expect(parseAiMnemonicResponse(numberedFallback, 2)).toEqual([
      '词根：re(回)+sil(跳) 弹回',
      '谐音：日思连天，越挫越勇',
    ]);
  });

  it('builds protocol-specific requests and extracts text for OpenAI, Gemini, and Claude', () => {
    const openaiReq = buildProviderRequest(
      { ...DEFAULT_AI_CONFIG, apiKey: 'sk-1', baseUrl: 'https://api.deepseek.com/v1/' },
      'sys',
      'usr',
      120
    );
    expect(openaiReq.url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(openaiReq.headers.Authorization).toBe('Bearer sk-1');
    expect(
      extractTextFromProviderResponse('openai', {
        choices: [{ message: { content: '测试结果' } }],
      })
    ).toBe('测试结果');

    const geminiReq = buildProviderRequest(
      {
        ...DEFAULT_AI_CONFIG,
        provider: 'gemini',
        protocol: 'gemini',
        apiKey: 'AIza-key',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-2.5-flash',
      },
      'sys',
      'usr',
      120
    );
    expect(geminiReq.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
    );
    expect(geminiReq.headers['x-goog-api-key']).toBe('AIza-key');
    expect(
      extractTextFromProviderResponse('gemini', {
        candidates: [
          {
            content: {
              parts: [
                { text: '先思考一下这个词怎么记...', thought: true },
                { text: 'Gemini 助记' },
              ],
            },
          },
        ],
      })
    ).toBe('Gemini 助记');

    const claudeReq = buildProviderRequest(
      {
        ...DEFAULT_AI_CONFIG,
        provider: 'claude',
        protocol: 'claude',
        apiKey: 'sk-ant-1',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-haiku-4-5',
      },
      'sys',
      'usr',
      120
    );
    expect(claudeReq.url).toBe('https://api.anthropic.com/v1/messages');
    expect(claudeReq.headers['x-api-key']).toBe('sk-ant-1');
    expect(claudeReq.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(
      extractTextFromProviderResponse('claude', {
        content: [{ type: 'text', text: 'Claude 助记' }],
      })
    ).toBe('Claude 助记');
  });

  it('builds list-models requests and parses Gemini and OpenAI model catalogs', () => {
    const geminiListReq = buildListModelsRequest({
      ...DEFAULT_AI_CONFIG,
      provider: 'gemini',
      protocol: 'gemini',
      apiKey: 'AIza-demo',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    });
    expect(geminiListReq.method).toBe('GET');
    expect(geminiListReq.url).toContain('/v1beta/models');
    expect(geminiListReq.headers['x-goog-api-key']).toBe('AIza-demo');

    expect(
      parseAvailableModelsResponse('gemini', {
        models: [
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
        ],
      })
    ).toEqual(['gemini-2.5-flash', 'gemini-3.8-flash']);

    expect(
      parseAvailableModelsResponse('openai', {
        data: [
          { id: 'text-embedding-3-small' },
          { id: 'deepseek-reasoner' },
          { id: 'deepseek-chat' },
          { id: 'whisper-1' },
        ],
      })
    ).toEqual(['deepseek-chat', 'deepseek-reasoner']);
  });

  it('normalizes partial or invalid config safely', () => {
    const normalized = normalizeAiConfig({
      provider: 'gemini',
      apiKey: '  AIza-test  ',
      styles: ['root', 'root', 'phonetic', 'scene', 'contrast'],
    });
    expect(normalized.protocol).toBe('gemini');
    expect(normalized.apiKey).toBe('AIza-test');
    expect(normalized.styles).toEqual(['root', 'phonetic', 'scene']);
    expect(normalized.corsMode).toBe('auto');
  });

  it('formats compact style badges, summaries, and enforces max-3 toggle cap', () => {
    expect(formatAiStyleBadge([])).toBe('AI 生成');
    expect(formatAiStyleBadge(['root'])).toBe('AI · 词根');
    expect(formatAiStyleBadge(['phonetic', 'scene'])).toBe('AI · 2项');
    expect(formatAiStyleSummary([])).toBe('自动推荐');
    expect(formatAiStyleSummary(['root', 'contrast'])).toBe('词根词缀 + 形近对比');

    const r1 = toggleAiMnemonicStyle([], 'root');
    expect(r1).toEqual({ next: ['root'], limitReached: false });

    const r2 = toggleAiMnemonicStyle(['root', 'phonetic', 'scene'], 'contrast');
    expect(r2).toEqual({ next: ['root', 'phonetic', 'scene'], limitReached: true });

    const r3 = toggleAiMnemonicStyle(['root', 'phonetic', 'scene'], 'phonetic');
    expect(r3).toEqual({ next: ['root', 'scene'], limitReached: false });
  });
});

describe('auto CORS fallback to /api/ai-proxy', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('falls back to /api/ai-proxy automatically when direct browser fetch throws a CORS TypeError', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '谐音：瑞兹练→越练越有韧性' } }],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const config: AiMnemonicConfig = {
      ...DEFAULT_AI_CONFIG,
      apiKey: 'sk-demo',
      model: 'deepseek-chat',
      corsMode: 'auto',
    };

    const res = await generateAiMnemonics(sampleWord, config);
    expect(res.via).toBe('proxy');
    expect(res.mnemonics).toEqual(['谐音：瑞兹练→越练越有韧性']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(AI_PROXY_ENDPOINT);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body || '{}')) as {
      max_tokens?: number;
    };
    expect(firstBody.max_tokens).toBeGreaterThanOrEqual(1536);
  });

  it('surfaces a clear diagnostic when a reasoning model exhausts max_tokens with empty content', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'length',
              message: {
                role: 'assistant',
                content: '',
                reasoning_content: '正在分析 discrepancy 的词根和联想...',
              },
            },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const config: AiMnemonicConfig = {
      ...DEFAULT_AI_CONFIG,
      apiKey: 'sk-demo',
      model: 'deepseek-reasoner',
      corsMode: 'direct',
    };

    await expect(generateAiMnemonics(sampleWord, config)).rejects.toThrow('思考型模型');
  });
});

describe('worker/ai-proxy security & anti-abuse protections', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetAiProxyRateLimitBuckets();
  });

  function makeSameOriginProxyReq(
    envelope: Record<string, unknown>,
    extraHeaders: Record<string, string> = {}
  ): Request {
    return new Request('https://app.example.com/api/ai-proxy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://app.example.com',
        'Sec-Fetch-Site': 'same-origin',
        'CF-Connecting-IP': '203.0.113.10',
        ...extraHeaders,
      },
      body: JSON.stringify(envelope),
    });
  }

  it('rejects cross-origin, cross-site, and anonymous (missing Origin/Referer) requests with 403', async () => {
    const validEnvelope = {
      url: 'https://api.deepseek.com/v1/chat/completions',
      method: 'POST',
      headers: { Authorization: 'Bearer sk-demo' },
      body: { model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] },
    };

    const badRequests = [
      // 无 Origin 且无 Referer（curl / 脚本裸调）
      new Request('https://app.example.com/api/ai-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validEnvelope),
      }),
      // 外部站点跨站调用
      new Request('https://app.example.com/api/ai-proxy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example.net',
          'Sec-Fetch-Site': 'cross-site',
        },
        body: JSON.stringify(validEnvelope),
      }),
      // Origin 伪造为 null
      new Request('https://app.example.com/api/ai-proxy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'null',
        },
        body: JSON.stringify(validEnvelope),
      }),
      // Sec-Fetch-Site 非 same-origin
      new Request('https://app.example.com/api/ai-proxy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.example.com',
          'Sec-Fetch-Site': 'same-site',
        },
        body: JSON.stringify(validEnvelope),
      }),
      // 跨域 OPTIONS 预检
      new Request('https://app.example.com/api/ai-proxy', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://evil.example.net',
        },
      }),
    ];

    for (const req of badRequests) {
      const res: Response = await handleAiProxyRequest(req, { allowLocalhost: false });
      expect(res.status).toBe(403);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  it('allows same-origin requests via Origin, Referer fallback, or configured allowedOrigins', async () => {
    const fetchMock = vi.fn().mockImplementation(
      () =>
        Promise.resolve(
          new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
    );
    vi.stubGlobal('fetch', fetchMock);

    const envelope = {
      url: 'https://api.deepseek.com/v1/chat/completions',
      method: 'POST',
      headers: { Authorization: 'Bearer sk-demo' },
      body: { model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] },
    };

    // 1. 正常同源 Origin
    const res1: Response = await handleAiProxyRequest(makeSameOriginProxyReq(envelope), {
      allowLocalhost: false,
    });
    expect(res1.status).toBe(200);

    // 2. 老旧 WebView 缺少 Origin 但带同源 Referer
    const refererReq = new Request('https://app.example.com/api/ai-proxy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://app.example.com/study',
        'CF-Connecting-IP': '203.0.113.11',
      },
      body: JSON.stringify(envelope),
    });
    const res2: Response = await handleAiProxyRequest(refererReq, { allowLocalhost: false });
    expect(res2.status).toBe(200);

    // 3. 额外白名单域名（通过 env.AI_PROXY_ALLOWED_ORIGINS 配置）
    const extraOriginReq = new Request('https://app.example.com/api/ai-proxy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://vocab.custom.dev',
        'CF-Connecting-IP': '203.0.113.12',
      },
      body: JSON.stringify(envelope),
    });
    const res3: Response = await handleAiProxyRequest(extraOriginReq, {
      allowLocalhost: false,
      allowedOrigins: 'https://vocab.custom.dev',
    });
    expect(res3.status).toBe(200);
  });

  it('blocks private IP, metadata IP, localhost, non-HTTPS, privileged ports, and non-AI endpoints', async () => {
    const blockedCases = [
      {
        url: 'http://api.openai.com/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
      },
      {
        url: 'https://127.0.0.1/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
      },
      {
        url: 'https://169.254.169.254/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
      },
      {
        url: 'https://192.168.1.10/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
      },
      {
        url: 'https://localhost:11434/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'llama3', messages: [{ role: 'user', content: 'hi' }] },
      },
      {
        url: 'https://user:pass@api.openai.com/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
      },
      {
        url: 'https://api.openai.com:22/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
      },
      // 非 AI 普通网页路径（防止当通用爬虫代理）
      {
        url: 'https://example.com/articles/secret',
        method: 'GET',
        headers: { Authorization: 'Bearer sk-demo' },
      },
      {
        url: 'https://example.com/api/login',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'x', messages: [{ role: 'user', content: 'hi' }] },
      },
      // 缺少 AI 认证头
      {
        url: 'https://api.openai.com/v1/chat/completions',
        method: 'POST',
        headers: {},
        body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
      },
      // 非法 POST 请求体（缺少 messages）
      {
        url: 'https://api.openai.com/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { arbitrary: 'payload' },
      },
    ];

    for (const envelope of blockedCases) {
      const res: Response = await handleAiProxyRequest(makeSameOriginProxyReq(envelope), {
        allowLocalhost: false,
        rateLimit: false,
      });
      expect(res.status).toBe(400);
    }
  });

  it('allows Claude /messages, Gemini :generateContent, and GET /models while refusing 3xx redirects', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { Location: 'https://169.254.169.254/latest/meta-data/' },
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const claudeRes: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq({
        url: 'https://api.anthropic.com/v1/messages',
        method: 'POST',
        headers: { 'x-api-key': 'sk-ant', 'anthropic-version': '2023-06-01' },
        body: { model: 'claude-sonnet-4-5', messages: [{ role: 'user', content: 'hi' }] },
      }),
      { allowLocalhost: false, rateLimit: false }
    );
    expect(claudeRes.status).toBe(200);
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe('manual');

    const geminiRes: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq({
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        method: 'POST',
        headers: { 'x-goog-api-key': 'AIza-demo' },
        body: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
      }),
      { allowLocalhost: false, rateLimit: false }
    );
    expect(geminiRes.status).toBe(200);

    const modelsRes: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq({
        url: 'https://api.deepseek.com/v1/models',
        method: 'GET',
        headers: { Authorization: 'Bearer sk-demo' },
      }),
      { allowLocalhost: false, rateLimit: false }
    );
    expect(modelsRes.status).toBe(200);

    // 上游返回 302 重定向必须被拦截（返回 502，不跟随）
    const redirectRes: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq({
        url: 'https://relay.example.net/v1/chat/completions',
        method: 'POST',
        headers: { Authorization: 'Bearer sk-demo' },
        body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
      }),
      { allowLocalhost: false, rateLimit: false }
    );
    expect(redirectRes.status).toBe(502);
  });

  it('enforces per-IP sliding-window rate limit with 429 and Retry-After', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    let nowMs = 100_000;
    const envelope = {
      url: 'https://api.deepseek.com/v1/models',
      method: 'GET',
      headers: { Authorization: 'Bearer sk-demo' },
    };
    const opts = {
      allowLocalhost: false,
      now: () => nowMs,
      rateLimit: { maxRequests: 2, windowMs: 60_000 },
    };

    const r1: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq(envelope, { 'CF-Connecting-IP': '198.51.100.1' }),
      opts
    );
    const r2: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq(envelope, { 'CF-Connecting-IP': '198.51.100.1' }),
      opts
    );
    const r3: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq(envelope, { 'CF-Connecting-IP': '198.51.100.1' }),
      opts
    );
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(Number(r3.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);

    // 不同 IP 独立计数不受影响
    const otherIpRes: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq(envelope, { 'CF-Connecting-IP': '198.51.100.2' }),
      opts
    );
    expect(otherIpRes.status).toBe(200);

    // 窗口过期后恢复放行
    nowMs += 61_000;
    const recoveredRes: Response = await handleAiProxyRequest(
      makeSameOriginProxyReq(envelope, { 'CF-Connecting-IP': '198.51.100.1' }),
      opts
    );
    expect(recoveredRes.status).toBe(200);
  });
});
