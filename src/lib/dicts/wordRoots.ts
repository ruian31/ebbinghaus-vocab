import type {
  SavedCognateItem,
  SavedMorphemePart,
  SavedWordRootAnalysis,
  WordRootCacheMap,
} from '../../types/vocab';
import {
  PREFIXES,
  ROOTS,
  SUFFIXES,
  findMorphemeByForm,
  getMorphemeById,
  type MorphemeEntry,
  type MorphemeKind,
} from '../../data/morphemes';

export interface AnalyzedMorphemePart {
  /** 展示词素片段，例如 "re-"、"vis"、"-ation" */
  text: string;
  kind: MorphemeKind | 'stem';
  /** 该词素对应的中文含义 */
  meaning: string;
  /** 若命中内置词根词缀库，记录其唯一 ID（如 "root:vis" / "prefix:re"）以支持点击串查同族词 */
  morphemeId?: string;
}

export interface CognateEntry {
  word: string;
  pos?: string;
  meaning: string;
}

export interface WordRootAnalysis {
  word: string;
  /** 结构化词根词缀拆解片段 */
  parts: AnalyzedMorphemePart[];
  /** 语义推导说明，例如 "向前走 → 过程" */
  logic: string;
  /** 词源或基础根词说明（无词缀分块时也直接展示在词根页） */
  etymology?: string;
  /** 来源：个人 AI 拆解 / 官方预置词根库 / 词库自带拆解公式 / 离线词根规则引擎 / 未匹配 */
  source: 'ai-saved' | 'bank-ai' | 'dict-formula' | 'rule-engine' | 'none';
  /** 随预置词根包附带的精炼助记（可选） */
  curatedMnemonic?: string;
  /** 原始助记公式原文（如有） */
  rawFormula?: string;
  /** 从词库或 AI 解析出的同根词列表 */
  cognates: CognateEntry[];
  /** 词条关联的可探索词根/词缀 ID 列表（词根优先） */
  explorableMorphemeIds: string[];
}

export interface SentenceToken {
  text: string;
  /** 规范化后的可点击查询词（小写英文）；非单词标点/空白为 null */
  lookupWord: string | null;
}

const STOP_WORDS_FOR_EXAMPLE_TAP = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'or', 'is', 'am', 'are', 'be', 'it', 'he', 'we', 'us', 'me', 'my', 'so', 'no', 'if', 'as', 'do', 'up', 'go',
]);

/**
 * 清洗用户点击或输入的英文词（去除首尾标点、撇号所有格等）
 */
export function normalizeLookupWord(raw: string): string {
  const trimmed = String(raw || '')
    .trim()
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
    .replace(/(?:['’]s|['’]re|['’]ve|['’]ll|['’]d|n['’]t)$/i, '');
  return trimmed.toLowerCase();
}

/**
 * 将英文例句切分为可点击词与普通文本片段，完整保留原标点与空格
 */
