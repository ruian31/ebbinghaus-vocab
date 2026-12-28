import type {
  AiMnemonicConfig,
  SavedWordRootAnalysis,
  WordItem,
} from '../types/vocab';
import {
  buildProviderRequest,
  extractTextFromProviderResponse,
  isAiConfigReady,
  normalizeAiConfig,
  sendAiProviderRequest,
} from './aiMnemonic';
import {
  parseMnemonicFormula,
  sanitizeSavedWordRootAnalysis,
} from './wordRoots';

export interface WordRootPromptInput {
  word: string;
  phonetic?: string;
  pos?: string;
  meaning?: string;
}

export interface GenerateAiWordRootResult {
  analysis: SavedWordRootAnalysis;
  via: 'native' | 'direct' | 'proxy';
}

export function buildWordRootAiPrompts(input: WordRootPromptInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const wordLine = [
    `单词：${input.word}`,
    input.phonetic ? `音标：${input.phonetic}` : '',
    input.pos ? `词性：${input.pos}` : '',
    input.meaning ? `释义：${input.meaning}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const systemPrompt =
    '你是专业英语词源与构词法专家。请严格只输出合法的 JSON 对象，不要寒暄、不要 Markdown 代码块、不要额外解释。';

  const userPrompt = `${wordLine}

请为该英文单词生成结构化的「词根词缀与词源拆解」，严格返回如下 JSON 结构：
{
  "parts": [
    { "text": "前缀/词根/后缀原文", "kind": "prefix | root | suffix | stem", "meaning": "简明中文义（2~12字）" }
  ],
  "logic": "从词素或本义到现代释义的一句话推导（12~55字）",
  "etymology": "简要词源或核心画面说明（可选，15~60字）",
  "cognates": [
    { "word": "同根或高频派生词", "pos": "词性如 n./v./adj.", "meaning": "简明中文释义" }
  ]
}

规则：
1. 若单词由真实词根词缀构成（如 prefix + root + suffix），请在 parts 中按拼写顺序准确拆分，前缀以连字符结尾（如 "re-"），后缀以连字符开头（如 "-tion"）。
2. 若该词是不可再拆的基础核心词（如 house、run、still），切勿强行编造假词根：请在 parts 中给出 1 项主词根（kind 为 "root"）或留空数组 []，并在 logic 与 etymology 中清晰说明其词源与本义演变。
3. cognates 返回 2~4 个真实存在、常见且有用的同根词或派生词（不要包含原词本身）。
4. 只输出 JSON 对象本身。`;

  return { systemPrompt, userPrompt };
}

function stripThinkingAndFences(rawText: string): string {
  return String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '')
    .replace(/^```(?:json|text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

/**
 * 解析 AI 返回的结构化词根词缀 JSON；若模型意外返回纯文本公式或短句，也自动降级解析确保词根页必有展示
 */
export function parseAiWordRootResponse(
  word: string,
  rawText: string,
  now: number = Date.now()
): SavedWordRootAnalysis | null {
  const cleaned = stripThinkingAndFences(rawText);
  if (!cleaned) return null;

  const tryParseObject = (candidate: string): SavedWordRootAnalysis | null => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null;
      }
      const obj = parsed as Record<string, unknown>;
      return sanitizeSavedWordRootAnalysis({
        word,
        parts: Array.isArray(obj.parts) ? obj.parts : [],
        logic: typeof obj.logic === 'string' ? obj.logic : '',
        etymology: typeof obj.etymology === 'string' ? obj.etymology : undefined,
        cognates: Array.isArray(obj.cognates) ? obj.cognates : undefined,
        updatedAt: now,
      });
    } catch {
      return null;
    }
  };

  // 1) 直接或截取最外层 JSON 对象解析
  const direct = tryParseObject(cleaned);
  if (direct) return direct;

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = tryParseObject(cleaned.slice(firstBrace, lastBrace + 1));
    if (sliced) return sliced;
  }

  // 2) 容错降级：若模型忽略 JSON 输出了普通公式或纯文本说明
  const formula = parseMnemonicFormula([cleaned]);
  if (formula) {
    return sanitizeSavedWordRootAnalysis({
      word,
      parts: formula.parts,
      logic: formula.logic,
      updatedAt: now,
    });
  }

  const fallbackText = cleaned
    .replace(/^(?:【[^】]{1,8}】|\[[^\]]{1,8}\])\s*/, '')
    .replace(/^(?:词根词缀|词根拆解|词根|词源)[：:]\s*/, '')
    .replace(/\s*\n+\s*/g, ' ')
    .trim();

  if (!fallbackText) return null;
  return sanitizeSavedWordRootAnalysis({
    word,
    parts: [],
    logic: fallbackText,
    etymology: fallbackText,
    updatedAt: now,
  });
}

function extractErrorSnippet(data: unknown, rawText: string): string {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const err = obj.error;
    if (typeof err === 'string' && err.trim()) return err.trim();
    if (err && typeof err === 'object') {
      const msg = (err as Record<string, unknown>).message;
      if (typeof msg === 'string' && msg.trim()) return msg.trim();
    }
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
  }
  return rawText.trim().slice(0, 140);
}

/**
 * 调用已配置的 AI 模型为词根页生成专属结构化词根词缀拆解（独立于助记生成）
 */
export async function generateAiWordRootAnalysis(
  word: Pick<WordItem, 'word' | 'phonetic' | 'pos' | 'meaning'>,
  rawConfig: AiMnemonicConfig,
  options?: {
    signal?: AbortSignal;
    timeoutMs?: number;
  }
): Promise<GenerateAiWordRootResult> {
  const config = normalizeAiConfig(rawConfig);
  if (!isAiConfigReady(config)) {
    throw new Error('请先在「设置 → AI 助记」中填写 API Key、接口地址和模型');
  }

  const { systemPrompt, userPrompt } = buildWordRootAiPrompts(word);
  const req = buildProviderRequest(config, systemPrompt, userPrompt, 1536);

  const res = await sendAiProviderRequest(req, config.corsMode, {
    signal: options?.signal,
    timeoutMs: options?.timeoutMs,
  });

  if (res.status < 200 || res.status >= 300) {
    const detail = extractErrorSnippet(res.data, res.rawText);
    throw new Error(detail ? `AI 请求失败 (${res.status})：${detail}` : `AI 请求失败 (${res.status})`);
  }

  const rawContent = extractTextFromProviderResponse(config.protocol, res.data);
  const parsed = parseAiWordRootResponse(word.word, rawContent, Date.now());
  if (!parsed) {
    throw new Error('AI 未返回有效的词根拆解结果，请稍后重试');
  }

  return {
    analysis: parsed,
    via: res.via,
  };
}
