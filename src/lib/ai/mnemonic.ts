import type { AiMnemonicConfig, AiMnemonicStyle, WordItem } from '../../types/vocab';
import { getWordMnemonics } from '../learning/mnemonics';
import {
  getAiStyleMeta,
  isAiConfigReady,
  MAX_SELECTED_STYLES,
  normalizeAiConfig,
  VALID_AI_STYLE_IDS,
} from './config';
import {
  buildProviderRequest,
  diagnoseEmptyProviderResponse,
  extractErrorDetail,
  extractTextFromProviderResponse,
  formatHttpError,
  sendAiProviderRequest,
  stripThinkingBlocks,
} from './client';

export interface BuiltMnemonicPrompt {
  systemPrompt: string;
  userPrompt: string;
  expectedCount: number;
}

export interface GenerateAiMnemonicResult {
  mnemonics: string[];
  via: 'native' | 'direct' | 'proxy';
}

export function buildMnemonicPrompts(
  word: Pick<WordItem, 'word' | 'phonetic' | 'pos' | 'meaning' | 'mnemonic' | 'mnemonics'>,
  styles: AiMnemonicStyle[],
  existingOverride?: string[]
): BuiltMnemonicPrompt {
  const cleanStyles = Array.from(
    new Set(styles.filter((s): s is AiMnemonicStyle => VALID_AI_STYLE_IDS.has(s)))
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
