# 静态词库、离线缓存与云端热更管道

> 适用任务：新增/修改词书、更新助记或例句、排查词书加载/安装/卸载、或调整原生 App 词库热更机制。

---

## 关键文件

- `public/dicts/index.json`：词书目录清单（含 `id`、`name`、`category`、`count`、`file`、`version`，以及人教版教材的可选分册/单元目录 `units`）
- `public/dicts/placement-bank.json`：选书水平测验轻量分级题库 + 全词书难度画像（由 `scripts/build-placement-bank.mjs` 自动生成，随 `dicts:stamp` 同步更新）
- `public/dicts/search-index.json`：全词书去重跨书查词索引（由 `scripts/build-search-index.mjs` 汇总全部词书生成 `[w, p, s, m, bookIndices]`，供 `src/lib/dicts/globalSearch.ts` 与 `wordLookup.ts` 消费，随 `dicts:stamp` 同步更新）
- `public/dicts/word-roots-bank.json`：去重离线词根词缀静态包（由 `scripts/build-word-roots-bank.mjs` 汇总词库公式与 `scripts/data/ai-word-roots.json` 预生成数据产出，随 `dicts:stamp` 同步更新）
- `public/dicts/*.json`：35 本静态词书文件（平铺命名，如 `cet4-core.json`、`pep-grade-1.json`）
- `public/_headers`：Cloudflare 静态资产响应头（为 `/dicts/*` 开启 CORS 与 `max-age=300, stale-while-revalidate=86400`）
- `src/data/seedWords.ts`：内置入门词书 `starter-core`（36 个高频词，随 JS 打包，不走 `/dicts/`）
- `src/lib/dicts/dictLoader.ts`：词库目录合并、云端热更拉取、按需安装/卸载、元数据与单元归属无损回填
- `src/lib/dicts/bookUnits.ts`：教材分册分组、单元范围格式化、学习范围指纹与 `unitIds` 读写工具
- `src/hooks/vocab/useDictCatalog.ts`：词书列表状态、按单元选学、热更检查与安装进度 Hook
- `scripts/sync-opensource-dicts.mjs`：从 `RealKai42/qwerty-learner` 拉取、合并上下册并生成词书 JSON
- `scripts/apply-book-units.mjs`：为 12 本人教版中小学教材词书写入精确的「分册 -> Unit」标签与目录（`npm run dicts:units`）
- `scripts/enrich-mnemonics.mjs`：从 `kajweb/dict` 补充多版本助记、同根词、短语与双语例句
- `scripts/stamp-dict-versions.mjs`：为 `public/dicts/index.json` 计算并写入 12 位 SHA-256 `version`
- `src/lib/__tests__/dictLoader.test.ts`：词库合并与加载单元测试

---

## 词书文件与数据格式

1. **保持 `public/dicts/` 平铺**：
   - `vite.config.ts` 中 Workbox 对 `/dicts/` 配置了 `CacheFirst` 运行时缓存（最多 60 条，90 天），且 `index.json` 与云端热更路径直接引用 `/dicts/<book>.json`。**不要把词书拆到子目录**。
2. **紧凑词条格式（`CompactDictEntryRecord` in `src/lib/storage/db.ts`）**：
   - `w`: 单词；`m`: 释义；`p`: 音标；`s`: 词性；`r`: 主助记；`rs`: 候选助记数组；`e`: 英文例句；`ec`: 中文例句；`u`: 教材所属单元 ID（可选，如 `b1-u1`）。
3. **IndexedDB 缓存与物化**：
   - 下载后的原始紧凑词条缓存在 Dexie `dictCache`（键 `bookId`），安装词书时物化到 `words` 表，词条 ID 带 `dict-` 前缀，并通过 `bookIds` 关联多本词书。
   - 已安装词书若远端有新版内容，`backfillBookMetadataInDB()` 会**无损回填**音标/助记/例句，不破坏用户已有的复习进度与自定义助记。

---

## 词库更新标准流程

手动或脚本修改 `public/dicts/*.json` 后，必须保证 `index.json` 的 `version` 与文件内容一致，否则原生 App 端热更比对不会触发：

```bash
# 1. 如需从上游同步或增删词书（在 scripts/sync-opensource-dicts.mjs 中维护 BOOK_SPECS）
npm run dicts:sync

# 2. 补充多角度助记与双语例句（脚本末尾会自动调用 stampDictVersions）
npm run dicts:enrich

# 3. 仅手动改了某个词书 JSON 时，单独重算全部版本签名
npm run dicts:stamp

# 4. 离线词根词缀静态包构建与 AI 批量预生成（支持 --dry-run / --book / --limit / 断点续传）
npm run dicts:roots
AI_ROOTS_API_KEY="sk-..." npm run dicts:roots:ai -- --book cet4-core --limit 100
```

---

## 原生 App 词库热更机制（`src/lib/dicts/dictLoader.ts`）

- **权威源解析（`resolveRemoteDictBaseUrl`）**：
  - 仅原生 App 端默认启用：优先读取 `VITE_DICT_REMOTE_BASE_URL`，未配置时默认指向 `https://app.ebbinghaus-vocab.workers.dev`。
  - Web 端默认返回空串，直接同源读取 `/dicts/*`，避免本地开发或自定义域名触发多余的跨域请求。
- **目录合并（`mergeDictCatalogs`）**：
  - 将 APK 内置 `index.json` 与远端 `index.json` 比对：远端新增词书标记 `remoteOnly: true`；版本或词数变更标记 `hasRemoteUpdate: true`。
  - 原生端通过 `CapacitorHttp` 拉取，避免 WebView 跨域/混合内容限制；网络异常时静默回退内置词库或 `dictCache`。

---

## 改动自检

```bash
npx vitest run src/lib/__tests__/dictLoader.test.ts
npm run build
```
