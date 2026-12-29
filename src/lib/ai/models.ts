import type { AiMnemonicConfig, AiProtocol } from '../../types/vocab';
import { normalizeAiConfig } from './config';
import {
  extractErrorDetail,
  formatHttpError,
  normalizeUrlBase,
  sendAiProviderRequest,
  type BuiltProviderRequest,
} from './client';

export function buildListModelsRequest(config: AiMnemonicConfig): BuiltProviderRequest {
  const baseUrl = normalizeUrlBase(config.baseUrl)
    .replace(/\/chat\/completions$/, '')
    .replace(/\/messages$/, '');
  const apiKey = config.apiKey.trim();

  if (config.protocol === 'gemini') {
    const cleanBase = baseUrl.replace(/\/models\/[^/]+:generateContent$/, '');
    return {
      url: `${cleanBase}/models?pageSize=100`,
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
      },
    };
  }

  if (config.protocol === 'claude') {
    return {
      url: `${baseUrl}/models`,
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    };
  }

  return {
    url: `${baseUrl}/models`,
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  };
}

const NON_CHAT_MODEL_RE =
  /(embedding|embed|whisper|tts|speech|audio|realtime|transcribe|dall-e|gpt-image|image-gen|imagen|veo|sora|video|moderation|rerank|bge-|flux|stable-diffusion|kolors|aqa|bison|gecko|computer-use)/i;

function scoreModelForVocab(modelId: string): number {
  const lower = modelId.toLowerCase();
  let score = 0;
  if (lower.includes('flash')) score += 40;
  if (lower.includes('mini') || lower.includes('nano') || lower.includes('haiku')) score += 35;
  if (lower.includes('chat') || lower.includes('turbo') || lower.includes('plus')) score += 30;
  if (lower.includes('air') || lower.includes('lite')) score += 20;
  if (lower.includes('sonnet') || lower.includes('instruct')) score += 15;
  if (lower.includes('reasoner') || lower.includes('thinking') || lower.includes('opus')) score -= 10;
  if (lower.includes('preview') || lower.includes('exp') || lower.includes('beta')) score -= 5;
  return score;
}

export function parseAvailableModelsResponse(protocol: AiProtocol, data: unknown): string[] {
  if (!data || typeof data !== 'object') return [];
  const obj = data as Record<string, unknown>;

  let rawIds: string[] = [];

  if (protocol === 'gemini') {
    const models = Array.isArray(obj.models) ? obj.models : [];
    rawIds = models
      .filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const m = item as { name?: string; supportedGenerationMethods?: string[] };
        if (typeof m.name !== 'string') return false;
        const methods = Array.isArray(m.supportedGenerationMethods)
          ? m.supportedGenerationMethods
          : [];
        if (methods.length > 0 && !methods.includes('generateContent')) return false;
        return true;
      })
      .map((item) => String((item as { name: string }).name).replace(/^models\//, '').trim())
      .filter(Boolean);
  } else {
    // OpenAI & Claude compatible: { data: [{ id: '...' }] }
    const rows = Array.isArray(obj.data) ? obj.data : [];
    rawIds = rows
      .map((item) =>
        item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
          ? (item as { id: string }).id.trim()
          : ''
      )
      .filter(Boolean);
  }

  const deduped = Array.from(new Set(rawIds));
  const chatOnly = deduped.filter((id) => !NON_CHAT_MODEL_RE.test(id));
  const candidates = chatOnly.length > 0 ? chatOnly : deduped;

  return candidates.sort((a, b) => {
    const diff = scoreModelForVocab(b) - scoreModelForVocab(a);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
}

const MODEL_CACHE_PREFIX = 'ebbinghaus-ai-models-v1:';
const MODEL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function loadCachedModels(baseUrl: string, protocol: AiProtocol): string[] {
  const cleanUrl = normalizeUrlBase(baseUrl);
  if (!cleanUrl) return [];
  try {
    const raw = localStorage.getItem(`${MODEL_CACHE_PREFIX}${protocol}:${cleanUrl}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { models?: unknown; updatedAt?: unknown };
    if (
      !Array.isArray(parsed.models) ||
      typeof parsed.updatedAt !== 'number' ||
      Date.now() - parsed.updatedAt > MODEL_CACHE_TTL_MS
    ) {
      return [];
    }
    return parsed.models.filter((m): m is string => typeof m === 'string' && Boolean(m.trim()));
  } catch {
    return [];
  }
}

export function saveCachedModels(
  baseUrl: string,
  protocol: AiProtocol,
  models: string[]
): void {
  const cleanUrl = normalizeUrlBase(baseUrl);
  if (!cleanUrl || models.length === 0) return;
  try {
    localStorage.setItem(
      `${MODEL_CACHE_PREFIX}${protocol}:${cleanUrl}`,
      JSON.stringify({ models, updatedAt: Date.now() })
    );
  } catch {
    // ignore storage errors
  }
}

export async function fetchAvailableModels(
  rawConfig: AiMnemonicConfig,
  signal?: AbortSignal
): Promise<{ models: string[]; via: 'native' | 'direct' | 'proxy' }> {
  const config = normalizeAiConfig(rawConfig);
  if (!config.apiKey) {
    throw new Error('请先填写 API Key 再拉取可用模型');
  }
  if (!config.baseUrl) {
    throw new Error('请先填写接口地址（Base URL）');
  }

  const req = buildListModelsRequest(config);
  const res = await sendAiProviderRequest(req, config.corsMode, {
    timeoutMs: 18_000,
    signal,
  });

  if (res.status < 200 || res.status >= 300) {
    throw formatHttpError(res.status, extractErrorDetail(res.data, res.rawText));
  }

  const models = parseAvailableModelsResponse(config.protocol, res.data);
  if (models.length === 0) {
    throw new Error('未从该接口获取到可用文本模型，请手动输入模型名称');
  }
  saveCachedModels(config.baseUrl, config.protocol, models);
  return { models, via: res.via };
}
