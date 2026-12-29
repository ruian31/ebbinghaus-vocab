# 核心学习引擎、会话状态与本地存储

> 适用任务：修改艾宾浩斯复习算法、今日学习队列、加练/提前复习、撤销评分、IndexedDB Schema、助记管理、遗忘曲线统计或词库导入。

---

## 关键文件

- `src/types/vocab.ts`：核心数据模型 `WordItem`、`ReviewLog`、`UserSettings`、`SyncPayload`
- `src/lib/learning/ebbinghaus.ts`：学习日对齐、复习调度、保持率公式、队列构建与恢复（纯函数）
- `src/lib/storage/db.ts`：Dexie v4 (`EbbinghausVocabDB`) Schema、初始化、设置读写、事务级合并与重置
- `src/hooks/study/useStudySession.ts`：背词主状态机（队列、评分动画上下文、加练持久化、撤销栈）
- `src/lib/learning/mnemonics.ts`：多候选助记的合并、切换、追加、批量追加与编辑
- `src/lib/ai/`（`config.ts` / `client.ts` / `models.ts` / `mnemonic.ts` / `wordRoot.ts` / `crypto.ts`）：多平台 AI 网关、模型拉取缓存、助记/词根生成与 AES-256-GCM 端到端加密配置同步
- `src/lib/learning/stats.ts`：未来复习预测、热力图与记忆保持率聚合
- `src/lib/learning/dailyReview.ts`：按学习日聚合背词清单、新学/复习/忘过归类与筛选
- `src/lib/learning/lapsedWords.ts`：易忘词汇总、时间窗筛选、综合顽固度排序与相对时间格式化
- `src/lib/dicts/importParser.ts`：外部文本/CSV/JSON 单词批量导入解析
- `src/lib/__tests__/`：`ebbinghaus.test.ts`、`mnemonics.test.ts`、`stats.test.ts`、`dailyReview.test.ts`、`lapsedWords.test.ts`

---

## 艾宾浩斯调度与学习日规则（`src/lib/learning/ebbinghaus.ts`）

1. **学习日分界（`STUDY_DAY_CUTOFF_HOUR = 4`）**：
   - 本地时间 `00:00–03:59` 归属前一个学习日（`getStudyDayStart`），跨学习日的复习时间统一对齐到目标日 `04:00`（`computeNextReviewAt`），避免“昨晚 22:00 背的词今天上午还不能复习”。
   - 落在同一学习日内的短间隔（如上午背的 12h 词）保留真实时间戳。
2. **三套跨天间隔预设（`INTERVAL_PRESETS`）**：
   - `standard`：`[12, 24, 48, 96, 168, 360, 720]` 小时
   - `relaxed`：`[24, 48, 120, 240, 504, 1080]` 小时
   - `intensive`：`[6, 12, 24, 48, 72, 120, 240, 480]` 小时
3. **会话内短期巩固（代替传统 5m/30m 节点）**：
   - 评分 `1`（忘记）需在当前会话再连续答对 `FORGOT_RETRY_STEPS = 3` 次；评分 `2`（模糊）需 `FUZZY_RETRY_STEPS = 2` 次。
   - 状态持久化在 `WordItem.inSessionRetry`、`retryRemaining`、`retryTarget`，中途退出下次优先出现。
4. **每日配额与新词保护**：
   - `dailyLimit` 默认 `60`（范围 `10..300`），到期旧词优先，新词上限按 `DAILY_NEW_WORD_RATIO = 1 / 3` 计算（`getDailyNewWordCap`），防止首日涌入过多新词导致次日爆仓。
5. **记忆保持率模型**：
   - `estimateRetention` 使用 `R = e^(-t / S)`（`stabilityHours`），供统计页遗忘曲线与提前复习排序使用。

---

## 本地数据库与事务边界（`src/lib/storage/db.ts`）

- 数据库名 `EbbinghausVocabDB`（当前 **version 2**）：
  - `words`: `'id, word, status, nextReviewAt, updatedAt'`
  - `reviewLogs`: `'id, wordId, reviewedAt, dateKey'`
  - `meta`: `'key'`（存放 `user_settings`、`db_seeded_v1`、`onboarding_status_v1`、`demo_mode_v1`、`remote_dict_catalog_v1`、`materialized_books_v1` 等）
  - `dictCache`: `'bookId, updatedAt'`（缓存静态/远端词书的紧凑词条）
- **升级约束**：新增表或索引时必须递增 Dexie `this.version(N)`，**不要修改**既有 `version(1)` / `version(2)` 定义。
- **变更通知**：写入用户数据后调用 `notifyLocalDataChanged({ immediate })`，驱动 `useSync` 防抖或即时上传。
- **设置兼容迁移**：`loadSettings()` 需保持对旧版 `dailyNewLimit` / `dailyReviewLimit`、`personal-default` 和缺省 `supabaseAuthMode` 的平滑迁移。
- **重置进度水位线**：`resetLearningProgress()` 会把所有词复位为 `new`、清空 `reviewLogs` 并写入 `progressResetAt = now`，确保跨端同步不会把重置前的旧日志复活。

---

## 学习会话与撤销机制（`src/hooks/study/useStudySession.ts`）

- 支持四种加练模式（`ExtraQueueMode`）：`'extra-new' | 'extra-due' | 'ahead' | 'lapsed'`，队列快照持久化在 `localStorage['ebbinghaus-extra-queue-v1']`，跨天或切书时由 `restorePersistedExtraQueue` / `reconcileActiveExtraQueue` 校验清理。
- **撤销栈**：最多保留 `MAX_UNDO_HISTORY = 20` 步；撤销时会恢复单词快照，并把对应 `ReviewLog` 标记为墓碑（`deleted: true`）而非直接物理抹掉，防止云同步把误评日志拉回。
- **跨词书共享进度**：同一单词在不同词书间通过 `WordItem.bookIds` 关联，修改词书过滤或删除词书时不要误删仍在其他词书中的单词进度。

---

## 改动自检

```bash
npx vitest run src/lib/__tests__/ebbinghaus.test.ts src/lib/__tests__/mnemonics.test.ts src/lib/__tests__/stats.test.ts src/lib/__tests__/dailyReview.test.ts src/lib/__tests__/lapsedWords.test.ts
```
