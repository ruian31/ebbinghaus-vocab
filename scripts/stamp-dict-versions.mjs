import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildPlacementBank } from './build-placement-bank.mjs';
import { buildSearchIndex } from './build-search-index.mjs';
import { buildWordRootsBank } from './build-word-roots-bank.mjs';

const DICTS_DIR = path.resolve(process.cwd(), 'public/dicts');

export function computeContentVersion(content) {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
}

/**
 * 为 public/dicts/index.json 中每本词书写入基于文件内容计算的 12 位 SHA-256 版本签名，
 * 供原生 App 端进行词库云端热更比对。
 */
export async function stampDictVersions(dictsDir = DICTS_DIR) {
  const indexPath = path.join(dictsDir, 'index.json');
  const raw = await fs.readFile(indexPath, 'utf8');
  const catalog = JSON.parse(raw);

  if (!Array.isArray(catalog)) {
    throw new Error('public/dicts/index.json 格式无效：根节点必须是数组');
  }

  let updated = 0;
  const nextCatalog = [];

  for (const item of catalog) {
    const fileName = path.basename(String(item.file || ''));
    if (!fileName) {
      nextCatalog.push(item);
      continue;
    }
    const dictPath = path.join(dictsDir, fileName);
    const content = await fs.readFile(dictPath, 'utf8');
    const version = computeContentVersion(content);
    if (item.version !== version) {
      updated++;
    }
    nextCatalog.push({
      ...item,
      version,
    });
  }

  await fs.writeFile(indexPath, `${JSON.stringify(nextCatalog, null, 2)}\n`, 'utf8');
  const placement = await buildPlacementBank(dictsDir);
  const searchIndex = await buildSearchIndex(dictsDir);
  const wordRootsBank = await buildWordRootsBank(dictsDir);
  return { total: nextCatalog.length, updated, placement, searchIndex, wordRootsBank };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  stampDictVersions()
    .then(({ total, updated, placement, searchIndex, wordRootsBank }) => {
      console.log(
        `✓ 已为 ${total} 本词书写入版本签名（本次变更 ${updated} 项）-> public/dicts/index.json`
      );
      if (placement) {
        console.log(
          `✓ 已同步更新选书测验题库（${placement.totalItems} 词，${placement.bookCount} 本画像，v:${placement.version}）-> public/dicts/placement-bank.json`
        );
      }
      if (searchIndex) {
        console.log(
          `✓ 已同步更新跨书查词索引（${searchIndex.bookCount} 本词书，去重 ${searchIndex.uniqueWords} 词，${searchIndex.sizeKb} KB，v:${searchIndex.version}）-> public/dicts/search-index.json`
        );
      }
      if (wordRootsBank) {
        console.log(
          `✓ 已同步更新离线词根词缀包（覆盖 ${wordRootsBank.stats.coveredCount}/${wordRootsBank.stats.totalUniqueWords} 词，${wordRootsBank.sizeKb} KB，v:${wordRootsBank.version}）-> public/dicts/word-roots-bank.json`
        );
      }
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
