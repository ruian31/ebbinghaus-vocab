import { normalizeLookupWord } from './wordRoots';

export type CompactSenseTuple = [string, string, string]; // [pos, enDef, cnDef]
export type CompactExampleTuple = [string, string]; // [en, cn]
export type CompactPhraseTuple = [string, string]; // [en, cn]
export type CompactSynonymTuple = [string, string, string[]]; // [pos, cnHint, words]

export interface CompactLearnerDictEntry {
  /** 英式音标 */
  uk?: string;
  /** 美式音标 */
  us?: string;
  /** 是否属于牛津核心 3000 词 (1 = 是) */
  ox?: 1;
  /** 柯林斯星级 (1~5) */
  co?: number;
  /** 语料库词频排名 */
  frq?: number;
  /** 考试分级标签（空格分隔） */
  tag?: string;
  /** ECDICT 词形变化串（如 d:abandoned/p:abandoned/i:abandoning） */
  ex?: string;
  /** 双解义项 [pos, enDef, cnDef][] */
  s?: CompactSenseTuple[];
  /** 双语例句 [en, cn][] */
  e?: CompactExampleTuple[];
  /** 高频短语搭配 [en, cn][] */
  p?: CompactPhraseTuple[];
  /** 同近义词组 [pos, cnHint, words[]][] */
  syn?: CompactSynonymTuple[];
}

export interface LearnerDictBankFile {
  version: string;
  generatedAt: string;
  sources?: string[];
  stats?: {
    totalUniqueWords: number;
    coveredCount: number;
    withEnglishDefCount: number;
    withExamplesCount: number;
    withPhrasesCount: number;
    withSynonymsCount: number;
    oxford3000Count: number;
  };
  entries: Record<string, CompactLearnerDictEntry>;
}

export interface LearnerDictInflection {
  code: string;
  label: string;
  form: string;
}

export interface LearnerDictSense {
  en: string;
  cn: string;
}

export interface LearnerDictSenseGroup {
  pos: string;
  posLabel: string;
  senses: LearnerDictSense[];
}

export interface LearnerDictExample {
  en: string;
  cn: string;
}

export interface LearnerDictPhrase {
  en: string;
  cn: string;
}

export interface LearnerDictSynonymGroup {
  pos: string;
  posLabel: string;
  meaning: string;
  words: string[];
}

export interface LearnerDictEntry {
  word: string;
  ukPhonetic: string;
  usPhonetic: string;
  oxford3000: boolean;
  collinsStars: number | null;
  frequencyRank: number | null;
  examTags: string[];
  inflections: LearnerDictInflection[];
  lemma?: string;
  senseGroups: LearnerDictSenseGroup[];
  examples: LearnerDictExample[];
  phrases: LearnerDictPhrase[];
  synonyms: LearnerDictSynonymGroup[];
}

const POS_LABELS: Record<string, string> = {
  n: 'n. 名词',
  v: 'v. 动词',
  vt: 'vt. 及物动词',
  vi: 'vi. 不及物动词',
  adj: 'adj. 形容词',
  adv: 'adv. 副词',
  prep: 'prep. 介词',
  conj: 'conj. 连词',
  pron: 'pron. 代词',
  interj: 'interj. 感叹词',
  det: 'det. 限定词',
  art: 'art. 冠词',
  num: 'num. 数词',
  aux: 'aux. 助动词',
  modal: 'modal 情态动词',
  abbr: 'abbr. 缩写',
};

const EXAM_TAG_LABELS: Record<string, string> = {
  zk: '中考',
  gk: '高考',
  cet4: '四级',
  cet6: '六级',
  ky: '考研',
  toefl: '托福',
  ielts: '雅思',
  gre: 'GRE',
};

const INFLECTION_ORDER = ['s', '3', 'p', 'd', 'i', 'r', 't'] as const;
const INFLECTION_LABELS: Record<string, string> = {
  s: '复数',
  '3': '第三人称单数',
  p: '过去式',
  d: '过去分词',
  i: '现在分词',
  r: '比较级',
  t: '最高级',
};

export function formatPosLabel(pos: string): string {
  const clean = pos.trim().toLowerCase().replace(/\.+$/g, '');
  if (!clean) return '释义';
  return POS_LABELS[clean] || `${clean}.`;
}