export function tokenizeSentenceForLookup(sentence: string): SentenceToken[] {
  if (!sentence) return [];
  const tokens: SentenceToken[] = [];
  const regex = /([A-Za-z]+(?:[-'’][A-Za-z]+)*)|([^A-Za-z]+)/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(sentence)) !== null) {
    const wordPart = match[1];
    if (wordPart) {
      const normalized = normalizeLookupWord(wordPart);
      const clickable =
        normalized.length >= 2 &&
        !STOP_WORDS_FOR_EXAMPLE_TAP.has(normalized);
      tokens.push({
        text: wordPart,
        lookupWord: clickable ? normalized : null,
      });
    } else if (match[2]) {
      tokens.push({
        text: match[2],
        lookupWord: null,
      });
    }
  }
  return tokens;
}

/**
 * 生成常见英语屈折词形还原候选（复数、过去式、进行时、比较级、副词等），用于提升例句点词命中率
 */
export function getWordStemCandidates(rawWord: string): string[] {
  const w = normalizeLookupWord(rawWord);
  if (!w) return [];
  const candidates: string[] = [w];
  const push = (val: string) => {
    if (val.length >= 2 && !candidates.includes(val)) {
      candidates.push(val);
    }
  };

  if (w.endsWith('ies') && w.length > 4) push(`${w.slice(0, -3)}y`);
  if (w.endsWith('ves') && w.length > 4) {
    push(`${w.slice(0, -3)}f`);
    push(`${w.slice(0, -3)}fe`);
  }
  if (w.endsWith('es') && w.length > 3) {
    push(w.slice(0, -2));
    push(w.slice(0, -1));
  }
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) {
    push(w.slice(0, -1));
  }
  if (w.endsWith('ied') && w.length > 4) push(`${w.slice(0, -3)}y`);
  if (w.endsWith('ed') && w.length > 4) {
    const base = w.slice(0, -2);
    push(base);
    push(`${base}e`);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      push(base.slice(0, -1));
    }
  }
  if (w.endsWith('ing') && w.length > 5) {
    const base = w.slice(0, -3);
    push(base);
    push(`${base}e`);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      push(base.slice(0, -1));
    }
  }
  if (w.endsWith('ily') && w.length > 5) push(`${w.slice(0, -3)}y`);
  if (w.endsWith('ly') && w.length > 4) push(w.slice(0, -2));
  if (w.endsWith('ier') && w.length > 4) push(`${w.slice(0, -3)}y`);
  if (w.endsWith('iest') && w.length > 5) push(`${w.slice(0, -4)}y`);
  if (w.endsWith('er') && w.length > 4) {
    push(w.slice(0, -2));
    push(`${w.slice(0, -2)}e`);
  }
  if (w.endsWith('est') && w.length > 5) {
    push(w.slice(0, -3));
    push(`${w.slice(0, -3)}e`);
  }

  return candidates;
}

/**
 * 解析词库 `同根词：word1(pos. 释义) · word2(pos. 释义)` 助记文本为结构化同根词列表
 */
