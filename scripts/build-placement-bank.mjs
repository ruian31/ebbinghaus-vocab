import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const DICTS_DIR = path.resolve(process.cwd(), 'public/dicts');
const CACHE_DIR = path.resolve(process.cwd(), 'scripts/.cache');
const FREQ_CACHE_FILE = path.join(CACHE_DIR, 'en_50k.txt');
const FREQ_SOURCE_URLS = [
  'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt',
  'https://cdn.jsdelivr.net/gh/hermitdave/FrequencyWords@master/content/2018/en/en_50k.txt',
];
const OUTPUT_FILENAME = 'placement-bank.json';

/**
 * 16 级细粒度词汇难度频段（覆盖 0 ~ 20,000 词，总宽 = 20,000）：
 * - 供两阶段自适应爬坡 + 贝叶斯词汇量积分 + 词书真实生词率点积共用
 */
export const PLACEMENT_BAND_META = [
  { band: 1, label: '启蒙核心', vocabCeil: 500, width: 500 },
  { band: 2, label: '小学基础', vocabCeil: 1000, width: 500 },
  { band: 3, label: '初中入门', vocabCeil: 1600, width: 600 },
  { band: 4, label: '中考核心', vocabCeil: 2300, width: 700 },
  { band: 5, label: '高中基础', vocabCeil: 3100, width: 800 },
  { band: 6, label: '高考核心', vocabCeil: 4000, width: 900 },
  { band: 7, label: '四级核心', vocabCeil: 5000, width: 1000 },
  { band: 8, label: '四级进阶', vocabCeil: 6000, width: 1000 },
  { band: 9, label: '六级 · 考研', vocabCeil: 7200, width: 1200 },
  { band: 10, label: '专四 · 雅思基础', vocabCeil: 8500, width: 1300 },
  { band: 11, label: '雅思核心', vocabCeil: 10000, width: 1500 },
  { band: 12, label: '托福核心', vocabCeil: 11500, width: 1500 },
  { band: 13, label: '学术进阶', vocabCeil: 13200, width: 1700 },
  { band: 14, label: '专八核心', vocabCeil: 15000, width: 1800 },
  { band: 15, label: 'GRE 核心', vocabCeil: 17500, width: 2500 },
  { band: 16, label: 'GRE 高阶', vocabCeil: 20000, width: 2500 },
];

/**
 * 已知锚点词书在 16 级标尺下的参考段位（仅作词频校准锚点；未来新增词书全自动根据词频分布定级）
 */
const ANCHOR_BOOK_BAND_16 = {
  'pep-grade-1': 1,
  'pep-grade-2': 1,
  'pep-grade-3': 1.5,
  'pep-grade-4': 2,
  'pep-grade-5': 2.2,
  'pep-grade-6': 2.5,
  'pep-junior-7': 3,
  'pep-junior-8': 3.5,
  'pep-junior-9': 4,
  'zhongkao-core': 4,
  'nce-1': 3.2,
  'cambridge-ket': 3.5,
  'pep-senior-1': 5,
  'pep-senior-2': 5.5,
  'pep-senior-3': 6,
  'gaokao-core': 6,
  'gaokao-3500': 6,
  'nce-2': 5.2,
  'cambridge-pet': 5.5,
  'oxford-3000': 5.5,
  'cet4-core': 7.5,
  'cet4-full': 7.8,
  'nce-3': 8,
  'cet6-core': 9.2,
  'cet6-full': 9.5,
  'kaoyan-core': 9.5,
  'bec-business': 9.2,
  'it-coder': 8.8,
  'tem-4': 10.5,
  'ielts-core': 10.8,
  'nce-4': 11,
  'toefl-core': 12.2,
  'sat-core': 12.8,
  'tem-8': 14.5,
  'gre-3000': 15.5,
};

/**
 * 真实英文语料词频排名（1..50,000）到 16 级难度标尺的平滑映射锚点
 */