export function formatExamTags(rawTag?: string): string[] {
  if (!rawTag || typeof rawTag !== 'string') return [];
  const out: string[] = [];
  for (const token of rawTag.toLowerCase().split(/\s+/)) {
    const label = EXAM_TAG_LABELS[token.trim()];
    if (label && !out.includes(label)) {
      out.push(label);
    }
  }
  return out;
}

export function parseExchangeInflections(
  exchange?: string,
  headWord?: string
): { inflections: LearnerDictInflection[]; lemma?: string } {
  if (!exchange || typeof exchange !== 'string') {
    return { inflections: [] };
  }
  const byCode = new Map<string, string>();
  let lemma: string | undefined;
  const headLower = (headWord || '').trim().toLowerCase();

  for (const part of exchange.split('/')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const code = part.slice(0, idx).trim();
    const form = part.slice(idx + 1).trim();
    if (!form) continue;
    if (code === '0') {
      if (form.toLowerCase() !== headLower) {
        lemma = form;
      }
      continue;
    }
    if (code === '1') continue; // 词形变化类型标记，不直接展示
    if (INFLECTION_LABELS[code] && !byCode.has(code)) {
      byCode.set(code, form);
    }
  }

  const inflections: LearnerDictInflection[] = [];
  for (const code of INFLECTION_ORDER) {
    const form = byCode.get(code);
    if (!form) continue;
    inflections.push({
      code,
      label: INFLECTION_LABELS[code],
      form,
    });
  }

  return { inflections, lemma };
}

function groupSensesByPos(rawSenses?: CompactSenseTuple[]): LearnerDictSenseGroup[] {
  if (!Array.isArray(rawSenses) || rawSenses.length === 0) return [];
  const groups: LearnerDictSenseGroup[] = [];
  const groupMap = new Map<string, LearnerDictSenseGroup>();

  for (const tuple of rawSenses) {
    if (!Array.isArray(tuple) || tuple.length < 3) continue;
    const pos = typeof tuple[0] === 'string' ? tuple[0].trim().toLowerCase() : '';
    const en = typeof tuple[1] === 'string' ? tuple[1].trim() : '';
    const cn = typeof tuple[2] === 'string' ? tuple[2].trim() : '';
    if (!en && !cn) continue;

    const groupKey = pos || '_default';
    let group = groupMap.get(groupKey);
    if (!group) {
      group = {
        pos,
        posLabel: formatPosLabel(pos),
        senses: [],
      };
      groupMap.set(groupKey, group);
      groups.push(group);
    }

    const dup = group.senses.some(
      (s) =>
        (en && s.en.toLowerCase() === en.toLowerCase()) ||
        (!en && cn && s.cn === cn)
    );
    if (!dup) {
      group.senses.push({ en, cn });
    }
  }

  return groups;
}

/**
 * 将紧凑离线学习词典词条解码为面向牛津风格 UI 渲染的结构化对象
 */
export function decodeLearnerDictEntry(
  word: string,
  compact: CompactLearnerDictEntry
): LearnerDictEntry | null {
  if (!compact || typeof compact !== 'object') return null;

  const senseGroups = groupSensesByPos(compact.s);
  const examples: LearnerDictExample[] = Array.isArray(compact.e)
    ? compact.e
        .filter((t): t is CompactExampleTuple => Array.isArray(t) && typeof t[0] === 'string' && Boolean(t[0].trim()))
        .map(([en, cn]) => ({
          en: en.trim(),
          cn: typeof cn === 'string' ? cn.trim() : '',
        }))
    : [];

  const phrases: LearnerDictPhrase[] = Array.isArray(compact.p)
    ? compact.p
        .filter(
          (t): t is CompactPhraseTuple =>
            Array.isArray(t) &&
            typeof t[0] === 'string' &&
            Boolean(t[0].trim()) &&
            typeof t[1] === 'string' &&
            Boolean(t[1].trim())
        )
        .map(([en, cn]) => ({ en: en.trim(), cn: cn.trim() }))
    : [];

  const synonyms: LearnerDictSynonymGroup[] = Array.isArray(compact.syn)
    ? compact.syn
        .filter(
          (t): t is CompactSynonymTuple =>
            Array.isArray(t) && Array.isArray(t[2]) && t[2].length > 0
        )
        .map(([pos, meaning, words]) => {
          const cleanPos = typeof pos === 'string' ? pos.trim().toLowerCase() : '';
          return {
            pos: cleanPos,
            posLabel: cleanPos ? formatPosLabel(cleanPos) : '',
            meaning: typeof meaning === 'string' ? meaning.trim() : '',
            words: words
              .filter((w): w is string => typeof w === 'string' && Boolean(w.trim()))
              .map((w) => w.trim()),
          };
        })
        .filter((g) => g.words.length > 0)
    : [];

  const { inflections, lemma } = parseExchangeInflections(compact.ex, word);
  const ukPhonetic = typeof compact.uk === 'string' ? compact.uk.trim() : '';
  const usPhonetic = typeof compact.us === 'string' ? compact.us.trim() : '';

  return {
    word,
    ukPhonetic,
    usPhonetic,
    oxford3000: compact.ox === 1,
    collinsStars:
      typeof compact.co === 'number' && compact.co >= 1 && compact.co <= 5 ? compact.co : null,
    frequencyRank:
      typeof compact.frq === 'number' && compact.frq > 0 ? compact.frq : null,
    examTags: formatExamTags(compact.tag),
    inflections,
    lemma,
    senseGroups,
    examples,
    phrases,
    synonyms,
  };
}

