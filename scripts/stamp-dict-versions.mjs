import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildPlacementBank } from './build-placement-bank.mjs';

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
  return { total: nextCatalog.length, updated, placement };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  stampDictVersions()
    .then(({ total, updated, placement }) => {
      console.log(
        `✓ 已为 ${total} 本词书写入版本签名（本次变更 ${updated} 项）-> public/dicts/index.json`
      );
      if (placement) {
        console.log(
          `✓ 已同步更新选书测验题库（${placement.totalItems} 词，${placement.bookCount} 本画像，v:${placement.version}）-> public/dicts/placement-bank.json`
        );
      }
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
