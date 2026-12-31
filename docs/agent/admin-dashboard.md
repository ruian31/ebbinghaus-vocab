# 后台管理系统（`/admin`）架构与上线指南

> 适用任务：维护 `/admin` 后台管理页面、`/api/admin/*` Worker BFF 接口、Supabase 统计摘要表/触发器与管理员鉴权配置。

---

## 关键文件

- `admin.html` & `src/admin/`：独立 Web 入口（不加载主站 Liquid Glass WebGL 引擎、Dexie 与 Service Worker；Android/Electron 打包时通过 `EBBINGHAUS_EXCLUDE_ADMIN=1` 彻底排除）
- `worker/admin-api.mjs`：Cloudflare Worker 与 Vite 开发服务器复用的后台 BFF 处理器，统一负责 JWT 验签、白名单鉴权、RPC 聚合查询、账号运维与审计日志写入
- `worker/ai-proxy.mjs`：路由挂载 `/api/admin/*` 及 `/admin` -> `/admin.html`（附加 `Cache-Control: no-store` 与 `X-Robots-Tag: noindex, nofollow`）
- `supabase/admin_dashboard.sql`：Supabase 统计摘要表、按日活跃表、口令同步聚合表、审计日志表、容错触发器、历史数据回填函数与 `service_role` 专用 RPC
- `src/lib/__tests__/adminApi.test.ts`：后台鉴权与 API 单元测试

---

## 核心安全与隐私边界

1. **客户端零侵入**：不增加前端埋点或额外同步字段，所有统计由 Postgres 触发器在 `ebbinghaus_user_sync` / `ebbinghaus_sync` 写入时自动抽取摘要；触发器自带 `EXCEPTION` 兜底，绝不阻塞正常用户同步。
2. **最小权限与密钥隔离**：
   - `SUPABASE_SERVICE_ROLE_KEY` **严禁**添加 `VITE_` 前缀，仅存于 Cloudflare Worker Secrets（本地开发存于 `.env.local`，不入库）。
   - 所有后台专用表与 RPC 均回收 `anon` / `authenticated` 权限，仅 `service_role` 可读写调用。
3. **管理员鉴权（三选一命中即放行）**：
   - Worker Secret `ADMIN_USER_IDS`（逗号分隔的 Supabase Auth UUID）
   - Worker Secret `ADMIN_USERNAMES`（逗号分隔的纯用户名或邮箱，纯用户名自动匹配 `@user.ebbinghaus.app`）
   - Supabase Auth 服务端字段 `app_metadata.role = 'admin'`
4. **隐私友好与审计**：
   - 单用户详情仅展示汇总指标、词书、词汇量测评与近 30 天复习计数，不平铺私密词条；
   - 口令同步空间（`ebbinghaus_sync`）仅展示全站聚合指标，不暴露哈希或明细；
   - 重置密码、封禁/解封、导出云端快照 JSON、手动校准摘要均写入 `admin_audit_logs`（重置密码绝不记录密码明文），且禁止对当前登录管理员自身执行重置密码或封禁。

---

## 上线与本地联调步骤

### 1. 在 Supabase 执行数据库迁移

打开 Supabase Dashboard → **SQL Editor**，粘贴并运行 [`supabase/admin_dashboard.sql`](../../supabase/admin_dashboard.sql)。
脚本末尾会自动执行 `select public.admin_backfill_sync_summaries();`，将存量用户的同步数据回填到摘要表。

### 2. 配置本地开发环境变量（`.env.local`）

在本地 `.env.local` 追加以下**无 `VITE_` 前缀**的服务端变量（仅 Vite 本地开发中间件读取，不会打入浏览器代码）：

```bash
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
ADMIN_USERNAMES=你的管理员用户名
# 可选：ADMIN_USER_IDS=你的-supabase-user-uuid
```

运行 `npm run dev` 后访问 `http://localhost:5173/admin` 即可使用管理员用户名登录联调。

### 3. 配置 Cloudflare Workers 线上 Secrets 并部署

项目使用 `cf` CLI，可通过命令行（或在 Cloudflare Dashboard → Workers & Pages → `app` → Settings → Variables and Secrets）配置以下 Secret：

```bash
npx cf workers secrets update SUPABASE_URL --worker app --type secret_text --text "https://your-project-ref.supabase.co"
npx cf workers secrets update SUPABASE_SERVICE_ROLE_KEY --worker app --type secret_text --text "你的_service_role_或_sb_secret_key"
npx cf workers secrets update ADMIN_USERNAMES --worker app --type secret_text --text "你的管理员用户名"
# 可选：npx cf workers secrets update ADMIN_USER_IDS --worker app --type secret_text --text "你的-supabase-user-uuid"

npm run deploy
```

> `SUPABASE_SERVICE_ROLE_KEY` 同时兼容旧版 JWT `service_role`（`eyJ...`）与新版 `sb_secret_...` 密钥。

部署完成后访问 `https://<你的域名>/admin`。

---

## 改动自检

```bash
npx vitest run src/lib/__tests__/adminApi.test.ts
npm run build
EBBINGHAUS_EXCLUDE_ADMIN=1 npm run build
```