let bankLoadPromise: Promise<Record<string, CompactLearnerDictEntry>> | null = null;
let loadedBankEntries: Record<string, CompactLearnerDictEntry> | null = null;

function normalizeLearnerLookupKey(raw: string): string {
  const spaceNorm = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return spaceNorm;
}

/**
 * 懒加载静态离线双解学习词典包 `/dicts/learner-dict-bank.json`
 * 仅在用户首次打开单词详情时按需拉取并常驻内存（同时由 PWA Workbox 缓存离线可用），零首屏负担。
 */
export function loadLearnerDictBankEntries(): Promise<Record<string, CompactLearnerDictEntry>> {
  if (loadedBankEntries) return Promise.resolve(loadedBankEntries);
  if (bankLoadPromise) return bankLoadPromise;

  bankLoadPromise = (async () => {
    if (typeof fetch === 'undefined') {
      loadedBankEntries = {};
      return loadedBankEntries;
    }
    try {
      const res = await fetch('/dicts/learner-dict-bank.json');
      if (!res.ok) {
        loadedBankEntries = {};
        return loadedBankEntries;
      }
      const parsed = (await res.json()) as Partial<LearnerDictBankFile>;
      if (parsed && parsed.entries && typeof parsed.entries === 'object') {
        loadedBankEntries = parsed.entries;
        return loadedBankEntries;
      }
    } catch {
      // 离线且尚未预缓存时静默回退到本机词库释义
    }
    loadedBankEntries = {};
    return loadedBankEntries;
  })();

  return bankLoadPromise;
}

function findInMap(
  entries: Record<string, CompactLearnerDictEntry>,
  words: string[]
): LearnerDictEntry | null {
  for (const w of words) {
    const exactKey = normalizeLearnerLookupKey(w);
    if (exactKey && entries[exactKey]) {
      const decoded = decodeLearnerDictEntry(w.trim() || exactKey, entries[exactKey]);
      if (decoded) return decoded;
    }
    const alphaKey = normalizeLookupWord(w);
    if (alphaKey && alphaKey !== exactKey && entries[alphaKey]) {
      const decoded = decodeLearnerDictEntry(w.trim() || alphaKey, entries[alphaKey]);
      if (decoded) return decoded;
    }
  }
  return null;
}

/**
 * 同步查表：仅在词典包已常驻内存时返回结果（命中返回解码项，未命中返回 null）；
 * 若尚未加载则返回 undefined，由调用方回退到异步懒加载。
 */
export function lookupInLearnerDictBankSync(
  words: string[]
): LearnerDictEntry | null | undefined {
  if (!loadedBankEntries) return undefined;
  return findInMap(loadedBankEntries, words);
}

export async function lookupInLearnerDictBank(
  words: string[]
): Promise<LearnerDictEntry | null> {
  const entries = await loadLearnerDictBankEntries();
  return findInMap(entries, words);
}

export function isLearnerDictBankLoaded(): boolean {
  return loadedBankEntries !== null;
}

export function __setLearnerDictBankForTest(
  entries: Record<string, CompactLearnerDictEntry> | null
): void {
  loadedBankEntries = entries;
  bankLoadPromise = null;
}
