import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const DICTS_DIR = path.resolve(process.cwd(), 'public/dicts');
export const OUTPUT_FILENAME = 'search-index.json';

function computeVersion(content) {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
}

/**
 * 汇总 public/dicts/index.json 中的全部词书，生成轻量去重跨书查词索引：
 * - 单文件仅保留 [word, phonetic, pos, meaning, bookIndices]
 * - 支持全词书秒级搜索并展示单词所属的全部词书，无需逐本切换或提前下载全部词书
 */
export async function buildSearchIndex(dictsDir = DICTS_DIR) {
  const indexPath = path.join(dictsDir, 'index.json');
  const rawIndex = await fs.readFile(indexPath, 'utf8');
  const catalog = JSON.parse(rawIndex);

  if (!Array.isArray(catalog)) {
    throw new Error('public/dicts/index.json 格式无效：根节点必须是数组');
  }

  const books = [];
  const wordMap = new Map();
  let totalRawEntries = 0;

  for (let i = 0; i < catalog.length; i += 1) {
    const book = catalog[i];
    const bookId = String(book?.id || '').trim();
    const fileName = path.basename(String(book?.file || ''));
    if (!bookId || !fileName) continue;

    const bookIdx = books.length;
    books.push(bookId);

    const dictPath = path.join(dictsDir, fileName);
    let rawEntries;
    try {
      rawEntries = JSON.parse(await fs.readFile(dictPath, 'utf8'));
    } catch {
      continue;
    }
    if (!Array.isArray(rawEntries)) continue;

    for (const item of rawEntries) {
      const word = String(item?.w || '').trim();
      const meaning = String(item?.m || '').trim();
      if (!word || !meaning) continue;
      totalRawEntries += 1;

      const key = word.toLowerCase();
      const phonetic = String(item?.p || '').trim();
      const pos = String(item?.s || '').trim();

      const existing = wordMap.get(key);
      if (!existing) {
        wordMap.set(key, {
          w: word,
          p: phonetic,
          s: pos,
          m: meaning,
          b: [bookIdx],
        });
      } else {
        if (!existing.p && phonetic) existing.p = phonetic;
        if (!existing.s && pos) existing.s = pos;
        // 优先保留释义更充实的词条描述（避免过短截断）
        if (meaning.length > existing.m.length && existing.m.length < 18) {
          existing.m = meaning;
        }
        if (!existing.b.includes(bookIdx)) {
          existing.b.push(bookIdx);
        }
      }
    }
  }

  const entries = Array.from(wordMap.values())
    .sort((a, b) => a.w.toLowerCase().localeCompare(b.w.toLowerCase()))
    .map((rec) => [rec.w, rec.p, rec.s, rec.m, rec.b]);

  const payloadCore = JSON.stringify({ books, entries });
  const version = computeVersion(payloadCore);

  const output = {
    version,
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    stats: {
      bookCount: books.length,
      totalRawEntries,
      uniqueWords: entries.length,
    },
    books,
    entries,
  };

  const json = JSON.stringify(output);
  const outPath = path.join(dictsDir, OUTPUT_FILENAME);
  await fs.writeFile(outPath, json, 'utf8');

  return {
    outPath,
    version,
    bookCount: books.length,
    totalRawEntries,
    uniqueWords: entries.length,
    sizeKb: Math.round(Buffer.byteLength(json, 'utf8') / 1024),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildSearchIndex()
    .then((res) => {
      console.log(
        `✓ 已生成跨书查词索引（${res.bookCount} 本词书，去重 ${res.uniqueWords} 词，${res.sizeKb} KB，v:${res.version}）-> public/dicts/${OUTPUT_FILENAME}`
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