export function parseCognatesFromMnemonics(mnemonics: string[] = []): CognateEntry[] {
  const seen = new Set<string>();
  const result: CognateEntry[] = [];

  for (const raw of mnemonics) {
    const line = String(raw || '').trim();
    if (!line.startsWith('同根词：') && !line.startsWith('同根词:')) continue;
    const body = line.replace(/^同根词[：:]/, '').trim();
    if (!body) continue;

    for (const chunk of body.split(/[·•]/)) {
      const item = chunk.trim();
      if (!item) continue;
      const match = item.match(/^([A-Za-z][A-Za-z'-]*)\s*[（(](.+)[）)]$/);
      if (!match) continue;
      const word = match[1].trim();
      const key = word.toLowerCase();
      if (!word || seen.has(key)) continue;

      const inner = match[2].trim();
      const posMatch = inner.match(/^([a-zA-Z./]+\.)\s*(.+)$/);
      seen.add(key);
      result.push({
        word,
        pos: posMatch ? posMatch[1] : undefined,
        meaning: posMatch ? posMatch[2].trim() : inner,
      });
    }
  }

  return result;
}

function splitFormulaTerms(formulaLeft: string): string[] {
  const terms: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < formulaLeft.length; i += 1) {
    const ch = formulaLeft[i];
    if (ch === '(' || ch === '（') {
      depth += 1;
      current += ch;
    } else if (ch === ')' || ch === '）') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if ((ch === '+' || ch === '＋') && depth === 0) {
      if (current.trim()) terms.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) terms.push(current.trim());
  return terms;
}

function formatPartDisplay(rawText: string, kind: AnalyzedMorphemePart['kind']): string {
  const clean = rawText.replace(/^[-－]+|[-－]+$/g, '').trim();
  if (!clean) return rawText.trim();
  if (kind === 'prefix') return `${clean}-`;
  if (kind === 'suffix') return `-${clean}`;
  return clean;
}

function classifyFormulaPart(
  rawText: string,
  hint: string,
  index: number,
  total: number
): { kind: AnalyzedMorphemePart['kind']; morpheme?: MorphemeEntry } {
  const clean = rawText.replace(/[()[\]（）\-－\s]/g, '').toLowerCase();
  const isSuffixHint = /后缀|表人|表状态|表动作|表抽象|名词|形容词|动词|副词/.test(hint);
  const isPrefixHint = /前缀/.test(hint);

  if (index === 0 && total >= 2) {
    if (isPrefixHint) {
      return { kind: 'prefix', morpheme: findMorphemeByForm(clean, 'prefix') };
    }
    const asPrefix = findMorphemeByForm(clean, 'prefix');
    if (asPrefix && asPrefix.kind === 'prefix') {
      return { kind: 'prefix', morpheme: asPrefix };
    }
    const asRoot = findMorphemeByForm(clean, 'root');
    if (asRoot && asRoot.kind === 'root') {
      return { kind: 'root', morpheme: asRoot };
    }
    return { kind: 'stem' };
  }

  if (index === total - 1 && total >= 2) {
    if (isSuffixHint) {
      return { kind: 'suffix', morpheme: findMorphemeByForm(clean, 'suffix') };
    }
    const asSuffix = findMorphemeByForm(clean, 'suffix');
    if (asSuffix && asSuffix.kind === 'suffix') {
      return { kind: 'suffix', morpheme: asSuffix };
    }
    const asRoot = findMorphemeByForm(clean, 'root');
    if (asRoot && asRoot.kind === 'root') {
      return { kind: 'root', morpheme: asRoot };
    }
    if (clean.length <= 4 && !hint) {
      return { kind: 'suffix' };
    }
    return { kind: 'stem' };
  }

  const asRoot = findMorphemeByForm(clean, 'root');
  if (asRoot && asRoot.kind === 'root') {
    return { kind: 'root', morpheme: asRoot };
  }
  const asPrefix = findMorphemeByForm(clean, 'prefix');
  if (asPrefix && asPrefix.kind === 'prefix') {
    return { kind: 'prefix', morpheme: asPrefix };
  }
  return { kind: 'root' };
}

/**
 * 解析词库里已有的 `a(义) + b(义) → 推导` 拆解公式为结构化词素列表
 */
export function parseMnemonicFormula(
  mnemonics: string[] = []
): { parts: AnalyzedMorphemePart[]; logic: string; rawFormula: string } | null {
  for (const raw of mnemonics) {
    const line = String(raw || '').trim();
    if (!line || line.startsWith('同根词') || line.startsWith('高频搭配')) continue;
    const stripped = line
      .replace(/^(?:【[^】]{1,8}】|\[[^\]]{1,8}\])\s*/, '')
      .replace(/^(?:词根词缀|词根拆解|词根|词缀|构词|拆解|拆词)[：:]\s*/, '')
      .trim();
    if (!/[+＋]/.test(stripped)) continue;

    const arrowIdx = stripped.search(/→|->|=>/);
    const leftFormula = (arrowIdx >= 0 ? stripped.slice(0, arrowIdx) : stripped).trim();
    const rightLogic = arrowIdx >= 0 ? stripped.slice(arrowIdx).replace(/^(?:→|->|=>)\s*/, '').trim() : '';

    const rawTerms = splitFormulaTerms(leftFormula);
    if (rawTerms.length < 2 || rawTerms.length > 6) continue;

    const parsedTerms: Array<{ text: string; hint: string }> = [];
    let validLatinCount = 0;

    for (const term of rawTerms) {
      // 匹配如 "re(一再)"、"pro (向前)"、"(s)pect(看)"、"ation"
      const m = term.match(/^([A-Za-z()（）\-－']+)\s*(?:[（(]([^）)]+)[）)])?$/);
      if (!m) {
        parsedTerms.length = 0;
        break;
      }
      const text = m[1].trim();
      const latinOnly = text.replace(/[^A-Za-z]/g, '');
      if (!latinOnly) {
        parsedTerms.length = 0;
        break;
      }
      validLatinCount += 1;
      parsedTerms.push({
        text,
        hint: (m[2] || '').trim(),
      });
    }

    if (parsedTerms.length < 2 || validLatinCount < 2) continue;

    const parts: AnalyzedMorphemePart[] = parsedTerms.map((term, idx) => {
      const { kind, morpheme } = classifyFormulaPart(
        term.text,
        term.hint,
        idx,
        parsedTerms.length
      );
      const meaning = term.hint || morpheme?.meaning || (kind === 'suffix' ? '构词后缀' : '词干');
      return {
        text: formatPartDisplay(term.text, kind),
        kind,
        meaning,
        morphemeId: morpheme ? `${morpheme.kind}:${morpheme.key}` : undefined,
      };
    });

    return {
      parts,
      logic: rightLogic || parts.map((p) => p.meaning).filter(Boolean).join(' + '),
      rawFormula: line,
    };
  }

  return null;
}

interface MorphemeFormToken {
  form: string;
  entry: MorphemeEntry;
}

const SORTED_PREFIX_FORMS: MorphemeFormToken[] = PREFIXES.flatMap((entry) =>
  entry.forms.map((form) => ({ form, entry }))
).sort((a, b) => b.form.length - a.form.length);

const SORTED_SUFFIX_FORMS: MorphemeFormToken[] = SUFFIXES.flatMap((entry) =>
  entry.forms.map((form) => ({ form, entry }))
).sort((a, b) => b.form.length - a.form.length);

const SORTED_ROOT_FORMS: MorphemeFormToken[] = ROOTS.flatMap((entry) =>
  entry.forms.map((form) => ({ form, entry }))
).sort((a, b) => b.form.length - a.form.length);

function matchRootExact(segment: string): MorphemeEntry | null {
  if (!segment) return null;
  for (const { form, entry } of SORTED_ROOT_FORMS) {
    if (segment === form || segment === `${form}e`) {
      return entry;
    }
  }
  return null;
}

/**
 * 离线规则引擎：当词库助记未含 `+ →` 公式时，基于内置高频词根词缀表尝试拆解
 */
export function analyzeWordMorphemes(
  rawWord: string
): { parts: AnalyzedMorphemePart[]; logic: string } | null {
  const w = normalizeLookupWord(rawWord);
  if (!w || w.length < 4 || !/^[a-z]+$/.test(w)) return null;

  // 策略 1：优先寻找“前缀(0~2个) + 已知核心词根 + 后缀(0~2个)”的高置信度精确匹配
  const prefixChains: Array<{ prefixes: MorphemeFormToken[]; rest: string }> = [
    { prefixes: [], rest: w },
  ];

  for (const p1 of SORTED_PREFIX_FORMS) {
    if (w.startsWith(p1.form) && w.length - p1.form.length >= 3) {
      const rest1 = w.slice(p1.form.length);
      prefixChains.push({ prefixes: [p1], rest: rest1 });
      for (const p2 of SORTED_PREFIX_FORMS) {
        if (rest1.startsWith(p2.form) && rest1.length - p2.form.length >= 3) {
          prefixChains.push({
            prefixes: [p1, p2],
            rest: rest1.slice(p2.form.length),
          });
        }
      }
    }
  }

  let bestExact: {
    score: number;
    parts: AnalyzedMorphemePart[];
  } | null = null;

  for (const chain of prefixChains) {
    for (const r of SORTED_ROOT_FORMS) {
      const rest = chain.rest;
      // 兼容 ex + (s)pect 等省 s 现象（如 expect / unexpected）
      const rootMatchedLen = rest.startsWith(r.form)
        ? r.form.length
        : r.form.startsWith('s') &&
          chain.prefixes.length > 0 &&
          chain.prefixes[chain.prefixes.length - 1].form === 'ex' &&
          rest.startsWith(r.form.slice(1))
        ? r.form.length - 1
        : 0;
      if (rootMatchedLen <= 0) continue;

      const tail = rest.slice(rootMatchedLen);
      const suffixTokens: MorphemeFormToken[] = [];
      let remain = tail;

      if (remain && remain !== 'e') {
        for (let step = 0; step < 2 && remain && remain !== 'e'; step += 1) {
          const hit = SORTED_SUFFIX_FORMS.find(
            (s) => remain === s.form || (step === 0 && remain.startsWith(s.form) && remain.length > s.form.length)
          );
          if (!hit) break;
          suffixTokens.push(hit);
          remain = remain.slice(hit.form.length);
        }
      }

      if (remain !== '' && remain !== 'e') continue;
      if (chain.prefixes.length === 0 && suffixTokens.length === 0 && remain === '') {
        // 单纯词根本身（如 form / port），仍可展示词根含义
      }

      const parts: AnalyzedMorphemePart[] = [
        ...chain.prefixes.map((p) => ({
          text: `${p.form}-`,
          kind: 'prefix' as const,
          meaning: p.entry.meaning,
          morphemeId: `prefix:${p.entry.key}`,
        })),
        {
          text: rootMatchedLen < r.form.length ? `(s)${r.form.slice(1)}` : r.form,
          kind: 'root' as const,
          meaning: r.entry.meaning,
          morphemeId: `root:${r.entry.key}`,
        },
        ...suffixTokens.map((s) => ({
          text: `-${s.form}`,
          kind: 'suffix' as const,
          meaning: s.entry.meaning,
          morphemeId: `suffix:${s.entry.key}`,
        })),
      ];
      if (remain === 'e' && suffixTokens.length === 0 && chain.prefixes.length > 0) {
        parts.push({
          text: '-e',
          kind: 'suffix',
          meaning: '构词尾缀',
        });
      }

      const score =
        r.form.length * 10 +
        chain.prefixes.reduce((acc, p) => acc + p.form.length * 3, 0) +
        suffixTokens.reduce((acc, s) => acc + s.form.length * 3, 0) +
        (parts.length >= 2 ? 15 : 0);

      if (!bestExact || score > bestExact.score) {
        bestExact = { score, parts };
      }
    }
  }

  if (bestExact) {
    const logic = bestExact.parts
      .map((p) => p.meaning.replace(/（[^）]+）/g, '').trim())
      .filter((m) => m && m !== '构词尾缀')
      .join(' + ');
    return { parts: bestExact.parts, logic };
  }

  // 策略 2：保守前后缀剥离（仅在词干长度 >= 4 且前后缀高置信时启用，避免乱拆短词）
  let working = w;
  const matchedPrefix = SORTED_PREFIX_FORMS.find(
    (p) =>
      p.form.length >= 3 &&
      working.startsWith(p.form) &&
      working.length - p.form.length >= 4
  );
  if (matchedPrefix) {
    working = working.slice(matchedPrefix.form.length);
  }

  const matchedSuffix = SORTED_SUFFIX_FORMS.find(
    (s) =>
      s.form.length >= 3 &&
      working.endsWith(s.form) &&
      working.length - s.form.length >= 4
  );
  if (matchedSuffix) {
    working = working.slice(0, working.length - matchedSuffix.form.length);
  }

  if ((matchedPrefix || matchedSuffix) && working.length >= 4) {
    const rootHit = matchRootExact(working);
    const parts: AnalyzedMorphemePart[] = [];
    if (matchedPrefix) {
      parts.push({
        text: `${matchedPrefix.form}-`,
        kind: 'prefix',
        meaning: matchedPrefix.entry.meaning,
        morphemeId: `prefix:${matchedPrefix.entry.key}`,
      });
    }
    parts.push({
      text: working,
      kind: rootHit ? 'root' : 'stem',
      meaning: rootHit ? rootHit.meaning : '核心词干',
      morphemeId: rootHit ? `root:${rootHit.key}` : undefined,
    });
    if (matchedSuffix) {
      parts.push({
        text: `-${matchedSuffix.form}`,
        kind: 'suffix',
        meaning: matchedSuffix.entry.meaning,
        morphemeId: `suffix:${matchedSuffix.entry.key}`,
      });
    }
    const logic = parts
      .map((p) => p.meaning.replace(/（[^）]+）/g, '').trim())
      .filter(Boolean)
      .join(' + ');
    return { parts, logic };
  }

  return null;
}

const VALID_PART_KINDS = new Set<SavedMorphemePart['kind']>(['prefix', 'root', 'suffix', 'stem']);
const MAX_SYNCED_WORD_ROOT_ENTRIES = 800;

export function isValidSavedWordRootAnalysis(value: unknown): value is SavedWordRootAnalysis {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (typeof obj.word !== 'string' || !obj.word.trim()) return false;
  if (!Array.isArray(obj.parts)) return false;
  if (typeof obj.logic !== 'string') return false;
  if (typeof obj.updatedAt !== 'number' || !Number.isFinite(obj.updatedAt) || obj.updatedAt <= 0) {
    return false;
  }
  const hasAnyContent =
    obj.parts.length > 0 ||
    obj.logic.trim().length > 0 ||
    (typeof obj.etymology === 'string' && obj.etymology.trim().length > 0);
  return hasAnyContent;
}

function sanitizeSavedPart(raw: unknown): SavedMorphemePart | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const text = typeof item.text === 'string' ? item.text.trim() : '';
  const meaning = typeof item.meaning === 'string' ? item.meaning.trim() : '';
  const kind = VALID_PART_KINDS.has(item.kind as SavedMorphemePart['kind'])
    ? (item.kind as SavedMorphemePart['kind'])
    : 'root';
  if (!text) return null;
  const matched =
    typeof item.morphemeId === 'string' && getMorphemeById(item.morphemeId)
      ? item.morphemeId
      : (() => {
          const hit = findMorphemeByForm(text, kind === 'stem' ? undefined : kind);
          return hit ? `${hit.kind}:${hit.key}` : undefined;
        })();
  return {
    text,
    kind,
    meaning: meaning || (kind === 'suffix' ? '构词后缀' : '词素'),
    ...(matched ? { morphemeId: matched } : {}),
  };
}

function sanitizeSavedCognates(raw: unknown): SavedCognateItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: SavedCognateItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const word = typeof obj.word === 'string' ? obj.word.trim() : '';
    const meaning = typeof obj.meaning === 'string' ? obj.meaning.trim() : '';
    const pos = typeof obj.pos === 'string' && obj.pos.trim() ? obj.pos.trim() : undefined;
    const key = normalizeLookupWord(word);
    if (!word || !key || !meaning || seen.has(key)) continue;
    seen.add(key);
    out.push({ word, ...(pos ? { pos } : {}), meaning });
    if (out.length >= 8) break;
  }
  return out.length > 0 ? out : undefined;
}

export function sanitizeSavedWordRootAnalysis(value: unknown): SavedWordRootAnalysis | null {
  if (!isValidSavedWordRootAnalysis(value)) return null;
  const parts = value.parts
    .map(sanitizeSavedPart)
    .filter((p): p is SavedMorphemePart => Boolean(p))
    .slice(0, 6);
  const logic = value.logic.trim();
  const etymology =
    typeof value.etymology === 'string' && value.etymology.trim()
      ? value.etymology.trim()
      : undefined;
  if (parts.length === 0 && !logic && !etymology) return null;
  const cognates = sanitizeSavedCognates(value.cognates);
  return {
    word: value.word.trim(),
    parts,
    logic,
    ...(etymology ? { etymology } : {}),
    ...(cognates ? { cognates } : {}),
    updatedAt: Math.round(value.updatedAt),
  };
}

export function sanitizeWordRootCacheMap(raw: unknown): WordRootCacheMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: WordRootCacheMap = {};
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    const clean = sanitizeSavedWordRootAnalysis(rawVal);
    if (!clean) continue;
    const key = normalizeLookupWord(rawKey) || normalizeLookupWord(clean.word);
    if (!key) continue;
    const prev = out[key];
    if (!prev || clean.updatedAt > prev.updatedAt) {
      out[key] = clean;
    }
  }
  return out;
}

