import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type {
  AiCorsMode,
  AiMnemonicConfig,
  AiMnemonicStyle,
  AiProtocol,
  AiProviderId,
  WordItem,
} from '../types/vocab';
import { getWordMnemonics } from './mnemonics';

export interface AiProviderPreset {
  id: AiProviderId;
  name: string;
  shortDesc: string;
  protocol: AiProtocol;
  defaultBaseUrl: string;
  keyPlaceholder: string;
  /** 官方 API Key 申请/管理页面地址 */
  apiKeyUrl?: string;
}

export interface AiMnemonicStyleMeta {
  id: AiMnemonicStyle;
  label: string;
  shortLabel: string;
  shortDesc: string;
  promptInstruction: string;
}

export const MAX_SELECTED_STYLES = 3;
export const AI_PROXY_ENDPOINT = '/api/ai-proxy';
const DEFAULT_REQUEST_TIMEOUT_MS = 28_000;

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    shortDesc: '中文助记自然、性价比高',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    keyPlaceholder: 'sk-...',
    apiKeyUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    shortDesc: 'GPT 系列模型',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-proj-...',
    apiKeyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    shortDesc: '速度快、免费额度友好',
    protocol: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyPlaceholder: 'AIza...',
    apiKeyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    shortDesc: '语言精炼、词源解释扎实',
    protocol: 'claude',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    keyPlaceholder: 'sk-ant-...',
    apiKeyUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'qwen',
    name: '通义千问',
    shortDesc: '阿里云百炼 DashScope',
    protocol: 'openai',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    keyPlaceholder: 'sk-...',
    apiKeyUrl: 'https://bailian.console.aliyun.com/',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    shortDesc: 'BigModel 开放平台',
    protocol: 'openai',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    keyPlaceholder: '智谱 API Key',
    apiKeyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
  },
  {
    id: 'moonshot',
    name: 'Kimi (Moonshot)',
    shortDesc: '月之暗面开放平台',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    keyPlaceholder: 'sk-...',
    apiKeyUrl: 'https://platform.moonshot.cn/console/api-keys',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    shortDesc: '聚合多款开源模型',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    keyPlaceholder: 'sk-...',
    apiKeyUrl: 'https://cloud.siliconflow.cn/account/ak',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    shortDesc: '一个 Key 调全网模型',
    protocol: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    keyPlaceholder: 'sk-or-v1-...',
    apiKeyUrl: 'https://openrouter.ai/settings/keys',
  },
  {
    id: 'custom',
    name: '自定义兼容',
    shortDesc: '中转站 / 自建 / Ollama',
    protocol: 'openai',
    defaultBaseUrl: '',
    keyPlaceholder: '填写该平台的 API Key',
  },
];

export const AI_MNEMONIC_STYLES: AiMnemonicStyleMeta[] = [
  {
    id: 'root',
    label: '词根词缀',
    shortLabel: '词根',
    shortDesc: '拆解前缀、词根与词源演变',
    promptInstruction: '词根词缀法：拆解真实准确的前缀、词根、后缀及其含义，串联出当前释义（切勿杜撰虚假词源）',
  },
  {
    id: 'phonetic',
    label: '谐音联想',
    shortLabel: '谐音',
    shortDesc: '贴近读音的中文画面记忆',
    promptInstruction: '谐音联想法：根据单词实际读音找自然贴切的中文谐音，并结合释义造一个有画面感的短句',
  },
  {
    id: 'split',
    label: '拆词拼写',
    shortLabel: '拆词',
    shortDesc: '熟词组合或字母特征记忆',
    promptInstruction: '拆词拼写法：把单词拆成熟悉的短词或显著字母片段，用一句巧记逻辑把拼写与释义挂钩',
  },
  {
    id: 'scene',
    label: '场景画面',
    shortLabel: '场景',
    shortDesc: '一句话生活情境与故事联想',
    promptInstruction: '场景画面法：构造一个生动具体的微场景或故事画面，让单词读音/形义在画面中自然浮现',
  },
  {
    id: 'contrast',
    label: '形近对比',
    shortLabel: '对比',
    shortDesc: '对照易混词或同根词加深区分',
    promptInstruction: '形近/同根对比法：挑 1~2 个常见同根词或易混淆形近词，一句话点出关键差异和记忆锚点',
  },
];

