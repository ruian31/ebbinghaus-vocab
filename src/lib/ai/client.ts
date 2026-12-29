import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { AiCorsMode, AiMnemonicConfig, AiProtocol } from '../../types/vocab';
import { normalizeAiConfig } from './config';

export const AI_PROXY_ENDPOINT = '/api/ai-proxy';
const DEFAULT_REQUEST_TIMEOUT_MS = 28_000;

export interface BuiltProviderRequest {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: Record<string, unknown>;
}

export interface HttpResponseEnvelope {
  status: number;
  data: unknown;
  rawText: string;
  via: 'native' | 'direct' | 'proxy';
}

export interface TestAiConnectionResult {
  ok: true;
  latencyMs: number;
  via: 'native' | 'direct' | 'proxy';
  sample: string;
}

export function normalizeUrlBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function stripThinkingBlocks(raw: string): string {
  return String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '')
    .trim();
}

export function buildProviderRequest(
  config: AiMnemonicConfig,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number
): BuiltProviderRequest {
  const baseUrl = normalizeUrlBase(config.baseUrl);
  const apiKey = config.apiKey.trim();
  const model = config.model.trim();

  if (config.protocol === 'gemini') {
    const endpoint = baseUrl.includes(':generateContent')
      ? baseUrl
      : `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
    return {
      url: endpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: {
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: maxTokens,
        },
      },
    };
  }

  if (config.protocol === 'claude') {
    const endpoint = baseUrl.endsWith('/messages') ? baseUrl : `${baseUrl}/messages`;
    return {
      url: endpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: {
        model,
        max_tokens: maxTokens,
        temperature: 0.7,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      },
    };
  }

  // OpenAI Chat Completions 兼容协议
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (config.provider === 'openrouter') {
    headers['X-Title'] = 'Ebbinghaus Vocab';
  }
  return {
    url: endpoint,
    method: 'POST',
    headers,
    body: {
      model,
      temperature: 0.7,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    },
  };
}

export function extractTextFromProviderResponse(
  protocol: AiProtocol,
  data: unknown
): string {
  if (!data || typeof data !== 'object') return '';
  const obj = data as Record<string, unknown>;

  if (protocol === 'gemini') {
    const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
    const first = candidates[0] as
      | { content?: { parts?: Array<{ text?: string; thought?: boolean }> } }
      | undefined;
    const parts = first?.content?.parts;
    if (Array.isArray(parts)) {
      return parts
        .filter((p) => !p?.thought)
        .map((p) => (typeof p?.text === 'string' ? p.text : ''))
        .join('')
        .trim();
    }
    return '';
  }

  if (protocol === 'claude') {
    const content = Array.isArray(obj.content) ? obj.content : [];
    return content
      .map((block) => {
        const b = block as { type?: string; text?: string };
        return b?.type === 'text' && typeof b.text === 'string' ? b.text : '';
      })
      .join('')
      .trim();
  }

  // OpenAI compatible
  const choices = Array.isArray(obj.choices) ? obj.choices : [];
  const first = choices[0] as
    | {
        message?: {
          content?: string | Array<{ type?: string; text?: string }> | null;
        };
        text?: string;
      }
    | undefined;
  const msgContent = first?.message?.content;
  if (typeof msgContent === 'string') {
    return msgContent.trim();
  }
  if (Array.isArray(msgContent)) {
    return msgContent
      .filter((part) => part?.type !== 'thinking' && part?.type !== 'reasoning')
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
  }
  if (typeof first?.text === 'string') {
    return first.text.trim();
  }
  return '';
}

export function extractErrorDetail(data: unknown, rawText: string): string {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const nested = obj.error;
    if (typeof nested === 'string' && nested.trim()) return nested.trim();
    if (nested && typeof nested === 'object') {
      const msg = (nested as Record<string, unknown>).message;
      if (typeof msg === 'string' && msg.trim()) return msg.trim();
    }
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message.trim();
    }
  }
  return rawText.trim().slice(0, 240);
}

export function formatHttpError(status: number, detail: string): Error {
  const shortDetail = detail ? `：${detail.slice(0, 240)}` : '';
  if (status === 401 || status === 403) {
    return new Error(`API Key 无效或无权访问（${status}）${shortDetail}`);
  }
  if (status === 404) {
    return new Error(`接口地址或模型名称不正确（404）${shortDetail}`);
  }
  if (status === 429) {
    return new Error(`请求过于频繁或账户余额不足（429）${shortDetail}`);
  }
  if (status >= 500) {
    return new Error(`AI 服务暂时不可用（${status}）${shortDetail}`);
  }
  return new Error(`AI 请求失败（${status}）${shortDetail}`);
}

export function diagnoseEmptyProviderResponse(
  protocol: AiProtocol,
  data: unknown,
  rawText: string
): string {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (obj.error) {
      const detail = extractErrorDetail(data, rawText);
      if (detail) {
        return `模型接口返回错误：${detail.slice(0, 200)}`;
      }
    }

    if (protocol === 'gemini') {
      const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
      const first = candidates[0] as { finishReason?: string } | undefined;
      if (first?.finishReason === 'MAX_TOKENS') {
        return '模型输出超过长度上限导致正文为空（思考型模型较易触发），请重试或切换快速模型';
      }
      if (first?.finishReason === 'SAFETY' || first?.finishReason === 'RECITATION') {
        return '模型触发安全过滤导致返回为空，请重试或更换模型';
      }
    } else if (protocol === 'claude') {
      if (obj.stop_reason === 'max_tokens') {
        return '模型输出超过长度上限导致正文为空，请重试或切换快速模型';
      }
    } else {
      const choices = Array.isArray(obj.choices) ? obj.choices : [];
      const first = choices[0] as
        | {
            finish_reason?: string;
            message?: { reasoning_content?: string; reasoning?: string };
          }
        | undefined;
      const hasReasoning = Boolean(
        (typeof first?.message?.reasoning_content === 'string' &&
          first.message.reasoning_content.trim()) ||
          (typeof first?.message?.reasoning === 'string' && first.message.reasoning.trim())
      );
      if (first?.finish_reason === 'length') {
        return hasReasoning
          ? '思考型模型的思考过程耗尽了输出上限，未返回正文，请重试或换用非思考/快速模型'
          : '模型输出被长度截断导致正文为空，请重试或更换模型';
      }
      if (first?.finish_reason === 'content_filter') {
        return '模型触发内容过滤导致返回为空，请重试或更换模型';
      }
    }
  }
  return '模型返回内容为空，请重试或更换模型';
}

function createAbortError(): Error {
  const err = new Error('已取消生成');
  err.name = 'AbortError';
  return err;
}

function isAbortError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name?: string }).name === 'AbortError'
  );
}

function parseJsonSafe(rawText: string): unknown {
  if (!rawText) return null;
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw createAbortError();
  }
  const controller = new AbortController();
  let timedOut = false;

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new Error('请求超时，请检查网络连接或切换代理模式');
    }
    if (externalSignal?.aborted) {
      throw createAbortError();
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function executeDirectFetch(
  req: BuiltProviderRequest,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<HttpResponseEnvelope> {
  const res = await fetchWithTimeout(
    req.url,
    {
      method: req.method,
      headers: req.headers,
      ...(req.method === 'POST' && req.body !== undefined
        ? { body: JSON.stringify(req.body) }
        : {}),
    },
    timeoutMs,
    signal
  );
  const rawText = await res.text();
  return {
    status: res.status,
    data: parseJsonSafe(rawText),
    rawText,
    via: 'direct',
  };
}

async function executeProxyFetch(
  req: BuiltProviderRequest,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<HttpResponseEnvelope> {
  const res = await fetchWithTimeout(
    AI_PROXY_ENDPOINT,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: req.url,
        method: req.method,
        headers: req.headers,
        ...(req.body !== undefined ? { body: req.body } : {}),
      }),
    },
    timeoutMs,
    signal
  );
  const rawText = await res.text();
  const data = parseJsonSafe(rawText);

  // 如果站点未部署 /api/ai-proxy（SPA 回退返回 index.html），给出明确提示
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html') && rawText.trimStart().startsWith('<')) {
    throw new Error('当前站点未启用跨域转发代理，请改用支持浏览器直连的平台或使用 App 端');
  }

  return {
    status: res.status,
    data,
    rawText,
    via: 'proxy',
  };
}

async function executeNativeHttp(
  req: BuiltProviderRequest,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<HttpResponseEnvelope> {
  if (signal?.aborted) {
    throw createAbortError();
  }
  const response = await CapacitorHttp.request({
    url: req.url,
    method: req.method,
    headers: req.headers,
    ...(req.method === 'POST' && req.body !== undefined ? { data: req.body } : {}),
    connectTimeout: timeoutMs,
    readTimeout: timeoutMs,
  });
  if (signal?.aborted) {
    throw createAbortError();
  }
  const rawText =
    typeof response.data === 'string' ? response.data : JSON.stringify(response.data ?? '');
  const data =
    typeof response.data === 'string' ? parseJsonSafe(response.data) : response.data;
  return {
    status: response.status,
    data,
    rawText,
    via: 'native',
  };
}

export async function sendAiProviderRequest(
  req: BuiltProviderRequest,
  corsMode: AiCorsMode,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<HttpResponseEnvelope> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const signal = options?.signal;

  if (Capacitor.isNativePlatform()) {
    return executeNativeHttp(req, timeoutMs, signal);
  }

  if (corsMode === 'proxy') {
    return executeProxyFetch(req, timeoutMs, signal);
  }

  if (corsMode === 'direct') {
    try {
      return await executeDirectFetch(req, timeoutMs, signal);
    } catch (err) {
      if (isAbortError(err)) throw err;
      if (err instanceof Error && err.message.includes('超时')) throw err;
      throw new Error(
        '直连请求被浏览器跨域拦截或网络不可达，请将「跨域模式」切为「自动」或「本站代理」'
      );
    }
  }

  // auto 模式：优先浏览器直连，遇 CORS / TypeError 自动无感回退到同源无状态代理 /api/ai-proxy
  try {
    return await executeDirectFetch(req, timeoutMs, signal);
  } catch (directErr) {
    if (isAbortError(directErr)) throw directErr;
    if (directErr instanceof Error && directErr.message.includes('超时')) {
      throw directErr;
    }
    try {
      return await executeProxyFetch(req, timeoutMs, signal);
    } catch (proxyErr) {
      if (isAbortError(proxyErr)) throw proxyErr;
      if (proxyErr instanceof Error) {
        throw proxyErr;
      }
      throw new Error('网络请求失败，请检查 Base URL 是否正确或网络是否畅通');
    }
  }
}

export async function testAiConnection(
  rawConfig: AiMnemonicConfig,
  signal?: AbortSignal
): Promise<TestAiConnectionResult> {
  const config = normalizeAiConfig(rawConfig);
  if (!config.apiKey) {
    throw new Error('请先填写 API Key');
  }
  if (!config.baseUrl) {
    throw new Error('请先填写接口地址（Base URL）');
  }
  if (!config.model) {
    throw new Error('请先填写或选择一个模型名称');
  }

  const startedAt = Date.now();
  const req = buildProviderRequest(
    config,
    '你是连接测试助手，只回复 OK 两个字母。',
    '回复 OK',
    256
  );

  const res = await sendAiProviderRequest(req, config.corsMode, {
    timeoutMs: 18_000,
    signal,
  });

  if (res.status < 200 || res.status >= 300) {
    throw formatHttpError(res.status, extractErrorDetail(res.data, res.rawText));
  }

  const text = extractTextFromProviderResponse(config.protocol, res.data);
  return {
    ok: true,
    latencyMs: Math.max(1, Date.now() - startedAt),
    via: res.via,
    sample: text.slice(0, 32) || 'OK',
  };
}