const FREQ_RANK_TO_BAND = [
  [1, 1.0],
  [350, 1.4],
  [800, 2.2],
  [1500, 3.2],
  [2400, 4.2],
  [3600, 5.2],
  [5200, 6.3],
  [7200, 7.4],
  [9500, 8.5],
  [12500, 9.6],
  [16000, 10.8],
  [20000, 12.0],
  [25000, 13.1],
  [31000, 14.2],
  [39000, 15.2],
  [50000, 16.0],
];

const TARGET_WORDS_PER_BAND = 120;

const POS_PREFIX_RE =
  /^(?:(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|int|interj|art|aux|det|modal)\.\s*(?:\/\s*(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|int|interj|art|aux|det|modal)\.\s*)*)+/i;

function normalizePosTag(rawPos, rawMeaning) {
  let pos = String(rawPos || '').trim().toLowerCase();
  if (!pos) {
    const match = String(rawMeaning || '').trim().match(POS_PREFIX_RE);
    if (match) {
      const first = match[0].match(/(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|int|interj|art|aux|det|modal)\./i);
      pos = first ? first[0].toLowerCase() : '';
    }
  }
  if (pos === 'vt.' || pos === 'vi.' || pos === 'v.' || pos === 'vt' || pos === 'vi' || pos === 'v') {
    return 'v.';
  }
  if (pos === 'n.' || pos === 'n') return 'n.';
  if (pos === 'adj.' || pos === 'adj' || pos === 'a.') return 'adj.';
  if (pos === 'adv.' || pos === 'adv' || pos === 'ad.') return 'adv.';

  // 从中文释义形态做轻量词性兜底（仅识别清晰单一词性，避免误标）
  const m = String(rawMeaning || '').trim();
  if (/地$|地[；;，,]/.test(m)) return 'adv.';
  if (/的$|的[；;，,]/.test(m) && !/的人|的事|的东西/.test(m)) return 'adj.';
  return '';
}

/**
 * 清理释义文本，控制长度与格式一致性，避免从长短或词性标记泄露答案
 */
function sanitizeMeaningForQuiz(rawMeaning, word) {
  let text = String(rawMeaning || '').trim();
  if (!text) return '';

  text = text.replace(POS_PREFIX_RE, '').trim();
  text = text.replace(
    /([；;]\s*)(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|int|interj|art|aux|det|modal)\.\s*/gi,
    '$1'
  );
  text = text.replace(/[（(][^（）()]{0,36}[）)]/g, '').trim();
  text = text.replace(/^[[【][^\]】]{0,12}[\]】]\s*/g, '').trim();
  text = text.replace(/^[◎●•·\s]+/, '').trim();

  const segments = text
    .split(/[；;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^(?:n|v|vt|vi|adj|adv)\.?$/i.test(s));

  if (segments.length === 0) return '';

  let picked = segments[0];
  if (picked.length < 5 && segments.length > 1 && picked.length + segments[1].length <= 14) {
    picked = `${picked}；${segments[1]}`;
  }
  if (picked.length > 16) {
    const subParts = picked.split(/[，,、]+/).map((s) => s.trim()).filter(Boolean);
    picked = subParts[0] || picked.slice(0, 15);
    if (picked.length < 5 && subParts[1] && picked.length + subParts[1].length <= 14) {
      picked = `${picked}，${subParts[1]}`;
    }
  }

  picked = picked.replace(/[，,；;、。.\s]+$/g, '').trim();

  if (picked.length < 2 || picked.length > 18) return '';
  if (!/[\u4e00-\u9fff]/.test(picked)) return '';
  if (/[a-zA-Z]{2,}/.test(picked)) return '';
  if (word && picked.toLowerCase().includes(word.toLowerCase())) return '';
  if (
    /(?:过去式|过去分词|现在分词|第三人称单数|比较级|最高级|复数形式|的复数|人名|地名|缩写|简称)/.test(
      picked
    )
  ) {
    return '';
  }

  return picked;
}