/**
 * 词根 AI 拆解缓存的跨端 LWW 合并（按单词键保留 updatedAt 较新的记录，并限制最大条目数防同步包膨胀）
 */
export function mergeWordRootAnalyses(
  local?: WordRootCacheMap | null,
  remote?: WordRootCacheMap | null
): WordRootCacheMap {
  const merged = sanitizeWordRootCacheMap(local);
  const cleanRemote = sanitizeWordRootCacheMap(remote);

  for (const [key, entry] of Object.entries(cleanRemote)) {
    const existing = merged[key];
    if (!existing || entry.updatedAt > existing.updatedAt) {
      merged[key] = entry;
    }
  }

  const entries = Object.entries(merged);
  if (entries.length <= MAX_SYNCED_WORD_ROOT_ENTRIES) {
    return merged;
  }

  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  return Object.fromEntries(entries.slice(0, MAX_SYNCED_WORD_ROOT_ENTRIES));
}

/**
 * 规范化词性与释义拼接：若释义本身已含词性前缀（如 `n. 消费者`），避免拼出重复的 `n. n. 消费者`。
 */
export function formatWordMeaningPreview(pos?: string, meaning?: string): string {
  const cleanMeaning = (meaning || '').trim();
  const cleanPos = (pos || '').trim();
  if (!cleanPos) return cleanMeaning;
  if (!cleanMeaning) return cleanPos;
  const escapedPos = cleanPos.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (
    new RegExp(`^${escapedPos}(?:\\s|$)`, 'i').test(cleanMeaning) ||
    /^[a-z]{1,4}\.\s*/i.test(cleanMeaning)
  ) {
    return cleanMeaning;
  }
  return `${cleanPos} ${cleanMeaning}`;
}