const VALID_PROVIDER_IDS = new Set<AiProviderId>(AI_PROVIDER_PRESETS.map((p) => p.id));
const VALID_STYLE_IDS = new Set<AiMnemonicStyle>(AI_MNEMONIC_STYLES.map((s) => s.id));
const VALID_PROTOCOLS = new Set<AiProtocol>(['openai', 'gemini', 'claude']);
const VALID_CORS_MODES = new Set<AiCorsMode>(['auto', 'direct', 'proxy']);

export function getAiProviderPreset(id: AiProviderId): AiProviderPreset {
  return AI_PROVIDER_PRESETS.find((p) => p.id === id) ?? AI_PROVIDER_PRESETS[0];
}

export function getAiStyleMeta(id: AiMnemonicStyle): AiMnemonicStyleMeta {
  return AI_MNEMONIC_STYLES.find((s) => s.id === id) ?? AI_MNEMONIC_STYLES[0];
}

/** 格式化卡片按钮上的紧凑风格文案 */
export function formatAiStyleBadge(styles: AiMnemonicStyle[] = []): string {
  const valid = styles.filter((s): s is AiMnemonicStyle => VALID_STYLE_IDS.has(s));
  if (valid.length === 0) return 'AI 生成';
  if (valid.length === 1) return `AI · ${getAiStyleMeta(valid[0]).shortLabel}`;
  return `AI · ${valid.length}项`;
}

/** 格式化完整风格摘要（供 tooltip / 辅助文案使用） */
export function formatAiStyleSummary(styles: AiMnemonicStyle[] = []): string {
  const valid = styles.filter((s): s is AiMnemonicStyle => VALID_STYLE_IDS.has(s));
  if (valid.length === 0) return '自动推荐';
  return valid.map((id) => getAiStyleMeta(id).label).join(' + ');
}

/** 切换单条风格复选状态，统一执行最多 MAX_SELECTED_STYLES 限制 */
export function toggleAiMnemonicStyle(
  current: AiMnemonicStyle[],
  styleId: AiMnemonicStyle
): { next: AiMnemonicStyle[]; limitReached: boolean } {
  if (!VALID_STYLE_IDS.has(styleId)) {
    return { next: [...current], limitReached: false };
  }
  if (current.includes(styleId)) {
    return {
      next: current.filter((s) => s !== styleId),
      limitReached: false,
    };
  }
  if (current.length >= MAX_SELECTED_STYLES) {
    return {
      next: [...current],
      limitReached: true,
    };
  }
  return {
    next: [...current, styleId],
    limitReached: false,
  };
}

export const DEFAULT_AI_CONFIG: AiMnemonicConfig = {
  provider: 'deepseek',
  protocol: 'openai',
  apiKey: '',
  baseUrl: 'https://api.deepseek.com/v1',
  model: '',
  styles: [],
  corsMode: 'auto',
  updatedAt: 0,
};

