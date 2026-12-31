import type { AiMnemonicConfig, WordItem } from '../../types/vocab';
import { isAiConfigReady, normalizeAiConfig } from './config';
import {
  buildProviderRequest,
  diagnoseEmptyProviderResponse,
  extractErrorDetail,
  extractTextFromProviderResponse,
  formatHttpError,
  sendAiProviderRequest,
  stripThinkingBlocks,
} from './client';

export interface AiWordComparison {
  word: string;
  diff: string;
}

export interface AiWordNuance {
  word: string;
  /** 用通俗中文点破核心意境、画面感与边界 */
  coreImage: string;
  /** 一句牛津/柯林斯风格的简明英文释义 */
  englishSimple: string;
  /** 语体、感情色彩或使用场合（如正式/口语/贬义） */
  registerTone?: string;
  /** 2~3 个最易混近义词的意境辨析 */
  comparisons: AiWordComparison[];
  /** 高频地道搭配与造句提醒 */
  usageTip?: string;
  updatedAt: number;
}

export interface GenerateAiWordNuanceResult {
  nuance: AiWordNuance;
  via: 'native' | 'direct' | 'proxy';
}

const STORAGE_KEY = 'ebbinghaus-ai-word-nuance-cache-v1';
const MAX_CACHED_ITEMS = 240;

function normalizeKey(word: string): string {
  return word.trim().replace(/\s+/g, ' ').toLowerCase();
}

function readCacheMap(): Record<string, AiWordNuance> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, AiWordNuance>;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function loadCachedAiWordNuance(word: string): AiWordNuance | null {
  const key = normalizeKey(word);
  if (!key) return null;
  const map = readCacheMap();
  const hit = map[key];
  if (!hit || typeof hit.coreImage !== 'string' || !hit.coreImage.trim()) return null;
  return hit;
}

export function saveCachedAiWordNuance(nuance: AiWordNuance): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = normalizeKey(nuance.word);
  if (!key) return;
  try {
    const map = readCacheMap();
    map[key] = nuance;
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHED_ITEMS) {
      keys
        .sort((a, b) => (map[a]?.updatedAt ?? 0) - (map[b]?.updatedAt ?? 0))
        .slice(0, keys.length - MAX_CACHED_ITEMS)
        .forEach((oldKey) => {
          delete map[oldKey];
        });
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function buildWordNuanceAiPrompts(
  input: Pick<WordItem, 'word' | 'phonetic' | 'pos' | 'meaning'>
): { systemPrompt: string; userPrompt: string } {
  const wordLine = [
    `单词：${input.word}`,
    input.phonetic ? `音标：${input.phonetic}` : '',
    input.pos ? `词性：${input.pos}` : '',
    input.meaning ? `中文释义：${input.meaning}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const systemPrompt =
    '你是类似《牛津高阶学习词典》与《柯林斯 COBUILD》的资深英语词典编纂专家。请严格只输出合法的 JSON 对象，不要寒暄、不要 Markdown 代码块、不要额外说明。';

  const userPrompt = `${wordLine}

请帮英语学习者真正吃透这个词的「意境、画面感、语感边界与近义词差异」，严格返回如下 JSON 结构：
{
  "coreImage": "用 1~2 句通俗精炼的中文描绘这个词的核心画面、意境和内在逻辑（30~90字），让人一眼明白为什么它能引申出这些意思",
  "englishSimple": "用最基础的常用英文词写一句柯林斯/牛津风格的自然英英释义（如 If you ... / used to describe ...）",
  "registerTone": "语体与感情色彩标签（如：偏正式书面 · 略带贬义 / 日常口语高频 · 中性，10~28字）",
  "comparisons": [
    { "word": "最易混淆的近义词英文", "diff": "一句话点破它与原词在意境、轻重或场合上的区别（15~45字）" }
  ],
  "usageTip": "最地道的高频搭配结构或中国学习者常踩的用法提醒（可选，15~55字）"
}

要求：
1. comparisons 给出 2~3 个真实高频的近义词/易混词（不含原词本身）。
2. englishSimple 尽量口语自然、易懂，不要堆砌比原词更难的生僻词。
3. 只输出 JSON 对象本身。`;

  return { systemPrompt, userPrompt };
}

export function parseAiWordNuanceResponse(
  word: string,
  rawText: string,
  now: number = Date.now()
): AiWordNuance | null {
  const cleaned = stripThinkingBlocks(rawText)
    .replace(/^```(?:json|text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;

  const tryParse = (candidate: string): AiWordNuance | null => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      const obj = parsed as Record<string, unknown>;
      const coreImage = typeof obj.coreImage === 'string' ? obj.coreImage.trim() : '';
      const englishSimple = typeof obj.englishSimple === 'string' ? obj.englishSimple.trim() : '';
      if (!coreImage && !englishSimple) return null;
      const registerTone =
        typeof obj.registerTone === 'string' && obj.registerTone.trim()
          ? obj.registerTone.trim()
          : undefined;
      const usageTip =
        typeof obj.usageTip === 'string' && obj.usageTip.trim()
          ? obj.usageTip.trim()
          : undefined;
      const comparisons: AiWordComparison[] = Array.isArray(obj.comparisons)
        ? obj.comparisons
            .map((item) => {
              if (!item || typeof item !== 'object') return null;
              const rec = item as Record<string, unknown>;
              const w = typeof rec.word === 'string' ? rec.word.trim() : '';
              const diff = typeof rec.diff === 'string' ? rec.diff.trim() : '';
              if (!w || !diff || w.toLowerCase() === word.trim().toLowerCase()) return null;
              return { word: w, diff };
            })
            .filter((x): x is AiWordComparison => Boolean(x))
            .slice(0, 4)
        : [];

      return {
        word: word.trim(),
        coreImage: coreImage || englishSimple,
        englishSimple,
        registerTone,
        comparisons,
        usageTip,
        updatedAt: now,
      };
    } catch {
      return null;
    }
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return tryParse(cleaned.slice(firstBrace, lastBrace + 1));
  }

  return null;
}

export async function generateAiWordNuance(
  word: Pick<WordItem, 'word' | 'phonetic' | 'pos' | 'meaning'>,
  rawConfig: AiMnemonicConfig,
  options?: {
    signal?: AbortSignal;
    timeoutMs?: number;
  }
): Promise<GenerateAiWordNuanceResult> {
  const config = normalizeAiConfig(rawConfig);
  if (!isAiConfigReady(config)) {
    throw new Error('请先在「设置 → AI 助记」中配置模型与 API Key');
  }

  const { systemPrompt, userPrompt } = buildWordNuanceAiPrompts(word);
  const req = buildProviderRequest(config, systemPrompt, userPrompt, 1024);

  const res = await sendAiProviderRequest(req, config.corsMode, {
    signal: options?.signal,
    timeoutMs: options?.timeoutMs,
  });

  if (res.status < 200 || res.status >= 300) {
    throw formatHttpError(res.status, extractErrorDetail(res.data, res.rawText));
  }

  const rawText = extractTextFromProviderResponse(config.protocol, res.data);
  if (!rawText) {
    throw new Error(diagnoseEmptyProviderResponse(config.protocol, res.data, res.rawText));
  }

  const nuance = parseAiWordNuanceResponse(word.word, rawText, Date.now());
  if (!nuance) {
    throw new Error('AI 返回的意境精讲格式异常，请稍后重试');
  }

  saveCachedAiWordNuance(nuance);
  return { nuance, via: res.via };
}
