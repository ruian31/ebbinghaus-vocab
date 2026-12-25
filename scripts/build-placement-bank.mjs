import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const DICTS_DIR = path.resolve(process.cwd(), 'public/dicts');
const OUTPUT_FILENAME = 'placement-bank.json';

/**
 * 8 级词汇难度阶梯定义（供自适应测试与词汇量估算共用）
 */
export const PLACEMENT_BAND_META = [
  { band: 1, label: '小学入门', vocabEstimate: 500 },
  { band: 2, label: '初中基础', vocabEstimate: 1600 },
  { band: 3, label: '高中核心', vocabEstimate: 3500 },
  { band: 4, label: '大学四级', vocabEstimate: 4800 },
  { band: 5, label: '六级 · 考研', vocabEstimate: 6500 },
  { band: 6, label: '专四 · 雅思', vocabEstimate: 8500 },
  { band: 7, label: '托福 · SAT', vocabEstimate: 11000 },
  { band: 8, label: '专八 · GRE', vocabEstimate: 14500 },
];

/**
 * 已知锚点词书的词条定级整数档（Band 1~8），用于建立跨词书的客观词频/难度标尺；
 * 后续新增任意未登记词书时，将自动根据其词表分布推算难度画像与轨道。
 */
const ANCHOR_BOOK_BAND = {
  'pep-grade-1': 1,
  'pep-grade-2': 1,
  'pep-grade-3': 1,
  'pep-grade-4': 1,
  'pep-grade-5': 1,
  'pep-grade-6': 1,
  'pep-junior-7': 2,
  'pep-junior-8': 2,
  'pep-junior-9': 2,
  'zhongkao-core': 2,
  'nce-1': 2,
  'cambridge-ket': 2,
  'pep-senior-1': 3,
  'pep-senior-2': 3,
  'pep-senior-3': 3,
  'gaokao-core': 3,
  'gaokao-3500': 3,
  'nce-2': 3,
  'cambridge-pet': 3,
  'oxford-3000': 3,
  'cet4-core': 4,
  'cet4-full': 4,
  'nce-3': 4,
  'cet6-core': 5,
  'cet6-full': 5,
  'kaoyan-core': 5,
  'bec-business': 5,
  'it-coder': 5,
  'tem-4': 6,
  'ielts-core': 6,
  'nce-4': 6,
  'toefl-core': 7,
  'sat-core': 7,
  'tem-8': 8,
  'gre-3000': 8,
};

/**
 * 已知分级教材/系列书的细分目标难度（用于区分同大类下的递进年级与核/全版本）
 */
const FINE_TARGET_BAND = {
  'pep-grade-1': 0.8,
  'pep-grade-2': 0.9,
  'pep-grade-3': 1.0,
  'pep-grade-4': 1.2,
  'pep-grade-5': 1.3,
  'pep-grade-6': 1.5,
  'pep-junior-7': 1.8,
  'pep-junior-8': 2.0,
  'pep-junior-9': 2.3,
  'zhongkao-core': 2.4,
  'pep-senior-1': 2.8,
  'pep-senior-2': 3.1,
  'pep-senior-3': 3.3,
  'gaokao-core': 3.4,
  'gaokao-3500': 3.5,
  'cet4-core': 4.0,
  'cet4-full': 4.2,
  'cet6-core': 5.0,
  'cet6-full': 5.2,
  'kaoyan-core': 5.3,
  'tem-4': 6.0,
  'tem-8': 7.8,
  'ielts-core': 6.0,
  'toefl-core': 6.8,
  'sat-core': 7.2,
  'gre-3000': 8.0,
  'nce-1': 1.9,
  'cambridge-ket': 2.1,
  'nce-2': 3.0,
  'cambridge-pet': 3.2,
  'nce-3': 4.3,
  'nce-4': 6.0,
  'oxford-3000': 3.1,
  'it-coder': 4.7,
  'bec-business': 5.0,
};

const TARGET_WORDS_PER_BAND = 50;

const POS_PREFIX_RE =
  /^(?:(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|int|interj|art|aux|det|modal)\.\s*(?:\/\s*(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|int|interj|art|aux|det|modal)\.\s*)*)+/i;

function extractPosFromMeaning(rawMeaning, existingPos) {
  const cleanedPos = String(existingPos || '').trim();
  if (cleanedPos) return cleanedPos;
  const match = String(rawMeaning || '').trim().match(POS_PREFIX_RE);
  if (!match) return '';
  const first = match[0].match(/(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|int|interj|art|aux|det|modal)\./i);
  return first ? first[0].toLowerCase() : '';
}

/**
 * 清理释义文本，生成统一、简洁、不泄露词形也不含冗余括注的选项中文释义
 */