export function normalizeAiConfig(raw?: Partial<AiMnemonicConfig> | null): AiMnemonicConfig {
  const provider: AiProviderId =
    raw?.provider && VALID_PROVIDER_IDS.has(raw.provider) ? raw.provider : DEFAULT_AI_CONFIG.provider;
  const preset = getAiProviderPreset(provider);
  const protocol: AiProtocol =
    raw?.protocol && VALID_PROTOCOLS.has(raw.protocol) ? raw.protocol : preset.protocol;
  const styles = Array.isArray(raw?.styles)
    ? Array.from(
        new Set(raw.styles.filter((s): s is AiMnemonicStyle => VALID_STYLE_IDS.has(s)))
      ).slice(0, MAX_SELECTED_STYLES)
    : [];
  const corsMode: AiCorsMode =
    raw?.corsMode && VALID_CORS_MODES.has(raw.corsMode) ? raw.corsMode : 'auto';

  const baseUrl =
    typeof raw?.baseUrl === 'string'
      ? raw.baseUrl.trim() || (provider === 'custom' ? '' : preset.defaultBaseUrl)
      : preset.defaultBaseUrl;
  const model = typeof raw?.model === 'string' ? raw.model.trim() : '';

  return {
    provider,
    protocol,
    apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey.trim() : '',
    baseUrl,
    model,
    styles,
    corsMode,
    updatedAt: typeof raw?.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

export function isAiConfigReady(config?: Partial<AiMnemonicConfig> | null): boolean {
  if (!config) return false;
  return Boolean(
    config.apiKey?.trim() && config.baseUrl?.trim() && config.model?.trim()
  );
}

export interface BuiltMnemonicPrompt {
  systemPrompt: string;
  userPrompt: string;
  expectedCount: number;
}

export function buildMnemonicPrompts(
  word: Pick<WordItem, 'word' | 'phonetic' | 'pos' | 'meaning' | 'mnemonic' | 'mnemonics'>,
  styles: AiMnemonicStyle[],
  existingOverride?: string[]
): BuiltMnemonicPrompt {
  const cleanStyles = Array.from(
    new Set(styles.filter((s): s is AiMnemonicStyle => VALID_STYLE_IDS.has(s)))
  ).slice(0, MAX_SELECTED_STYLES);

  const existing = (existingOverride ?? getWordMnemonics(word))
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);

  const expectedCount = Math.max(1, cleanStyles.length);
  const wordLine = [
    `单词：${word.word}`,
    word.phonetic ? `音标：${word.phonetic}` : '',
    word.pos ? `词性：${word.pos}` : '',
    `释义：${word.meaning}`,
  ]
    .filter(Boolean)
    .join('\n');

  const avoidBlock =
    existing.length > 0
      ? `\n该词已有以下助记，请务必换一个全新角度，不要重复或改写已有表达：\n${existing
          .map((item, i) => `${i + 1}. ${item}`)
          .join('\n')}`
      : '';

  if (expectedCount === 1) {
    const styleLine =
      cleanStyles.length === 1
        ? `请使用「${getAiStyleMeta(cleanStyles[0]).label}」：${getAiStyleMeta(cleanStyles[0]).promptInstruction}。`
        : '请根据该单词最自然的特点，自动选择最有效的一种记忆法（词根词缀、谐音联想、拆词拼写、场景画面或形近对比），切忌牵强生硬。';

    return {
      expectedCount: 1,
      systemPrompt:
        '你是专业英语词汇记忆教练，擅长用精炼、有画面感、易回想的简体中文帮学习者一眼记住英语单词。严格只输出助记正文，不要寒暄、不要解释过程、不要 Markdown 标题或多余符号。',
      userPrompt: `${wordLine}

要求：
1. ${styleLine}
2. 仅输出 1 条助记，控制在 20~75 个汉字之间，直接可读。
3. 可以在开头用简短标签注明方式（如「词根：」「谐音：」「联想：」），不要加编号或引号。${avoidBlock}`,
    };
  }

  const styleLines = cleanStyles
    .map((id, idx) => {
      const meta = getAiStyleMeta(id);
      return `${idx + 1}. 「${meta.label}」— ${meta.promptInstruction}`;
    })
    .join('\n');

  return {
    expectedCount,
    systemPrompt:
      '你是专业英语词汇记忆教练，擅长用精炼、自然、有画面感的简体中文帮学习者记住英语单词。严格只输出合法的 JSON 字符串数组，不要输出任何额外解释或 Markdown 代码块。',
    userPrompt: `${wordLine}

请分别按以下 ${expectedCount} 种风格，各生成 1 条互不重复的精炼中文助记：
${styleLines}

输出要求：
1. 严格返回一个包含 ${expectedCount} 个元素的 JSON 字符串数组，格式如：["词根：...", "谐音：..."]
2. 每条控制在 20~75 个汉字之间，开头用对应风格名加冒号标注，内容自然不牵强。
3. 不要输出 JSON 数组以外的任何文字。${avoidBlock}`,
  };
}

function stripThinkingBlocks(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '')
    .trim();
}

function cleanSingleCandidate(text: string): string {
  let s = text.trim();
  s = s.replace(/^```(?:json|text|markdown)?\s*/i, '').replace(/\s*```$/i, '').trim();
  s = s.replace(/^[\d一二三四五]+[.、)）]\s*/, '').replace(/^[-*•]\s+/, '').trim();
  s = s.replace(/^助记[：:]\s*/, '').trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith('“') && s.endsWith('”')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/\s*\n+\s*/g, ' ').trim();
  return s;
}