export function inferBookTrack(book) {
  const id = String(book.id || '').toLowerCase();
  const cat = String(book.category || '');
  const name = String(book.name || '');
  const hay = `${id} ${cat} ${name}`.toLowerCase();

  if (/小学|初中|高中|中考|高考|pep-|zhongkao|gaokao|grade|junior|senior/.test(hay)) {
    return 'school';
  }
  if (/雅思|托福|ielts|toefl|gre|sat|gmat|act|出国|留学|pte|duolingo/.test(hay)) {
    return 'abroad';
  }
  if (/四级|六级|四六级|考研|专四|专八|cet|kaoyan|tem-|大学英语|考博/.test(hay)) {
    return 'college';
  }
  if (/编程|计算机|程序员|商务|职场|bec|coder|it-|business|toeic|托业|金融|医学|法律/.test(hay)) {
    return 'practical';
  }
  return 'general';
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

function mapFreqRankToBand(rank) {
  if (!rank || rank <= 0) return null;
  const clamped = Math.max(1, Math.min(50000, rank));
  for (let i = 0; i < FREQ_RANK_TO_BAND.length - 1; i++) {
    const [r0, b0] = FREQ_RANK_TO_BAND[i];
    const [r1, b1] = FREQ_RANK_TO_BAND[i + 1];
    if (clamped >= r0 && clamped <= r1) {
      const logRatio = (Math.log(clamped) - Math.log(r0)) / (Math.log(r1) - Math.log(r0));
      return b0 + logRatio * (b1 - b0);
    }
  }
  return 16.0;
}

/**
 * 加载开源英文词频表（优先读取本地 scripts/.cache/en_50k.txt，缺失时拉取并缓存；完全离线时安全回退）
 */
async function loadCorpusFrequencyMap() {
  let rawText = '';
  try {
    rawText = await fs.readFile(FREQ_CACHE_FILE, 'utf8');
  } catch {
    for (const url of FREQ_SOURCE_URLS) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (res.ok) {
          rawText = await res.text();
          if (rawText.length > 50000) {
            await fs.mkdir(CACHE_DIR, { recursive: true });
            await fs.writeFile(FREQ_CACHE_FILE, rawText, 'utf8');
            break;
          }
        }
      } catch {
        // 尝试下一个镜像源或静默回退
      }
    }
  }

  const rankMap = new Map();
  if (!rawText) return rankMap;

  const lines = rawText.split(/\r?\n/);
  let rank = 0;
  for (const line of lines) {
    const spaceIdx = line.indexOf(' ');
    if (spaceIdx <= 0) continue;
    const word = line.slice(0, spaceIdx).trim().toLowerCase();
    if (!/^[a-z]{2,20}$/.test(word)) continue;
    if (rankMap.has(word)) continue;
    rank++;
    rankMap.set(word, rank);
  }
  return rankMap;
}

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
  for (const token of a) {
    if (token.length === 2 && b.has(token)) return true;
  }
  return false;
}

function quantile(sortedAsc, q) {
  if (sortedAsc.length === 0) return 7.0;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.floor((sortedAsc.length - 1) * q)));
  return sortedAsc[idx];
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

/**
 * 扫描 public/dicts/*.json + 开源真实语料词频：
 * 1. 构建 16 级细粒度客观词频标尺（0 ~ 20,000 词）
 * 2. 每档精选 ~120 个带规范词性（n./v./adj./adv.）的高质量测试词（共 ~1,900 词）
 * 3. 为 index.json 中每本词书（含未来新增词书）计算真实 16 频段分布直方图与推荐画像
 */