function sanitizeMeaningForQuiz(rawMeaning, word) {
  let text = String(rawMeaning || '').trim();
  if (!text) return '';

  // 去掉开头的词性标记（例如 "n. / vt. "）以及分号后重复的词性标记
  text = text.replace(POS_PREFIX_RE, '').trim();
  text = text.replace(/([；;]\s*)(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|int|interj|art|aux|det|modal)\.\s*/gi, '$1');

  // 去掉括注（如 "(过去式...)"、"（复数...）"）以及多余前缀符号
  text = text.replace(/[（(][^（）()]{0,30}[）)]/g, '').trim();
  text = text.replace(/^[[【][^\]】]{0,12}[\]】]\s*/g, '').trim();
  text = text.replace(/^[◎●•·\s]+/, '').trim();

  // 取前 1~2 个分号/逗号分隔的核心义项，控制选项紧凑易读
  const segments = text
    .split(/[；;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^(?:n|v|vt|vi|adj|adv)\.?$/i.test(s));

  if (segments.length === 0) return '';

  let picked = segments[0];
  if (picked.length < 7 && segments.length > 1 && picked.length + segments[1].length <= 18) {
    picked = `${picked}；${segments[1]}`;
  }
  if (picked.length > 22) {
    const subParts = picked.split(/[，,、]+/).map((s) => s.trim()).filter(Boolean);
    picked = subParts[0] || picked.slice(0, 20);
    if (picked.length < 6 && subParts[1] && picked.length + subParts[1].length <= 18) {
      picked = `${picked}，${subParts[1]}`;
    }
  }

  picked = picked.replace(/[，,；;、。.\s]+$/g, '').trim();

  // 过滤无中文、过短/过长、或包含英文原词（防止泄露答案）的释义
  if (picked.length < 2 || picked.length > 24) return '';
  if (!/[\u4e00-\u9fff]/.test(picked)) return '';
  if (/[a-zA-Z]{3,}/.test(picked)) return '';
  if (word && picked.toLowerCase().includes(word.toLowerCase())) return '';
  // 过滤纯语法变体说明（例如 "xxx的过去式" / "xxx的复数"）
  if (/(?:过去式|过去分词|现在分词|第三人称单数|比较级|最高级|复数形式|的复数)/.test(picked)) {
    return '';
  }

  return picked;
}

/**
 * 根据词书 ID / 分类 / 名称自动推断学习方向轨道（对未来新增的任意词书零配置兼容）
 */
export function inferBookTrack(book) {
  const id = String(book.id || '').toLowerCase();
  const cat = String(book.category || '');
  const name = String(book.name || '');
  const hay = `${id} ${cat} ${name}`.toLowerCase();

  if (
    /小学|初中|高中|中考|高考|pep-|zhongkao|gaokao|grade|junior|senior/.test(hay)
  ) {
    return 'school';
  }
  if (
    /雅思|托福|ielts|toefl|gre|sat|gmat|act|出国|留学|pte|duolingo/.test(hay)
  ) {
    return 'abroad';
  }
  if (
    /四级|六级|四六级|考研|专四|专八|cet|kaoyan|tem-|大学英语|考博/.test(hay)
  ) {
    return 'college';
  }
  if (
    /编程|计算机|程序员|商务|职场|bec|coder|it-|business|toeic|托业|金融|医学|法律/.test(hay)
  ) {
    return 'practical';
  }
  if (
    /新概念|剑桥|牛津|朗文|nce|cambridge|ket|pet|fce|oxford|coca|高频|核心|日常|口语/.test(hay)
  ) {
    return 'general';
  }
  return 'general';
}

/**
 * 基于锚点配置或分类关键词推断初始锚点难度（对新增未知词书返回 null，交由词表分布自动测算）
 */
function resolveAnchorBand(book) {
  if (Object.prototype.hasOwnProperty.call(ANCHOR_BOOK_BAND, book.id)) {
    return ANCHOR_BOOK_BAND[book.id];
  }
  return null;
}

function inferBookTier(book) {
  const hay = `${book.id || ''} ${book.name || ''} ${book.description || ''}`.toLowerCase();
  if (/core|精选|高频|减法|核心/.test(hay) && (book.count || 0) <= 4500) {
    return 'core';
  }
  if (/full|完整|3500|大纲|tem-8/.test(hay) || (book.count || 0) >= 3500) {
    return 'full';
  }
  return 'standard';
}

function quantile(sortedAsc, q) {
  if (sortedAsc.length === 0) return 3.5;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.floor((sortedAsc.length - 1) * q))
  );
  return sortedAsc[idx];
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

/**
 * 确定性伪随机哈希，保证相同词库输入生成的 placement-bank.json 字节稳定（不产生无意义 diff）
 */
function deterministicHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getCjkBigrams(text) {
  const chars = text.replace(/[^\u4e00-\u9fff]/g, '');
  const set = new Set();
  for (let i = 0; i < chars.length; i++) {
    set.add(chars[i]);
    if (i + 1 < chars.length) {
      set.add(chars.slice(i, i + 2));
    }
  }
  return set;
}

function hasMeaningOverlap(meaningA, meaningB) {
  if (meaningA === meaningB) return true;
  if (meaningA.includes(meaningB) || meaningB.includes(meaningA)) return true;
  const a = getCjkBigrams(meaningA);
  const b = getCjkBigrams(meaningB);
  let sharedTwoChar = 0;
  for (const token of a) {
    if (token.length === 2 && b.has(token)) {
      sharedTwoChar++;
    }
  }
  return sharedTwoChar >= 1;
}

/**
 * 扫描 public/dicts/*.json：
 * 1. 为所有词条计算跨词书的客观首次出现难度段（Band 1~8）
 * 2. 每段精选 ~50 个高质量代表词生成轻量 placement-bank.json
 * 3. 为 index.json 中的每一本词书（包含未来新增的任意新书）自动测算难度画像与轨道
 */
export async function buildPlacementBank(dictsDir = DICTS_DIR) {
  const indexPath = path.join(dictsDir, 'index.json');
  const rawIndex = await fs.readFile(indexPath, 'utf8');
  const catalog = JSON.parse(rawIndex);

  if (!Array.isArray(catalog)) {
    throw new Error('public/dicts/index.json 格式无效：根节点必须是数组');
  }

  // 1. 读取全部词书词条
  const loadedBooks = [];
  for (const book of catalog) {
    const fileName = path.basename(String(book.file || ''));
    if (!fileName) continue;
    const filePath = path.join(dictsDir, fileName);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const entries = JSON.parse(raw);
      if (Array.isArray(entries) && entries.length > 0) {
        loadedBooks.push({ book, entries });
      }
    } catch {
      // 跳过不存在或无法解析的文件
    }
  }

  // 2. 用锚点词书建立全词表客观难度标尺（每个词取最早出现的锚点难度段）
  const wordMeta = new Map();

  for (const { book, entries } of loadedBooks) {
    const anchorBand = resolveAnchorBand(book);
    if (anchorBand === null) continue;

    for (const entry of entries) {
      const rawWord = String(entry.w || '').trim();
      if (!rawWord) continue;
      const lower = rawWord.toLowerCase();

      const existing = wordMeta.get(lower);
      if (!existing) {
        wordMeta.set(lower, {
          word: rawWord,
          lower,
          minBand: anchorBand,
          bandBookCounts: new Map([[anchorBand, 1]]),
          totalBooks: 1,
          bestMeaning: sanitizeMeaningForQuiz(entry.m, rawWord),
          bestPos: extractPosFromMeaning(entry.m, entry.s),
          phonetic: String(entry.p || '').trim(),
          hasExample: Boolean(entry.e),
        });
      } else {
        existing.totalBooks++;
        existing.bandBookCounts.set(
          anchorBand,
          (existing.bandBookCounts.get(anchorBand) || 0) + 1
        );
        if (anchorBand < existing.minBand) {
          existing.minBand = anchorBand;
        }
        const candidateMeaning = sanitizeMeaningForQuiz(entry.m, rawWord);
        if (
          candidateMeaning &&
          (!existing.bestMeaning ||
            (existing.bestMeaning.length < 4 && candidateMeaning.length >= 4 && candidateMeaning.length <= 16))
        ) {
          existing.bestMeaning = candidateMeaning;
          existing.bestPos = extractPosFromMeaning(entry.m, entry.s) || existing.bestPos;
        }
        if (!existing.phonetic && entry.p) {
          existing.phonetic = String(entry.p).trim();
        }
        if (!existing.hasExample && entry.e) {
          existing.hasExample = true;
        }
      }
    }
  }

  // 3. 为每一本词书（含未来任意新书）计算难度画像 bookProfiles
  const bookProfiles = {};

  for (const { book, entries } of loadedBooks) {
    const anchorBand = resolveAnchorBand(book);
    const wordBands = [];
    let unknownCount = 0;

    for (const entry of entries) {
      const lower = String(entry.w || '').trim().toLowerCase();
      if (!lower) continue;
      const info = wordMeta.get(lower);
      if (info) {
        wordBands.push(info.minBand);
      } else {
        // 仅出现在新书中的超纲词，默认视作偏高难度词（约 Band 6.5）
        unknownCount++;
        wordBands.push(6.5);
      }
    }

    wordBands.sort((a, b) => a - b);
    const p25 = quantile(wordBands, 0.25);
    const p50 = quantile(wordBands, 0.5);
    const p75 = quantile(wordBands, 0.75);
    const empiricalTarget = wordBands.length > 0 ? p50 * 0.35 + p75 * 0.65 : 3.5;

    const fineAnchor = Object.prototype.hasOwnProperty.call(FINE_TARGET_BAND, book.id)
      ? FINE_TARGET_BAND[book.id]
      : anchorBand;

    // 锚点词书融合细化锚点（80%）与实际词表分布（20%），保证分级单调且贴近真实难度；
    // 未来新书完全依靠实际词表分布自动定级，无需手工硬编码！
    const targetBand =
      fineAnchor !== null
        ? round1(fineAnchor * 0.8 + empiricalTarget * 0.2)
        : round1(Math.min(8.2, Math.max(1.0, empiricalTarget + (unknownCount / Math.max(1, wordBands.length)) * 0.6)));

    bookProfiles[book.id] = {
      targetBand,
      minBand: round1(p25),
      maxBand: round1(Math.max(p75, targetBand)),
      track: inferBookTrack(book),
      tier: inferBookTier(book),
    };
  }

  // 4. 为每个难度段（1~8）筛选高区分度、高质量的测试词
  const candidatesByBand = new Map();
  for (let b = 1; b <= 8; b++) {
    candidatesByBand.set(b, []);
  }

  for (const info of wordMeta.values()) {
    // 只挑选纯小写单英文词（3~16 字母），排除缩写、专有名词、短语与连字符词
    if (!/^[a-z]{3,16}$/.test(info.word)) continue;
    if (!info.bestMeaning) continue;
    // 过滤明显衍生屈折词尾（如 -ies/-ing/-ed），优先选词干代表词
    if (info.word.length >= 6 && /(?:ing|ied|ies|ness|ment)$/.test(info.word) && info.minBand <= 3) {
      continue;
    }

    const sameBandCount = info.bandBookCounts.get(info.minBand) || 1;
    const score =
      sameBandCount * 10 +
      Math.min(info.totalBooks, 6) * 2 +
      (info.phonetic ? 5 : 0) +
      (info.bestPos ? 3 : 0) +
      (info.hasExample ? 2 : 0) +
      (info.bestMeaning.length >= 4 && info.bestMeaning.length <= 14 ? 4 : 0);

    candidatesByBand.get(info.minBand)?.push({
      ...info,
      score,
      tieBreaker: deterministicHash(info.lower),
    });
  }

  const bands = [];
  for (const meta of PLACEMENT_BAND_META) {
    const pool = candidatesByBand.get(meta.band) || [];
    pool.sort((a, b) => b.score - a.score || a.tieBreaker - b.tieBreaker);

    const selected = [];
    const usedStems = new Set();

    for (const item of pool) {
      if (selected.length >= TARGET_WORDS_PER_BAND) break;

      // 避免同词根/近义词在同一难度段扎堆（防止干扰项歧义）
      const stem = item.lower.slice(0, Math.min(5, item.lower.length));
      if (usedStems.has(stem) && item.lower.length >= 5) continue;

      const overlaps = selected.some((picked) => hasMeaningOverlap(picked.m, item.bestMeaning));
      if (overlaps) continue;

      usedStems.add(stem);
      selected.push({
        w: item.word,
        p: item.phonetic || '',
        s: item.bestPos || '',
        m: item.bestMeaning,
      });
    }

    bands.push({
      band: meta.band,
      label: meta.label,
      vocabEstimate: meta.vocabEstimate,
      words: selected,
    });
  }

  const body = {
    bands,
    bookProfiles,
  };

  const version = crypto
    .createHash('sha256')
    .update(JSON.stringify(body))
    .digest('hex')
    .slice(0, 12);

  const output = {
    version,
    ...body,
  };

  const outputPath = path.join(dictsDir, OUTPUT_FILENAME);
  await fs.writeFile(outputPath, `${JSON.stringify(output)}\n`, 'utf8');

  const totalItems = bands.reduce((acc, b) => acc + b.words.length, 0);
  const bytes = Buffer.byteLength(JSON.stringify(output), 'utf8');
  return {
    outputPath,
    version,
    totalItems,
    bookCount: Object.keys(bookProfiles).length,
    bytes,
    perBand: bands.map((b) => ({ band: b.band, count: b.words.length })),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildPlacementBank()
    .then((res) => {
      const kb = (res.bytes / 1024).toFixed(1);
      const dist = res.perBand.map((b) => `B${b.band}:${b.count}`).join(' ');
      console.log(
        `✓ 已生成选书测验题库 (${res.totalItems} 词, ${res.bookCount} 本词书画像, ${kb} KB, v:${res.version}) -> public/dicts/${OUTPUT_FILENAME}\n  分档题量：${dist}`
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
