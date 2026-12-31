import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DICTS_DIR = path.resolve(process.cwd(), 'public/dicts');
export const OUTPUT_FILENAME = 'learner-dict-bank.json';

const ECDICT_CSV_URL = 'https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv';
const KAJWEB_BASE = 'https://raw.githubusercontent.com/kajweb/dict/master';
const CACHE_DIR = path.join(os.tmpdir(), 'ebbinghaus-learner-dict-cache-v1');

/**
 * 与 enrich-mnemonics.mjs 对齐的开源富媒体词书包（含英英释义 tranOther、双语例句、搭配、同近义词与英美音标）
 */
const KAJWEB_ZIPS = [
  'book/1524052539052_CET4luan_2.zip',
  'book/1521164643060_CET4_3.zip',
  'book/1524052554766_CET6_2.zip',
  'book/1521164633851_CET6_3.zip',
  'book/1521164654696_KaoYan_2.zip',
  'book/1521164658897_KaoYan_3.zip',
  'book/1521164673602_GaoZhongluan_2.zip',
  'book/1521164669076_ChuZhongluan_2.zip',
  'book/1521164624473_IELTSluan_2.zip',
  'book/1521164666922_IELTS_3.zip',
  'book/1521164640451_TOEFL_2.zip',
  'book/1521164667985_TOEFL_3.zip',
  'book/1521164637271_GRE_2.zip',
  'book/1521164677706_GRE_3.zip',
  'book/1521164670910_SAT_2.zip',
  'book/1521164625401_Level4luan_2.zip',
  'book/1521164650006_Level8luan_2.zip',
  'book/1521164626760_BEC_2.zip',
  'book/1530101067588_PEPChuZhong7_1.zip',
  'book/1521164677043_PEPChuZhong7_2.zip',
  'book/1530101070747_PEPChuZhong8_1.zip',
  'book/1521164666522_PEPChuZhong8_2.zip',
];

function cleanText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function cleanSingleLine(raw) {
  return cleanText(raw)
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/([，。；：、！？（【「《])\s+/g, '$1')
    .replace(/\s+([，。；：、！？）】」》])/g, '$1')
    .trim();
}

function cleanPhonetic(raw) {
  const s = cleanSingleLine(raw).replace(/^[/[\s]+|[/\]\s]+$/g, '').trim();
  return s;
}