export async function buildPlacementBank(dictsDir = DICTS_DIR) {
  const indexPath = path.join(dictsDir, 'index.json');
  const rawIndex = await fs.readFile(indexPath, 'utf8');
  const catalog = JSON.parse(rawIndex);

  if (!Array.isArray(catalog)) {
    throw new Error('public/dicts/index.json 格式无效：根节点必须是数组');
  }

  const corpusRankMap = await loadCorpusFrequencyMap();
  const hasCorpusFreq = corpusRankMap.size > 10000;

  // 1. 加载全部词书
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
      // ignore missing/corrupt files
    }
  }

  // 2. 聚合全词表元数据（跨词书出现次数、最早锚点段位、规范词性与精炼释义）
  const wordMeta = new Map();

  for (const { book, entries } of loadedBooks) {
    const anchorBand = Object.prototype.hasOwnProperty.call(ANCHOR_BOOK_BAND_16, book.id)
      ? ANCHOR_BOOK_BAND_16[book.id]
      : null;

    for (const entry of entries) {
      const rawWord = String(entry.w || '').trim();
      if (!rawWord) continue;
      const lower = rawWord.toLowerCase();

      const cleanedMeaning = sanitizeMeaningForQuiz(entry.m, rawWord);
      const normPos = normalizePosTag(entry.s, entry.m);
      const phonetic = String(entry.p || '').trim();

      const existing = wordMeta.get(lower);
      if (!existing) {
        wordMeta.set(lower, {
          word: rawWord,
          lower,
          minBookBand: anchorBand,
          totalBooks: 1,
          bestMeaning: cleanedMeaning,
          bestPos: normPos,
          phonetic,
          hasExample: Boolean(entry.e),
        });
      } else {
        existing.totalBooks++;
        if (anchorBand !== null && (existing.minBookBand === null || anchorBand < existing.minBookBand)) {
          existing.minBookBand = anchorBand;
        }
        // 优先保留同时带规范词性与适中长度释义的词条
        const currScore =
          (existing.bestMeaning ? 10 : 0) +
          (existing.bestPos ? 8 : 0) +
          (existing.bestMeaning.length >= 3 && existing.bestMeaning.length <= 12 ? 4 : 0);
        const nextScore =
          (cleanedMeaning ? 10 : 0) +
          (normPos ? 8 : 0) +
          (cleanedMeaning.length >= 3 && cleanedMeaning.length <= 12 ? 4 : 0);
        if (nextScore > currScore) {
          existing.bestMeaning = cleanedMeaning;
          existing.bestPos = normPos;
        } else if (!existing.bestPos && normPos) {
          existing.bestPos = normPos;
        }
        if (!existing.phonetic && phonetic) existing.phonetic = phonetic;
        if (!existing.hasExample && entry.e) existing.hasExample = true;
      }
    }
  }

  // 3. 为全词表计算 16 级客观难度分与所属频段（融合真实语料词频 + 教材大纲锚点）
  for (const info of wordMeta.values()) {
    const rank = corpusRankMap.get(info.lower) || 0;
    const freqBand = mapFreqRankToBand(rank);
    const bookBand = info.minBookBand;

    let rawDiff;
    if (freqBand !== null && bookBand !== null) {
      // 60% 真实语料词频 + 40% 教材大纲首次出现段，并限制双向偏差避免字幕口语或教材遗漏失真
      const blended = freqBand * 0.6 + bookBand * 0.4;
      rawDiff = clamp(blended, Math.max(1, bookBand - 3.5), Math.min(16, bookBand + 3.0));
    } else if (freqBand !== null) {
      rawDiff = freqBand;
    } else if (bookBand !== null) {
      // 不在 50k 常见口语词频中的大纲词（如 GRE/学术低频词），保持在偏高段位
      rawDiff = hasCorpusFreq ? Math.max(bookBand, Math.min(16, bookBand + 1.4)) : bookBand;
    } else {
      rawDiff = 13.0;
    }

    // 跨大量词书高频复现的基础词略微下调难度
    if (info.totalBooks >= 8) rawDiff -= 0.4;
    else if (info.totalBooks >= 5) rawDiff -= 0.2;

    info.difficulty = clamp(rawDiff, 1.0, 16.0);
    info.band = clamp(Math.round(info.difficulty), 1, 16);
  }

  // 4. 为每一本词书计算真实 16 频段直方图 bandCounts 与综合难度画像
  const bookProfiles = {};

  for (const { book, entries } of loadedBooks) {
    const bandCounts = new Array(16).fill(0);
    const diffs = [];

    for (const entry of entries) {
      const lower = String(entry.w || '').trim().toLowerCase();
      if (!lower) continue;
      const info = wordMeta.get(lower);
      const band = info ? info.band : 13;
      const diff = info ? info.difficulty : 13.0;
      bandCounts[band - 1] += 1;
      diffs.push(diff);
    }

    diffs.sort((a, b) => a - b);
    const p25 = quantile(diffs, 0.25);
    const p50 = quantile(diffs, 0.5);
    const p75 = quantile(diffs, 0.75);
    const empiricalTarget = diffs.length > 0 ? p50 * 0.35 + p75 * 0.65 : 7.0;
    const anchor = Object.prototype.hasOwnProperty.call(ANCHOR_BOOK_BAND_16, book.id)
      ? ANCHOR_BOOK_BAND_16[book.id]
      : null;

    const targetBand =
      anchor !== null
        ? round1(anchor * 0.65 + empiricalTarget * 0.35)
        : round1(clamp(empiricalTarget, 1.0, 16.0));

    bookProfiles[book.id] = {
      targetBand,
      minBand: round1(p25),
      maxBand: round1(Math.max(p75, targetBand)),
      track: inferBookTrack(book),
      tier: inferBookTier(book),
      bandCounts,
    };
  }

  // 5. 为 16 个频段各精选 ~120 个高质量测试词（均衡词性、去重近义词、保证干扰项充足）
  const candidatesByBand = new Map();
  for (let b = 1; b <= 16; b++) {
    candidatesByBand.set(b, []);
  }

  for (const info of wordMeta.values()) {
    if (!/^[a-z]{3,16}$/.test(info.word)) continue;
    if (!info.bestMeaning || !info.bestPos) continue;
    // 过滤低阶明显屈折衍生形式
    if (info.word.length >= 6 && /(?:ing|ied|ies)$/.test(info.word) && info.band <= 6) {
      continue;
    }

    const closenessToBandCenter = 1 - Math.abs(info.difficulty - info.band);
    const score =
      closenessToBandCenter * 12 +
      Math.min(info.totalBooks, 8) * 2.5 +
      (info.phonetic ? 5 : 0) +
      (info.hasExample ? 2 : 0) +
      (info.bestMeaning.length >= 3 && info.bestMeaning.length <= 10 ? 4 : 0);

    candidatesByBand.get(info.band)?.push({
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

      const stem = item.lower.slice(0, Math.min(5, item.lower.length));
      if (usedStems.has(stem) && item.lower.length >= 6 && selected.length < 90) continue;

      if (selected.some((picked) => hasMeaningOverlap(picked.m, item.bestMeaning))) {
        continue;
      }

      usedStems.add(stem);
      selected.push({
        w: item.word,
        p: item.phonetic || '',
        s: item.bestPos,
        m: item.bestMeaning,
      });
    }

    // 若极端情况下某低频段词数不足 90，放宽同词干限制补齐
    if (selected.length < Math.min(TARGET_WORDS_PER_BAND, pool.length)) {
      const pickedWords = new Set(selected.map((s) => s.w.toLowerCase()));
      for (const item of pool) {
        if (selected.length >= TARGET_WORDS_PER_BAND) break;
        if (pickedWords.has(item.lower)) continue;
        if (selected.some((picked) => hasMeaningOverlap(picked.m, item.bestMeaning))) continue;
        pickedWords.add(item.lower);
        selected.push({
          w: item.word,
          p: item.phonetic || '',
          s: item.bestPos,
          m: item.bestMeaning,
        });
      }
    }

    bands.push({
      band: meta.band,
      label: meta.label,
      vocabCeil: meta.vocabCeil,
      width: meta.width,
      words: selected,
    });
  }

  const body = {
    schemaVersion: 2,
    corpusCalibrated: hasCorpusFreq,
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
    corpusCalibrated: hasCorpusFreq,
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
        `✓ 已生成 16 频段选书测验题库 (${res.totalItems} 词, ${res.bookCount} 本词书画像, ${kb} KB, 语料词频校准:${res.corpusCalibrated ? '是' : '回退'}, v:${res.version}) -> public/dicts/${OUTPUT_FILENAME}\n  分档题量：${dist}`
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
