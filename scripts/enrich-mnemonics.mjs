import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { stampDictVersions } from './stamp-dict-versions.mjs';

const execFileAsync = promisify(execFile);

const KAJWEB_BASE = 'https://raw.githubusercontent.com/kajweb/dict/master';
const DICTS_DIR = path.resolve(process.cwd(), 'public/dicts');

/**
 * 从开源仓库 kajweb/dict（有道/新东方词库）拉取全阶段词书压缩包：
 * 1) 收集同一单词在不同词书中的所有不同版本助记 (remMethod)
 * 2) 补充同根派生词串记 (relWord) 与高频短语搭配 (phrase) 作为多角度候选助记
 * 3) 提取双语例句 (sentence)
 */
const SOURCE_ZIPS = [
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
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForDedup(str) {
  return str
    .toLowerCase()
    .replace(/[\s，,。；;：:！!？?（）()【】\[\]→\-·]/g, '');
}

function extractRelWordMnemonic(c, headLower) {
  const rels = c?.relWord?.rels;
  if (!Array.isArray(rels)) return '';
  const items = [];
  for (const group of rels) {
    const pos = cleanText(group?.pos);
    if (!Array.isArray(group?.words)) continue;
    for (const w of group.words) {
      const hwd = cleanText(w?.hwd);
      const tran = cleanText(w?.tran).split(/[；;，,]/)[0];
      if (!hwd || hwd.toLowerCase() === headLower || !tran) continue;
      items.push(`${hwd}(${pos ? `${pos}. ` : ''}${tran})`);
      if (items.length >= 3) break;
    }
    if (items.length >= 3) break;
  }
  return items.length > 0 ? `同根词：${items.join(' · ')}` : '';
}

function extractPhraseMnemonic(c) {
  const phrases = c?.phrase?.phrases;
  if (!Array.isArray(phrases)) return '';
  const items = [];
  for (const p of phrases) {
    const en = cleanText(p?.pContent);
    const cn = cleanText(p?.pCn).split(/[；;]/)[0];
    if (!en || !cn) continue;
    items.push(`${en} (${cn})`);
    if (items.length >= 2) break;
  }
  return items.length > 0 ? `高频搭配：${items.join(' · ')}` : '';
}

async function unzipToText(zipPath) {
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

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kajweb-multi-'));
  // lowerWord -> { rems: string[], rel?: string, phrase?: string, e?: string, ec?: string }
  const enrichMap = new Map();

  console.log(`正在从 kajweb/dict 拉取 ${SOURCE_ZIPS.length} 本富媒体词书收集多条候选助记与例句...`);

  try {
    for (const rel of SOURCE_ZIPS) {
      const url = `${KAJWEB_BASE}/${rel}`;
      const zipFile = path.join(tmpDir, path.basename(rel));
      try {
        const res = await fetch(url);
        if (!res.ok) {
          console.warn(`⚠️ 跳过 ${rel}: HTTP ${res.status}`);
          continue;
        }
        const buf = Buffer.from(await res.arrayBuffer());
        await fs.writeFile(zipFile, buf);
        const text = await unzipToText(zipFile);

        let newRems = 0;
        const lines = text.split(/\r?\n/);

        for (const line of lines) {
          if (!line.trim()) continue;
          let obj;
          try {
            obj = JSON.parse(line);
          } catch {
            continue;
          }

          const head = cleanText(obj.headWord || obj?.content?.word?.wordHead);
          if (!head) continue;
          const key = head.toLowerCase();
          const c = obj?.content?.word?.content;
          if (!c) continue;

          const record = enrichMap.get(key) || { rems: [] };

          // 1. 收集所有不同版本的 remMethod 助记（最多保留 3 条不同记忆法）
          const rem = cleanText(c?.remMethod?.val);
          if (rem && record.rems.length < 3) {
            const norm = normalizeForDedup(rem);
            const dup = record.rems.some((existing) => {
              const eNorm = normalizeForDedup(existing);
              return eNorm === norm || eNorm.includes(norm) || norm.includes(eNorm);
            });
            if (!dup) {
              record.rems.push(rem);
              newRems++;
            }
          }

          // 2. 提取同根词串记
          if (!record.rel) {
            const relStr = extractRelWordMnemonic(c, key);
            if (relStr) record.rel = relStr;
          }

          // 3. 提取高频搭配
          if (!record.phrase) {
            const phrStr = extractPhraseMnemonic(c);
            if (phrStr) record.phrase = phrStr;
          }

          // 4. 提取双语例句
          if (!record.e) {
            const firstSent = Array.isArray(c?.sentence?.sentences)
              ? c.sentence.sentences[0]
              : null;
            const sentEn = cleanText(firstSent?.sContent);
            const sentCn = cleanText(firstSent?.sCn);
            if (sentEn) {
              record.e = sentEn;
              if (sentCn) record.ec = sentCn;
            }
          }

          enrichMap.set(key, record);
        }

        console.log(`✓ ${path.basename(rel)}: +${newRems} 条新版本助记（累计 ${enrichMap.size} 词）`);
      } catch (err) {
        console.warn(`⚠️ 处理 ${rel} 失败: ${err.message}`);
      }
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  console.log(`\n开始生成多候选助记并写入 public/dicts/*.json...`);
  const files = (await fs.readdir(DICTS_DIR)).filter(
    (f) => f.endsWith('.json') && f !== 'index.json'
  );

  let totalWords = 0;
  let wordsWithAny = 0;
  let wordsWithMulti = 0;

  for (const file of files) {
    const fullPath = path.join(DICTS_DIR, file);
    const list = JSON.parse(await fs.readFile(fullPath, 'utf8'));
    let multiCount = 0;
    let anyCount = 0;

    for (const entry of list) {
      totalWords++;
      const key = String(entry.w || '').trim().toLowerCase();
      const extra = enrichMap.get(key);
      // 清理旧单条字段 r，统一升级为 rs 数组
      delete entry.r;

      if (extra) {
        const candidates = [...extra.rems];
        if (extra.rel) candidates.push(extra.rel);
        if (extra.phrase && candidates.length < 4) candidates.push(extra.phrase);

        if (candidates.length > 0) {
          entry.rs = candidates;
          anyCount++;
          wordsWithAny++;
          if (candidates.length >= 2) {
            multiCount++;
            wordsWithMulti++;
          }
        }
        if (extra.e) {
          entry.e = extra.e;
          if (extra.ec) entry.ec = extra.ec;
        }
      }
    }

    await fs.writeFile(fullPath, JSON.stringify(list), 'utf8');
    const anyPct = list.length ? Math.round((anyCount / list.length) * 100) : 0;
    const multiPct = list.length ? Math.round((multiCount / list.length) * 100) : 0;
    console.log(
      `  ${file.padEnd(24)} -> 有助记 ${anyPct}% | 多条可选 ${multiPct}% (${multiCount}/${list.length})`
    );
  }

  await stampDictVersions(DICTS_DIR);

  console.log(
    `\n全部完成：共 ${totalWords} 词条，有助记 ${wordsWithAny} 条，其中 ${wordsWithMulti} 条拥有 2~4 条候选助记！`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
