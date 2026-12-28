import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const DICTS_DIR = path.resolve(process.cwd(), 'public/dicts');
export const AI_ROOTS_DATA_PATH = path.resolve(process.cwd(), 'scripts/data/ai-word-roots.json');
export const OUTPUT_FILENAME = 'word-roots-bank.json';

/** 按学习高频度给词书排序，AI 批量补齐时优先覆盖核心常用词书 */
export const BOOK_PRIORITY_ORDER = [
  'starter-core',
  'gaokao-3500',
  'gaokao-core',
  'cet4-core',
  'cet6-core',
  'kaoyan-core',
  'zhongkao-core',
  'oxford-3000',
  'ielts-core',
  'toefl-core',
  'tem4-core',
  'tem8-core',
  'gre-core',
  'sat-core',
  'bec-core',
];

const KIND_TO_CHAR = {
  prefix: 'p',
  root: 'r',
  suffix: 's',
  stem: 't',
};

const VALID_KINDS = new Set(['prefix', 'root', 'suffix', 'stem']);

export function normalizeWordKey(raw) {
  return String(raw || '')
    .trim()
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
    .toLowerCase();
}

function splitFormulaTerms(formulaLeft) {
  const terms = [];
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

const COMMON_PREFIX_SET = new Set([
  'counter', 'contra', 'contro', 'circum', 'extra', 'inter', 'intra', 'intro', 'super', 'sur',
  'trans', 'tran', 'under', 'micro', 'macro', 'multi', 'ultra', 'hyper', 'anti', 'ant', 'auto',
  'fore', 'over', 'para', 'peri', 'poly', 'post', 'semi', 'tele', 'bene', 'male', 'mal', 'mono',
  'mini', 'omni', 'hypo', 'meta', 'equi', 'mis', 'non', 'out', 'pre', 'pro', 'sub', 'suc', 'suf',
  'sug', 'sup', 'sus', 'sym', 'syn', 'dis', 'dif', 'di', 'com', 'con', 'col', 'cor', 'co', 'per',
  'tri', 'uni', 'bio', 'geo', 'abs', 'ab', 'ad', 'ac', 'af', 'ag', 'al', 'ap', 'ar', 'as', 'at',
  'ex', 'ef', 'e', 'in', 'im', 'il', 'ir', 'en', 'em', 'ob', 'oc', 'of', 'op', 'de', 're', 'se',
  'un', 'bi', 'be', 'up',
]);

const COMMON_SUFFIX_SET = new Set([
  'ation', 'ition', 'ution', 'tion', 'sion', 'ment', 'ness', 'ity', 'ty', 'ance', 'ence', 'ancy',
  'ency', 'ship', 'hood', 'logy', 'ology', 'able', 'ible', 'ical', 'ic', 'ative', 'itive', 'ive',
  'ious', 'eous', 'ous', 'ful', 'less', 'ial', 'al', 'ary', 'ory', 'ery', 'ant', 'ent', 'ism',
  'ist', 'ize', 'ise', 'ify', 'ate', 'ture', 'ure', 'age', 'er', 'or', 'ee', 'ly', 'ed', 'ing',
  'ish', 'ward', 'y', 'en', 'e',
]);

export function parseDictFormulaCompact(rsList = []) {
  for (const raw of rsList) {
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

    const parsedTerms = [];
    let ok = true;
    for (const term of rawTerms) {
      const m = term.match(/^([A-Za-z()（）\-－']+)\s*(?:[（(]([^）)]+)[）)])?$/);
      if (!m) {
        ok = false;
        break;
      }
      const text = m[1].trim();
      const latinOnly = text.replace(/[^A-Za-z]/g, '');
      if (!latinOnly) {
        ok = false;
        break;
      }
      parsedTerms.push({ text, clean: latinOnly.toLowerCase(), hint: (m[2] || '').trim() });
    }
    if (!ok || parsedTerms.length < 2) continue;

    const parts = parsedTerms.map((term, idx) => {
      const isSuffixHint = /后缀|表人|表状态|表动作|表抽象|名词|形容词|动词|副词/.test(term.hint);
      const isPrefixHint = /前缀/.test(term.hint);
      let kind = 'root';
      if (idx === 0 && (isPrefixHint || COMMON_PREFIX_SET.has(term.clean))) {
        kind = 'prefix';
      } else if (
        idx === parsedTerms.length - 1 &&
        (isSuffixHint || COMMON_SUFFIX_SET.has(term.clean))
      ) {
        kind = 'suffix';
      }
      const cleanDisplay = term.text.replace(/^[-－]+|[-－]+$/g, '').trim();
      const display =
        kind === 'prefix' ? `${cleanDisplay}-` : kind === 'suffix' ? `-${cleanDisplay}` : cleanDisplay;
      return [display, KIND_TO_CHAR[kind], term.hint || (kind === 'suffix' ? '构词后缀' : '')];
    });

    return {
      s: 'f',
      p: parts,
      l: rightLogic || parts.map((p) => p[2]).filter(Boolean).join(' + '),
    };
  }
  return null;
}

export function parseDictCognatesCompact(rsList = []) {
  const seen = new Set();
  const out = [];
  for (const raw of rsList) {
    const line = String(raw || '').trim();
    if (!line.startsWith('同根词：') && !line.startsWith('同根词:')) continue;
    const body = line.replace(/^同根词[：:]/, '').trim();
    for (const chunk of body.split(/[·•]/)) {
      const item = chunk.trim();
      const match = item.match(/^([A-Za-z][A-Za-z'-]*)\s*[（(](.+)[）)]$/);
      if (!match) continue;
      const word = match[1].trim();
      const key = word.toLowerCase();
      if (!word || seen.has(key)) continue;
      const inner = match[2].trim();
      const posMatch = inner.match(/^([a-zA-Z./]+\.)\s*(.+)$/);
      seen.add(key);
      out.push([word, posMatch ? posMatch[1] : '', posMatch ? posMatch[2].trim() : inner]);
      if (out.length >= 6) return out;
    }
  }
  return out;
}

export function compactAiEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const parts = Array.isArray(raw.parts)
    ? raw.parts
        .map((p) => {
          if (!p || typeof p !== 'object') return null;
          const text = String(p.text || '').trim();
          const kind = VALID_KINDS.has(p.kind) ? p.kind : 'root';
          const meaning = String(p.meaning || '').trim();
          if (!text) return null;
          return [text, KIND_TO_CHAR[kind], meaning];
        })
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const logic = String(raw.logic || '').trim();
  const etymology = String(raw.etymology || '').trim();
  const mnemonic = String(raw.mnemonic || '').trim();
  if (parts.length === 0 && !logic && !etymology) return null;

  const cognates = Array.isArray(raw.cognates)
    ? raw.cognates
        .map((c) => {
          if (!c || typeof c !== 'object') return null;
          const w = String(c.word || '').trim();
          const pos = String(c.pos || '').trim();
          const m = String(c.meaning || '').trim();
          if (!w || !m) return null;
          return [w, pos, m];
        })
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const compact = {
    s: 'a',
    p: parts,
    l: logic,
  };
  if (etymology && etymology !== logic) compact.e = etymology;
  if (cognates.length > 0) compact.c = cognates;
  if (mnemonic) compact.m = mnemonic;
  return compact;
}

/**
 * 扫描全量静态词书，返回按学习优先级排序的去重词表
 */
export async function collectAllDictWords(dictsDir = DICTS_DIR) {
  const indexRaw = await fs.readFile(path.join(dictsDir, 'index.json'), 'utf8');
  const catalog = JSON.parse(indexRaw);
  const priorityRank = new Map(BOOK_PRIORITY_ORDER.map((id, idx) => [id, idx]));

  const sortedCatalog = [...catalog].sort((a, b) => {
    const ra = priorityRank.has(a.id) ? priorityRank.get(a.id) : 999;
    const rb = priorityRank.has(b.id) ? priorityRank.get(b.id) : 999;
    if (ra !== rb) return ra - rb;
    return a.id.localeCompare(b.id);
  });

  // key -> { word, meaning, pos, phonetic, rs, books: string[] }
  const wordMap = new Map();

  for (const book of sortedCatalog) {
    const fileName = path.basename(String(book.file || ''));
    if (!fileName) continue;
    let items;
    try {
      items = JSON.parse(await fs.readFile(path.join(dictsDir, fileName), 'utf8'));
    } catch {
      continue;
    }
    if (!Array.isArray(items)) continue;

    for (const item of items) {
      const key = normalizeWordKey(item.w);
      if (!key || key.length < 2) continue;
      const rs = [];
      if (typeof item.r === 'string' && item.r.trim()) rs.push(item.r.trim());
      if (Array.isArray(item.rs)) {
        for (const r of item.rs) {
          if (typeof r === 'string' && r.trim() && !rs.includes(r.trim())) {
            rs.push(r.trim());
          }
        }
      }

      const existing = wordMap.get(key);
      if (!existing) {
        wordMap.set(key, {
          key,
          word: String(item.w || '').trim(),
          meaning: String(item.m || '').trim(),
          pos: String(item.s || '').trim(),
          phonetic: String(item.p || '').trim(),
          rs,
          books: [book.id],
        });
      } else {
        if (!existing.books.includes(book.id)) existing.books.push(book.id);
        for (const r of rs) {
          if (!existing.rs.includes(r)) existing.rs.push(r);
        }
        if (!existing.meaning || existing.meaning === '找不到解释') {
          if (item.m && item.m !== '找不到解释') existing.meaning = String(item.m).trim();
        }
      }
    }
  }

  return wordMap;
}

export async function loadAiRootsData(dataPath = AI_ROOTS_DATA_PATH) {
  try {
    const raw = await fs.readFile(dataPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // 尚无 AI 预生成数据时返回空对象
  }
  return {};
}

/**
 * 构建去重紧凑词根词缀静态包 -> public/dicts/word-roots-bank.json
 */
export async function buildWordRootsBank(
  dictsDir = DICTS_DIR,
  aiDataPath = AI_ROOTS_DATA_PATH
) {
  const [wordMap, aiData] = await Promise.all([
    collectAllDictWords(dictsDir),
    loadAiRootsData(aiDataPath),
  ]);

  const entries = {};
  let aiCount = 0;
  let formulaCount = 0;
  let missingCount = 0;

  for (const [key, item] of wordMap) {
    const aiCompact = aiData[key] ? compactAiEntry(aiData[key]) : null;
    if (aiCompact) {
      // 若词库还有额外同根词且 AI 同根词较少，顺手补齐
      const dictCognates = parseDictCognatesCompact(item.rs);
      if (dictCognates.length > 0) {
        const merged = [...(aiCompact.c || [])];
        const seen = new Set(merged.map((c) => c[0].toLowerCase()));
        for (const c of dictCognates) {
          if (!seen.has(c[0].toLowerCase()) && merged.length < 6) {
            seen.add(c[0].toLowerCase());
            merged.push(c);
          }
        }
        if (merged.length > 0) aiCompact.c = merged;
      }
      entries[key] = aiCompact;
      aiCount += 1;
      continue;
    }

    const formulaCompact = parseDictFormulaCompact(item.rs);
    if (formulaCompact) {
      const cognates = parseDictCognatesCompact(item.rs);
      if (cognates.length > 0) formulaCompact.c = cognates;
      entries[key] = formulaCompact;
      formulaCount += 1;
      continue;
    }

    missingCount += 1;
  }

  // 把仅在 aiData 中存在、不在词书中的额外词条也收入（如常见例句词）
  for (const [rawKey, rawVal] of Object.entries(aiData)) {
    const key = normalizeWordKey(rawKey);
    if (!key || entries[key]) continue;
    const aiCompact = compactAiEntry(rawVal);
    if (aiCompact) {
      entries[key] = aiCompact;
      aiCount += 1;
    }
  }

  const sortedEntries = Object.fromEntries(
    Object.keys(entries)
      .sort()
      .map((k) => [k, entries[k]])
  );

  const payloadCore = JSON.stringify(sortedEntries);
  const version = crypto.createHash('sha256').update(payloadCore).digest('hex').slice(0, 12);

  const bank = {
    version,
    generatedAt: new Date().toISOString(),
    stats: {
      totalUniqueWords: wordMap.size,
      coveredCount: Object.keys(sortedEntries).length,
      aiCount,
      formulaCount,
      missingCount,
    },
    entries: sortedEntries,
  };

  const outPath = path.join(dictsDir, OUTPUT_FILENAME);
  const jsonText = JSON.stringify(bank);
  await fs.writeFile(outPath, jsonText, 'utf8');

  return {
    outPath,
    version,
    sizeKb: Math.round(Buffer.byteLength(jsonText, 'utf8') / 1024),
    stats: bank.stats,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildWordRootsBank()
    .then(({ outPath, version, sizeKb, stats }) => {
      console.log(
        `✓ 已生成离线词根词缀包 (${path.relative(process.cwd(), outPath)}, ${sizeKb} KB, v:${version})`
      );
      console.log(
        `  全库去重词数: ${stats.totalUniqueWords} | 已收录拆解: ${stats.coveredCount}（AI 预生成: ${stats.aiCount}, 词库公式: ${stats.formulaCount}）| 待 AI 补齐缺口: ${stats.missingCount}`
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