function tryExtractJsonArray(text: string): string[] | null {
  const unwrapped = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (candidate: string): string[] | null => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (Array.isArray(parsed)) {
        const items = parsed
          .map((item) => (typeof item === 'string' ? cleanSingleCandidate(item) : ''))
          .filter(Boolean);
        return items.length > 0 ? items : null;
      }
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const arr = obj.mnemonics ?? obj.items ?? obj.results ?? obj.list;
        if (Array.isArray(arr)) {
          const items = arr
            .map((item) => (typeof item === 'string' ? cleanSingleCandidate(item) : ''))
            .filter(Boolean);
          return items.length > 0 ? items : null;
        }
        if (typeof obj.mnemonic === 'string') {
          const cleaned = cleanSingleCandidate(obj.mnemonic);
          return cleaned ? [cleaned] : null;
        }
      }
    } catch {
      return null;
    }
    return null;
  };

  const direct = tryParse(unwrapped);
  if (direct) return direct;

  const start = unwrapped.indexOf('[');
  const end = unwrapped.lastIndexOf(']');
  if (start >= 0 && end > start) {
    const sliced = tryParse(unwrapped.slice(start, end + 1));
    if (sliced) return sliced;
  }
  return null;
}

export function parseAiMnemonicResponse(rawText: string, expectedCount: number): string[] {
  const cleaned = stripThinkingBlocks(rawText || '');
  if (!cleaned) return [];

  const fromJson = tryExtractJsonArray(cleaned);
  if (fromJson && fromJson.length > 0) {
    return Array.from(new Set(fromJson)).slice(0, Math.max(1, expectedCount));
  }

  if (expectedCount <= 1) {
    const single = cleanSingleCandidate(cleaned);
    return single ? [single] : [];
  }

  const lines = cleaned
    .split(/\r?\n+/)
    .map((line) => cleanSingleCandidate(line))
    .filter((line) => line.length >= 4);

  if (lines.length > 0) {
    return Array.from(new Set(lines)).slice(0, expectedCount);
  }

  const fallback = cleanSingleCandidate(cleaned);
  return fallback ? [fallback] : [];
}

export interface BuiltProviderRequest {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: Record<string, unknown>;
}

function normalizeUrlBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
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

function diagnoseEmptyProviderResponse(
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

function extractErrorDetail(data: unknown, rawText: string): string {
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

function formatHttpError(status: number, detail: string): Error {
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

export interface HttpResponseEnvelope {
  status: number;
  data: unknown;
  rawText: string;
  via: 'native' | 'direct' | 'proxy';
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

export interface GenerateAiMnemonicResult {
  mnemonics: string[];
  via: 'native' | 'direct' | 'proxy';
}

export async function generateAiMnemonics(
  word: Pick<WordItem, 'word' | 'phonetic' | 'pos' | 'meaning' | 'mnemonic' | 'mnemonics'>,
  rawConfig: AiMnemonicConfig,
  options?: {
    stylesOverride?: AiMnemonicStyle[];
    signal?: AbortSignal;
    timeoutMs?: number;
  }
): Promise<GenerateAiMnemonicResult> {
  const config = normalizeAiConfig(rawConfig);
  if (!isAiConfigReady(config)) {
    throw new Error('请先在「设置 → AI 助记」中填写 API Key、接口地址和模型');
  }

  const styles = options?.stylesOverride ?? config.styles;
  const { systemPrompt, userPrompt, expectedCount } = buildMnemonicPrompts(word, styles);
  // 预留充足 token 上限，兼容思考型模型（DeepSeek-Reasoner / Qwen3 / GLM-4.5+ / Gemini 2.5+ 等）
  // 避免思考过程耗尽 max_tokens 导致正文为空；普通模型受 prompt 字数约束会自动提前结束
  const maxTokens = expectedCount > 1 ? 2048 : 1536;
  const req = buildProviderRequest(config, systemPrompt, userPrompt, maxTokens);

  const res = await sendAiProviderRequest(req, config.corsMode, {
    signal: options?.signal,
    timeoutMs: options?.timeoutMs,
  });

  if (res.status < 200 || res.status >= 300) {
    throw formatHttpError(res.status, extractErrorDetail(res.data, res.rawText));
  }

  const rawContent = extractTextFromProviderResponse(config.protocol, res.data);
  const mnemonics = parseAiMnemonicResponse(rawContent, expectedCount);
  if (mnemonics.length === 0) {
    throw new Error(diagnoseEmptyProviderResponse(config.protocol, res.data, res.rawText));
  }

  return { mnemonics, via: res.via };
}

export interface TestAiConnectionResult {
  ok: true;
  latencyMs: number;
  via: 'native' | 'direct' | 'proxy';
  sample: string;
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