function normalizeWordKey(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function normalizePos(rawPos) {
  const p = String(rawPos || '')
    .trim()
    .toLowerCase()
    .replace(/\.+$/g, '');
  if (!p) return '';
  if (p === 'a' || p === 's' || p === 'adj' || p === 'adjective') return 'adj';
  if (p === 'r' || p === 'adv' || p === 'adverb') return 'adv';
  if (p === 'n' || p === 'noun') return 'n';
  if (p === 'v' || p === 'verb') return 'v';
  if (p === 'vt') return 'vt';
  if (p === 'vi') return 'vi';
  if (p === 'prep' || p === 'preposition') return 'prep';
  if (p === 'conj' || p === 'conjunction') return 'conj';
  if (p === 'pron' || p === 'pronoun') return 'pron';
  if (p === 'int' || p === 'interj' || p === 'interjection') return 'interj';
  if (p === 'art' || p === 'article') return 'art';
  if (p === 'det' || p === 'determiner') return 'det';
  if (p === 'num' || p === 'number') return 'num';
  if (p === 'aux' || p === 'auxiliary') return 'aux';
  if (p === 'modal') return 'modal';
  if (p === 'abbr' || p === 'abbreviation') return 'abbr';
  return p.slice(0, 8);
}

function posBucket(pos) {
  if (pos === 'vt' || pos === 'vi') return 'v';
  return pos;
}

function parsePosPrefixedLines(raw, isEnglish) {
  if (!raw || typeof raw !== 'string') return [];
  const text = raw.replace(/\\n/g, '\n').replace(/\r/g, '');
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const out = [];
  for (const line of lines) {
    // 跳过 ECDICT 中的 "[网络] ..." 行（质量参差且非词典释义）
    if (!isEnglish && /^\[(?:网络|人名|地名|电影|音乐)\]/.test(line)) continue;
    const match = line.match(/^([a-zA-Z]{1,6})\.\s*(.+)$/);
    if (match) {
      const pos = normalizePos(match[1]);
      const body = cleanSingleLine(match[2]);
      if (body) out.push({ pos, text: body });
    } else {
      const body = cleanSingleLine(line);
      if (body) out.push({ pos: '', text: body });
    }
  }
  return out;
}

/**
 * 收集 public/dicts/index.json 全部词书的去重词条集合
 */
async function collectTargetWords(dictsDir = DICTS_DIR) {
  const indexRaw = await fs.readFile(path.join(dictsDir, 'index.json'), 'utf8');
  const catalog = JSON.parse(indexRaw);
  const targetSet = new Set();

  for (const book of catalog) {
    const fileName = path.basename(String(book.file || ''));
    if (!fileName) continue;
    const raw = await fs.readFile(path.join(dictsDir, fileName), 'utf8');
    const items = JSON.parse(raw);
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const key = normalizeWordKey(item?.w);
      if (key) targetSet.add(key);
    }
  }

  // 同时纳入内置入门词书 src/data/seedWords.ts 中的单词
  try {
    const seedPath = path.resolve(process.cwd(), 'src/data/seedWords.ts');
    const seedRaw = await fs.readFile(seedPath, 'utf8');
    for (const m of seedRaw.matchAll(/word:\s*'([^']+)'/g)) {
      const key = normalizeWordKey(m[1]);
      if (key) targetSet.add(key);
    }
  } catch {
    // ignore
  }

  return targetSet;
}

async function fetchWithCache(url, cacheFileName) {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, cacheFileName);
  try {
    const stat = await fs.stat(cachePath);
    if (stat.size > 0) {
      return cachePath;
    }
  } catch {
    // cache miss
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(cachePath, buf);
  return cachePath;
}

async function unzipFirstJson(zipPath) {
  const py = `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    for name in zf.namelist():
        if name.endswith('.json'):
            sys.stdout.buffer.write(zf.read(name))
            break
`;
  const { stdout } = await execFileAsync('python3', ['-c', py, zipPath], {
    maxBuffer: 80 * 1024 * 1024,
  });
  return stdout;
}

/**
 * 解析 ECDICT CSV（使用 Python 标准 csv.reader 确保精确处理引号内换行与转义，并只抽取目标词集合）
 */