/**
 * 将结构化词根分析格式化为一条精炼可读的单行文本（供用户手动点击「存入助记」时使用）
 */
export function formatRootAnalysisAsMnemonic(analysis: WordRootAnalysis): string {
  if (analysis.parts.length > 0) {
    const formula = analysis.parts
      .map((p) => (p.meaning ? `${p.text}(${p.meaning})` : p.text))
      .join(' + ');
    return analysis.logic ? `${formula} → ${analysis.logic}` : formula;
  }
  if (analysis.logic && analysis.etymology && analysis.etymology !== analysis.logic) {
    return `${analysis.logic}（${analysis.etymology}）`;
  }
  return analysis.logic || analysis.etymology || '';
}

function mergeCognateLists(
  primary: CognateEntry[],
  secondary: CognateEntry[]
): CognateEntry[] {
  const seen = new Set<string>();
  const out: CognateEntry[] = [];
  for (const item of [...primary, ...secondary]) {
    const key = normalizeLookupWord(item.word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export interface PrebuiltWordRootInput {
  source: 'bank-ai' | 'dict-formula';
  analysis: SavedWordRootAnalysis;
  curatedMnemonic?: string;
}

/**
 * 综合独立保存的个人 AI 拆解、官方预置静态词根包、词库助记公式、离线词根词缀规则与同根词列表，产出完整结构化分析
 */
export function buildWordRootAnalysis(
  word: string,
  mnemonics: string[] = [],
  savedAiAnalysis?: SavedWordRootAnalysis | null,
  prebuiltBankEntry?: PrebuiltWordRootInput | null
): WordRootAnalysis {
  const dictCognates = parseCognatesFromMnemonics(mnemonics);
  const cleanAi = savedAiAnalysis ? sanitizeSavedWordRootAnalysis(savedAiAnalysis) : null;
  const cleanBank = prebuiltBankEntry?.analysis
    ? sanitizeSavedWordRootAnalysis(prebuiltBankEntry.analysis)
    : null;

  let parts: AnalyzedMorphemePart[] = [];
  let logic = '';
  let etymology: string | undefined;
  let source: WordRootAnalysis['source'] = 'none';
  let rawFormula: string | undefined;
  let cognates: CognateEntry[] = dictCognates;
  const curatedMnemonic = prebuiltBankEntry?.curatedMnemonic?.trim() || undefined;

  if (cleanAi) {
    parts = cleanAi.parts;
    logic = cleanAi.logic;
    etymology = cleanAi.etymology;
    source = 'ai-saved';
    cognates = mergeCognateLists(cleanAi.cognates ?? [], dictCognates);
  } else if (cleanBank && prebuiltBankEntry) {
    parts = cleanBank.parts;
    logic = cleanBank.logic;
    etymology = cleanBank.etymology;
    source = prebuiltBankEntry.source;
    cognates = mergeCognateLists(cleanBank.cognates ?? [], dictCognates);
  } else {
    const fromFormula = parseMnemonicFormula(mnemonics);
    const fromRules = fromFormula ? null : analyzeWordMorphemes(word);
    parts = fromFormula?.parts ?? fromRules?.parts ?? [];
    logic = fromFormula?.logic ?? fromRules?.logic ?? '';
    source = fromFormula ? 'dict-formula' : fromRules ? 'rule-engine' : 'none';
    rawFormula = fromFormula?.rawFormula;
  }

  // 汇总可点击探索的词根/词缀 ID（词根排最前，其次前缀、后缀）
  const idSet = new Set<string>();
  const orderedIds: string[] = [];
  const pushId = (id?: string) => {
    if (!id || idSet.has(id) || !getMorphemeById(id)) return;
    idSet.add(id);
    orderedIds.push(id);
  };

  for (const part of parts) {
    if (part.kind === 'root') pushId(part.morphemeId);
  }
  for (const part of parts) {
    if (part.kind !== 'root') pushId(part.morphemeId);
  }

  return {
    word,
    parts,
    logic,
    ...(etymology ? { etymology } : {}),
    ...(curatedMnemonic ? { curatedMnemonic } : {}),
    source,
    rawFormula,
    cognates,
    explorableMorphemeIds: orderedIds,
  };
}
