# 云同步、账号认证与环境变量

> 适用任务：修改 Supabase 登录/注册、口令同步、GitHub Gist 同步、冲突合并策略、重置水位线、或同步设置页交互。

---

## 关键文件

- `src/lib/storage/sync.ts`：瘦身过滤、LWW 合并、Supabase（账号 / 防枚举 RPC）与 Gist 双向同步、`SUPABASE_SETUP_SQL`
- `src/lib/storage/supabaseClient.ts`：SupabaseClient 单例缓存、纯用户名与内部邮箱互转
- `src/hooks/account/useSync.ts`：自动防抖同步、切后台/完成会话同步、词书状态对齐
- `src/hooks/account/useSupabaseAuth.ts`：用户名+密码登录/注册/退出状态管理
- `src/components/settings/`：`AccountAuthPanel.tsx`、`SyncSettingsCard.tsx`、`SyncServiceModal.tsx`、`PassphraseSyncModal.tsx`
- `src/lib/__tests__/`：`sync.test.ts`、`supabaseClient.test.ts`
- `.env.example`：线上构建环境变量模板

---

## 同步模式与认证架构

`UserSettings.syncProvider` 支持 `'none' | 'supabase' | 'gist'`；在 `'supabase'` 下分两种认证模式（`supabaseAuthMode`）：

1. **用户名登录模式（`account`，默认）**：
   - 前端只向用户展示纯用户名（`2~32` 位 `a-zA-Z0-9_-`，也兼容直接输入邮箱）。
   - `supabaseClient.ts` 内部将纯用户名映射为 `<username>@user.ebbinghaus.app`（`USERNAME_EMAIL_DOMAIN`）对接 Supabase Auth，展示时再用 `authEmailToDisplayName()` 还原。
   - 数据读写表 `public.ebbinghaus_user_sync`，受 RLS 保护（`auth.uid() = user_id`），单条 `payload` 限制 `<= 5MB`。
   - `getSupabaseClient(url, key)` 按 `url::key` 缓存单例，避免重复实例化 `GoTrueClient`。
2. **防枚举口令模式（`passphrase`，免注册）**：
   - 要求口令长度 `>= MIN_SYNC_KEY_LENGTH`（12 位）。
   - 前端**不直接查询** `public.ebbinghaus_sync`，必须调用 `SECURITY DEFINER` RPC：`ebbinghaus_pull_sync(p_sync_key)` 与 `ebbinghaus_push_sync(p_sync_key, p_payload)`，服务端对口令做 SHA-256 哈希后精确匹配，杜绝枚举他人数据。
   - **请求头兼容（`buildSupabaseHeaders`）**：新版 `sb_publishable_...` key 不是 JWT，**不能**放进 `Authorization: Bearer`；仅当 key 为三段式 JWT（旧版 anon key `eyJ...`）时才附带 `Authorization`。
3. **GitHub Gist 模式（`gist`）**：
   - 读写 `ebbinghaus-vocab-sync.json`，仅在开发者模式或高级设置下使用。

---

## 数据合并与防覆盖不变量

1. **瘦身上传（`extractSyncableWords`）**：
   - 仅上传已学/复习过、处于 `inSessionRetry`、已删除墓碑、或非静态词书来源（`!id.startsWith('dict-')`）的词条，避免反复上传数千个未碰过的新词。
2. **单词级 LWW（`mergeSyncData`）**：
   - 按 `id` 对比 `updatedAt`，较新者胜出（含 `deleted: true` 墓碑）；双方 `bookIds` 取并集，防止多端装书互相覆盖。
   - `reviewLogs` 按 `id` 去重合并，撤销后的 `deleted: true` 墓碑必须保留。
3. **重置水位线（`progressResetAt`）**：
   - 取双端最大 `effectiveResetAt`，丢弃 `reviewedAt <= effectiveResetAt` 的旧日志，并把 `progressTime <= effectiveResetAt` 的单词进度复位（保留词条内容与助记）。
4. **词书状态 LWW（`mergeBookState`）**：
   - 基于 `bookStateUpdatedAt` 决定哪一端的 `installedBookIds` 与 `activeBookId` 胜出，从而支持跨端同步“卸载词书”。
   - 合并后若发现远端启用了本机尚未安装的词书，由 `dictLoader.ts` 的 `reconcileRemovedBooksAndFindMissing` / `downloadMissingSyncedBooks` 补齐。
5. **事务级写回（`mergeAndCommitSyncedData` in `src/lib/storage/db.ts`）**：
   - 网络请求返回时**不能直接覆写 IndexedDB**，必须在 Dexie 事务内重新读取当前最新本地数据再做一次 `mergeSyncData`，防止请求飞行期间用户刚点的评分丢失。
6. **账号边界与退出清场（`sync_owner_key_v1` / `resolveAccountSyncStrategy` / `clearLocalUserDataOnSignOut`）**：
   - **游客试背 → 注册新号 / 首次登录空账号**：通过 `hasRemoteAccountData` 判定远端无真实数据且本地无主（`sync_owner_key_v1 === null`）时，自动认领并上传本地游客进度（`claim-local`）。
   - **退出登录**：先执行退出前保底同步（`flushBeforeSignOut`；若离线/失败且本地存在未上传变更，则阻止退出并提示用户，防止丢进度）；同步完成后清除会话并调用 `clearLocalUserDataOnSignOut()` 清空本机进度、日志、测验报告、AI 词根缓存与账号归属标记，同时保留 `db.dictCache` 静态词书包缓存与设备偏好设置。
   - **登录已有数据的老账号**：当本地归属不是该账号（且非旧版已登录用户冷启动迁移）时，采用 `replace-from-remote` 只拉取不回写，通过 `replaceLocalWithSyncedData` 原子替换本地状态并自动补齐远端已选词书，彻底杜绝跨账号串账。
   - **同一账号多端同步**：`sync_owner_key_v1 === account:<userId>` 时继续走原有双向 LWW 合并（`merge`）。

---

## 环境变量与安全红线

- 公开前端构建仅可预填：
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY`（兼容回退 `VITE_SUPABASE_ANON_KEY`）
  - 可选 `VITE_SUPABASE_TABLE`（默认 `ebbinghaus_sync`）
- **严禁**把个人口令 `VITE_SUPABASE_PROFILE_ID`、GitHub Token 或 Service Role Key 写入仓库或线上构建环境变量。
- 修改同步表结构或 RPC 逻辑时，需同步更新 `src/lib/storage/sync.ts` 中的 `SUPABASE_SETUP_SQL`。

---

## 改动自检

```bash
npx vitest run src/lib/__tests__/sync.test.ts src/lib/__tests__/supabaseClient.test.ts
```