async function extractEcdictForTargets(csvPath, targetWords) {
  const targetsPath = path.join(CACHE_DIR, '_targets.json');
  await fs.writeFile(targetsPath, JSON.stringify([...targetWords]), 'utf8');

  const py = `
import csv, json, sys

csv_path = sys.argv[1]
targets_path = sys.argv[2]

with open(targets_path, 'r', encoding='utf-8') as f:
    targets = set(json.load(f))

# 收集两轮：第一轮匹配目标词并记录其 0: 原型词，第二轮如原型不在目标中也可忽略（只保留目标词）
results = {}
with open(csv_path, 'r', encoding='utf-8', errors='replace') as f:
    reader = csv.DictReader(f)
    for row in reader:
        w = (row.get('word') or '').strip()
        if not w:
            continue
        k = ' '.join(w.split()).lower()
        if k not in targets:
            continue
        # 优先保留完全小写或词条信息更丰富的记录
        prev = results.get(k)
        score = (
            (2 if w == k else 0)
            + (2 if (row.get('definition') or '').strip() else 0)
            + (1 if (row.get('translation') or '').strip() else 0)
            + (1 if (row.get('oxford') or '').strip() == '1' else 0)
        )
        if prev and prev['_score'] >= score:
            continue
        results[k] = {
            '_score': score,
            'phonetic': (row.get('phonetic') or '').strip(),
            'definition': (row.get('definition') or '').strip(),
            'translation': (row.get('translation') or '').strip(),
            'collins': (row.get('collins') or '').strip(),
            'oxford': (row.get('oxford') or '').strip(),
            'tag': (row.get('tag') or '').strip(),
            'bnc': (row.get('bnc') or '').strip(),
            'frq': (row.get('frq') or '').strip(),
            'exchange': (row.get('exchange') or '').strip(),
        }

for v in results.values():
    v.pop('_score', None)

sys.stdout.write(json.dumps(results, ensure_ascii=False))
`;

  const { stdout } = await execFileAsync('python3', ['-c', py, csvPath, targetsPath], {
    maxBuffer: 128 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

/**
 * 拉取并聚合 kajweb/dict 中的英英双解、英美音标、双语例句、常用短语与同近义词
 */
async function extractKajwebForTargets(targetWords) {
  const map = new Map();

  for (const rel of KAJWEB_ZIPS) {
    const fileName = `kajweb_${path.basename(rel)}`;
    let zipPath;
    try {
      zipPath = await fetchWithCache(`${KAJWEB_BASE}/${rel}`, fileName);
    } catch (err) {
      console.warn(`⚠️ 跳过 ${rel}: ${err.message}`);
      continue;
    }

    let text = '';
    try {
      text = await unzipFirstJson(zipPath);
    } catch (err) {
      console.warn(`⚠️ 解压 ${rel} 失败: ${err.message}`);
      continue;
    }

    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      let obj;
      try {
        obj = JSON.parse(line);
      } catch {
        continue;
      }

      const head = cleanSingleLine(obj.headWord || obj?.content?.word?.wordHead);
      if (!head) continue;
      const key = normalizeWordKey(head);
      if (!targetWords.has(key)) continue;

      const c = obj?.content?.word?.content;
      if (!c) continue;

      let rec = map.get(key);
      if (!rec) {
        rec = {
          uk: '',
          us: '',
          senses: [],
          senseDedup: new Set(),
          examples: [],
          exampleDedup: new Set(),
          phrases: [],
          phraseDedup: new Set(),
          synonyms: [],
          synoDedup: new Set(),
        };
        map.set(key, rec);
      }

      if (!rec.uk && c.ukphone) rec.uk = cleanPhonetic(c.ukphone);
      if (!rec.us && c.usphone) rec.us = cleanPhonetic(c.usphone);

      // 1. 双解义项（pos + tranOther 英英释义 + tranCn 中文释义）
      if (Array.isArray(c.trans)) {
        for (const t of c.trans) {
          const pos = normalizePos(t?.pos);
          const en = cleanSingleLine(t?.tranOther || '');
          const cn = cleanSingleLine(t?.tranCn || '');
          if (!en && !cn) continue;
          const dedupKey = `${posBucket(pos)}|${en.toLowerCase().slice(0, 64)}|${cn.slice(0, 24)}`;
          if (rec.senseDedup.has(dedupKey)) continue;
          // 如果已经有同词性且仅缺英文或仅缺中文的条目，尝试合并
          const existing = rec.senses.find(
            (s) =>
              posBucket(s.pos) === posBucket(pos) &&
              ((s.en && en && s.en.toLowerCase() === en.toLowerCase()) ||
                (s.cn && cn && s.cn === cn))
          );
          if (existing) {
            if (!existing.en && en) existing.en = en;
            if (!existing.cn && cn) existing.cn = cn;
            continue;
          }
          rec.senseDedup.add(dedupKey);
          rec.senses.push({ pos, en, cn });
        }
      }

      // 2. 双语例句（最多保留 3 条高质量句子）
      if (Array.isArray(c?.sentence?.sentences) && rec.examples.length < 3) {
        for (const s of c.sentence.sentences) {
          if (rec.examples.length >= 3) break;
          const en = cleanSingleLine(s?.sContent || '');
          const cn = cleanSingleLine(s?.sCn || '');
          if (!en || en.length < 10 || en.length > 220) continue;
          const dedupKey = en.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
          if (!dedupKey || rec.exampleDedup.has(dedupKey)) continue;
          rec.exampleDedup.add(dedupKey);
          rec.examples.push([en, cn]);
        }
      }

      // 3. 高频搭配 / 短语（最多保留 6 条）
      if (Array.isArray(c?.phrase?.phrases) && rec.phrases.length < 6) {
        for (const p of c.phrase.phrases) {
          if (rec.phrases.length >= 6) break;
          const en = cleanSingleLine(p?.pContent || '');
          const cn = cleanSingleLine(p?.pCn || '');
          if (!en || !cn || en.length > 80) continue;
          const dedupKey = en.toLowerCase();
          if (rec.phraseDedup.has(dedupKey)) continue;
          rec.phraseDedup.add(dedupKey);
          rec.phrases.push([en, cn]);
        }
      }

      // 4. 同近义词（按词性分组，最多保留 4 组，每组最多 5 个词）
      if (Array.isArray(c?.syno?.synos) && rec.synonyms.length < 4) {
        for (const group of c.syno.synos) {
          if (rec.synonyms.length >= 4) break;
          const pos = normalizePos(group?.pos);
          const tran = cleanSingleLine(group?.tran || '');
          const hwds = Array.isArray(group?.hwds) ? group.hwds : [];
          const words = [];
          for (const h of hwds) {
            const w = cleanSingleLine(h?.w || '');
            if (!w || w.toLowerCase() === key || w.length > 36) continue;
            if (!words.some((x) => x.toLowerCase() === w.toLowerCase())) {
              words.push(w);
            }
            if (words.length >= 5) break;
          }
          if (words.length === 0) continue;
          const dedupKey = `${posBucket(pos)}|${words.map((x) => x.toLowerCase()).sort().join(',')}`;
          if (rec.synoDedup.has(dedupKey)) continue;
          rec.synoDedup.add(dedupKey);
          rec.synonyms.push([pos, tran, words]);
        }
      }
    }
  }

  return map;
}

/**
 * 合并 kajweb 与 ECDICT 生成紧凑词条
 * 紧凑结构字段：
 *  uk?: 英式音标
 *  us?: 美式音标
 *  ox?: 1 (Oxford 3000 核心词)
 *  co?: 1..5 (柯林斯星级)
 *  frq?: 语料词频排名
 *  tag?: 考试标签 (空格分隔)
 *  ex?: 词形变化 (ECDICT exchange 紧凑串)
 *  s?: [pos, enDef, cnDef][]  (英汉双解义项，最多 8 条)
 *  e?: [en, cn][]             (双语例句，最多 3 条)
 *  p?: [en, cn][]             (高频短语搭配，最多 6 条)
 *  syn?: [pos, cn, words[]][] (同近义词组，最多 4 组)
 */
function mergeWordEntry(key, kaj, ec) {
  const entry = {};

  const uk = kaj?.uk || (ec?.phonetic ? cleanPhonetic(ec.phonetic) : '');
  const us = kaj?.us || '';
  if (uk) entry.uk = uk;
  if (us && us !== uk) entry.us = us;

  if (ec) {
    if (ec.oxford === '1') entry.ox = 1;
    const collins = Number.parseInt(ec.collins, 10);
    if (collins >= 1 && collins <= 5) entry.co = collins;
    const frq = Number.parseInt(ec.frq, 10);
    const bnc = Number.parseInt(ec.bnc, 10);
    const rank = frq > 0 ? frq : bnc > 0 ? bnc : 0;
    if (rank > 0 && rank <= 60000) entry.frq = rank;
    if (ec.tag && ec.tag.trim()) {
      entry.tag = ec.tag.trim();
    }
    if (ec.exchange && ec.exchange.trim()) {
      entry.ex = ec.exchange.trim();
    }
  }

  // 合并双解义项：优先 kajweb（带学习型英文释义与对应中文），再用 ECDICT 补全缺失英英/中文释义
  const senses = [];
  if (kaj && kaj.senses.length > 0) {
    // 优先把带英英释义的义项排在前面
    const sorted = [...kaj.senses].sort((a, b) => Number(Boolean(b.en)) - Number(Boolean(a.en)));
    for (const s of sorted) {
      if (senses.length >= 8) break;
      senses.push({ pos: s.pos, en: s.en, cn: s.cn });
    }
  }

  const hasEnglishSense = senses.some((s) => Boolean(s.en));
  if (ec && (!hasEnglishSense || senses.length === 0)) {
    const ecEn = parsePosPrefixedLines(ec.definition, true);
    const ecCn = parsePosPrefixedLines(ec.translation, false);

    // 按词性把 ECDICT 中文释义做成映射，方便贴到英英释义下
    const cnByPos = new Map();
    for (const item of ecCn) {
      const b = posBucket(item.pos);
      const prev = cnByPos.get(b);
      cnByPos.set(b, prev ? `${prev}；${item.text}` : item.text);
    }

    if (senses.length > 0 && !hasEnglishSense && ecEn.length > 0) {
      // kajweb 有中文但缺英英，按词性把 ECDICT 英英补进去
      const usedEcIdx = new Set();
      for (const s of senses) {
        const b = posBucket(s.pos);
        const matchIdx = ecEn.findIndex((x, idx) => !usedEcIdx.has(idx) && posBucket(x.pos) === b);
        if (matchIdx >= 0) {
          s.en = ecEn[matchIdx].text;
          usedEcIdx.add(matchIdx);
        }
      }
      // 剩余未配对的英英释义也适当补充（总上限 8 条）
      for (let i = 0; i < ecEn.length && senses.length < 8; i += 1) {
        if (usedEcIdx.has(i)) continue;
        const item = ecEn[i];
        const b = posBucket(item.pos);
        senses.push({
          pos: item.pos,
          en: item.text,
          cn: cnByPos.get(b) || '',
        });
      }
    } else if (senses.length === 0) {
      if (ecEn.length > 0) {
        const usedCnBuckets = new Set();
        for (const item of ecEn) {
          if (senses.length >= 8) break;
          const b = posBucket(item.pos);
          // 同一词性第一条义项附带该词性中文总释义，避免每条重复贴整段中文
          const cn = !usedCnBuckets.has(b) ? cnByPos.get(b) || '' : '';
          if (cn) usedCnBuckets.add(b);
          senses.push({ pos: item.pos, en: item.text, cn });
        }
        // 如果 ECDICT 中文里有英英未覆盖的词性，也补上
        for (const item of ecCn) {
          if (senses.length >= 8) break;
          const b = posBucket(item.pos);
          if (!usedCnBuckets.has(b)) {
            usedCnBuckets.add(b);
            senses.push({ pos: item.pos, en: '', cn: item.text });
          }
        }
      } else if (ecCn.length > 0) {
        for (const item of ecCn) {
          if (senses.length >= 8) break;
          senses.push({ pos: item.pos, en: '', cn: item.text });
        }
      }
    }
  }

  if (senses.length > 0) {
    entry.s = senses.map((s) => [s.pos || '', s.en || '', s.cn || '']);
  }

  if (kaj?.examples?.length) {
    entry.e = kaj.examples;
  }
  if (kaj?.phrases?.length) {
    entry.p = kaj.phrases;
  }
  if (kaj?.synonyms?.length) {
    entry.syn = kaj.synonyms;
  }

  // 如果完全没有任何有效信息则返回 null
  const hasUsefulContent = Boolean(
    entry.s?.length ||
      entry.e?.length ||
      entry.p?.length ||
      entry.syn?.length ||
      entry.ex ||
      entry.ox ||
      entry.co
  );
  if (!hasUsefulContent) return null;

  // 避免单词本身在词形变化里出现无意义冗余
  if (entry.ex === `0:${key}`) delete entry.ex;

  return entry;
}

export async function buildLearnerDictBank(dictsDir = DICTS_DIR) {
  console.log('1/4 正在收集全库 35 本词书的去重词汇...');
  const targetWords = await collectTargetWords(dictsDir);
  console.log(`✓ 共收集 ${targetWords.size} 个唯一词条`);

  console.log('2/4 正在获取并抽取开源 ECDICT (MIT) 元数据与双解释义...');
  const ecdictCsvPath = await fetchWithCache(ECDICT_CSV_URL, 'ecdict.csv');
  const ecdictMap = await extractEcdictForTargets(ecdictCsvPath, targetWords);
  console.log(`✓ ECDICT 命中 ${Object.keys(ecdictMap).length} / ${targetWords.size} 词`);

  console.log(`3/4 正在获取并聚合 kajweb/dict (${KAJWEB_ZIPS.length} 本词书) 英英释义、双语例句、搭配与同义词...`);
  const kajwebMap = await extractKajwebForTargets(targetWords);
  console.log(`✓ kajweb 命中 ${kajwebMap.size} / ${targetWords.size} 词`);

  console.log('4/4 正在合并生成紧凑离线学习词典包...');
  const entries = {};
  let withEnglishDefCount = 0;
  let withExamplesCount = 0;
  let withPhrasesCount = 0;
  let withSynonymsCount = 0;
  let oxford3000Count = 0;

  for (const key of [...targetWords].sort()) {
    const merged = mergeWordEntry(key, kajwebMap.get(key), ecdictMap[key]);
    if (!merged) continue;
    entries[key] = merged;
    if (merged.s?.some((s) => Boolean(s[1]))) withEnglishDefCount += 1;
    if (merged.e?.length) withExamplesCount += 1;
    if (merged.p?.length) withPhrasesCount += 1;
    if (merged.syn?.length) withSynonymsCount += 1;
    if (merged.ox === 1) oxford3000Count += 1;
  }

  const payloadCore = JSON.stringify(entries);
  const version = crypto.createHash('sha256').update(payloadCore).digest('hex').slice(0, 12);

  const bank = {
    version,
    generatedAt: new Date().toISOString(),
    sources: ['ECDICT (MIT)', 'kajweb/dict'],
    stats: {
      totalUniqueWords: targetWords.size,
      coveredCount: Object.keys(entries).length,
      withEnglishDefCount,
      withExamplesCount,
      withPhrasesCount,
      withSynonymsCount,
      oxford3000Count,
    },
    entries,
  };

  const outPath = path.join(dictsDir, OUTPUT_FILENAME);
  const jsonText = JSON.stringify(bank);
  await fs.writeFile(outPath, jsonText, 'utf8');

  const rawBytes = Buffer.byteLength(jsonText, 'utf8');
  const gzBytes = zlib.gzipSync(Buffer.from(jsonText, 'utf8'), { level: 9 }).length;

  return {
    outPath,
    version,
    sizeKb: Math.round(rawBytes / 1024),
    gzipKb: Math.round(gzBytes / 1024),
    stats: bank.stats,
  };
}

if (import.meta.url === `file://${process.argv[1]}` || fsSync.realpathSync(process.argv[1]) === import.meta.filename) {
  buildLearnerDictBank()
    .then(({ outPath, version, sizeKb, gzipKb, stats }) => {
      console.log(
        `\n✓ 已生成离线学习词典包 -> ${path.relative(process.cwd(), outPath)} (${sizeKb} KB / gzip ${gzipKb} KB, v:${version})`
      );
      console.log(
        `  覆盖率: ${stats.coveredCount}/${stats.totalUniqueWords} (${((stats.coveredCount / stats.totalUniqueWords) * 100).toFixed(1)}%)`
      );
      console.log(
        `  英英释义: ${stats.withEnglishDefCount} | 双语例句: ${stats.withExamplesCount} | 高频搭配: ${stats.withPhrasesCount} | 同近义词: ${stats.withSynonymsCount} | Oxford 3000: ${stats.oxford3000Count}`
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
