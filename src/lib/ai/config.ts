import type {
  AiCorsMode,
  AiMnemonicConfig,
  AiMnemonicStyle,
  AiProtocol,
  AiProviderId,
} from '../../types/vocab';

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
export const VALID_AI_STYLE_IDS = new Set<AiMnemonicStyle>(AI_MNEMONIC_STYLES.map((s) => s.id));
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
  const valid = styles.filter((s): s is AiMnemonicStyle => VALID_AI_STYLE_IDS.has(s));
  if (valid.length === 0) return 'AI 生成';
  if (valid.length === 1) return `AI · ${getAiStyleMeta(valid[0]).shortLabel}`;
  return `AI · ${valid.length}项`;
}

/** 格式化完整风格摘要（供 tooltip / 辅助文案使用） */
export function formatAiStyleSummary(styles: AiMnemonicStyle[] = []): string {
  const valid = styles.filter((s): s is AiMnemonicStyle => VALID_AI_STYLE_IDS.has(s));
  if (valid.length === 0) return '自动推荐';
  return valid.map((id) => getAiStyleMeta(id).label).join(' + ');
}

/** 切换单条风格复选状态，统一执行最多 MAX_SELECTED_STYLES 限制 */
export function toggleAiMnemonicStyle(
  current: AiMnemonicStyle[],
  styleId: AiMnemonicStyle
): { next: AiMnemonicStyle[]; limitReached: boolean } {
  if (!VALID_AI_STYLE_IDS.has(styleId)) {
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
    raw?.provider && VALID_PROVIDER_IDS.has(raw.provider)
      ? raw.provider
      : DEFAULT_AI_CONFIG.provider;
  const preset = getAiProviderPreset(provider);
  const protocol: AiProtocol =
    raw?.protocol && VALID_PROTOCOLS.has(raw.protocol) ? raw.protocol : preset.protocol;
  const styles = Array.isArray(raw?.styles)
    ? Array.from(
        new Set(raw.styles.filter((s): s is AiMnemonicStyle => VALID_AI_STYLE_IDS.has(s)))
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
    updatedAt:
      typeof raw?.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

export function isAiConfigReady(config?: Partial<AiMnemonicConfig> | null): boolean {
  if (!config) return false;
  return Boolean(config.apiKey?.trim() && config.baseUrl?.trim() && config.model?.trim());
}
