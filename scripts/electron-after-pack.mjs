import fs from 'node:fs/promises';
import path from 'node:path';

const KEEP_LOCALES = new Set([
  'zh-CN.pak',
  'zh-TW.pak',
  'en-US.pak',
  'en-GB.pak',
]);

/**
 * electron-builder afterPack 钩子：
 * 移除 Chromium 冗余语言包，仅保留中英文，减少安装包体积约 25-30MB（解压后）
 */
export default async function pruneLocales(context) {
  const localesDir = path.join(context.appOutDir, 'locales');
  try {
    const entries = await fs.readdir(localesDir);
    const removals = entries
      .filter((name) => name.endsWith('.pak') && !KEEP_LOCALES.has(name))
      .map((name) => fs.unlink(path.join(localesDir, name)));
    await Promise.all(removals);
    console.log(
      `[electron-after-pack] Pruned ${removals.length} unused Chromium locales (kept ${KEEP_LOCALES.size})`
    );
  } catch {
    // 某些平台无独立 locales 目录时安全忽略
  }
}
