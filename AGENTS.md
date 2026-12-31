# AGENTS.md — ebbinghaus-vocab

跨端艾宾浩斯背单词应用（Web PWA + Electron 桌面端 + Capacitor Android + Cloudflare Workers）。
技术栈：React 19、TypeScript 5.8（strict）、Vite 6、Tailwind CSS v4、Dexie v4 (IndexedDB)、Supabase、Motion、Vitest。

> **渐进式披露原则**：本文件仅保留全局必读信息。进入具体模块修改前，**先按下方索引读取对应的 `docs/agent/*.md`**，不要一次性通读无关文档。

---

## 常用命令

```bash
npm run dev              # 启动本地开发服务器 (0.0.0.0:5173)
npm run build            # TypeScript 类型检查 + Vite 生产构建 (tsc -b && vite build)
npm test                 # 运行全部 Vitest 单元测试 (vitest run)
npm run test:watch       # 监听模式运行测试
npm run deploy           # 构建并部署到 Cloudflare Workers (cf deploy ./dist)

# 词库管道（变更 public/dicts 后务必更新版本签名）
npm run dicts:sync       # 从开源仓库拉取并生成静态词库 JSON
npm run dicts:enrich     # 补充多版本助记、同根词与双语例句（自动重算版本签名）
npm run dicts:stamp      # 为 public/dicts/index.json 重新写入 12 位 SHA-256 version

# Android 原生构建与真机热重载（需本地 Android SDK + JDK 17+，优先 JDK 21）
npm run android:dev      # USB + adb reverse 真机热重载（自动复用已装调试壳，改代码即刻刷新）
npm run android:dev:lan  # 局域网 Wi-Fi 无线热重载
npm run android:sync     # npm run build && npx cap sync android
npm run android:apk      # 构建 Debug APK（支持 --release / --skip-sync）
npm run android:install  # 构建并通过 adb 安装启动离线包到真机

# Electron 桌面端开发与打包
npm run desktop:dev      # 启动 Vite + Electron 热重载调试窗口
npm run desktop:deb      # 构建前端并打包 Ubuntu/Debian .deb 安装包（输出到 release/）
npm run desktop:win      # 在 Windows 环境打包 NSIS .exe 安装包（CI 通过 .github/workflows/release-windows.yml 自动构建）
```

---

## 目录速览

```text
src/
├── App.tsx / main.tsx       # 启动编排、启动屏/玻璃就绪、SW 平台隔离
├── types/vocab.ts           # 全局核心类型定义（WordItem / ReviewLog / UserSettings / SyncPayload）
├── pages/                   # 4 个主页面：StudyPage / VocabPage / StatsPage / SettingsPage
├── hooks/                   # 按子域组织的 React hooks（study/ vocab/ account/ ui/ platform/）
├── lib/                     # 按领域子目录组织的纯逻辑与桥接层 + 测试 (__tests__/)
│   ├── ai/                  # 多平台 AI 网关、模型列表、助记/词根生成与加密配置
│   ├── learning/            # 艾宾浩斯算法、助记、拼写、复盘、易忘词、统计与记忆曲线
│   ├── dicts/               # 词书加载/热更、跨书查词、批量导入与词根解析
│   ├── placement/           # 词汇量分级测验算法与题库加载
│   ├── storage/             # Dexie IndexedDB、云同步、Supabase 客户端、演示与重置守卫
│   ├── platform/            # 原生桥接、跨端发音/音效、本地提醒与安装引导
│   ├── poster/              # 打卡海报 Canvas 绘制、分享与二维码矩阵
│   └── ui/                  # 路由、返回栈、快捷键、动效、弹窗原点、液态玻璃与主题过渡
├── data/seedWords.ts        # 内置入门词书 starter-core（36 词）
└── components/
    ├── study/ vocab/ stats/ settings/ layout/ ui/   # 按业务域分组的组件
    └── liquid-glass/        # 独立引入的 WebGL2 液态玻璃 UI 引擎（视作 vendored 目录）
public/dicts/                # 静态词书 JSON + index.json（保持平铺，供 PWA 与热更消费）
scripts/                     # 词库同步/增强/打标脚本 + Android / Electron 构建脚本
electron/                    # Electron 桌面端主进程、托盘、预加载与本地 app:// 协议服务
android/                     # Capacitor Android 工程
```

---

## 按需查阅索引（Progressive Disclosure）

根据任务涉及的领域，只读取对应子文档：

| 任务领域 | 必读文档 | 覆盖范围 |
|---|---|---|
| 学习算法、会话队列、本地数据库、助记与统计 | [`docs/agent/core-learning.md`](docs/agent/core-learning.md) | `lib/learning/`、`lib/storage/db.ts`、`lib/ai/`、`useStudySession.ts` |
| 云同步、账号认证、Supabase / Gist、环境变量 | [`docs/agent/sync-auth.md`](docs/agent/sync-auth.md) | `lib/storage/sync.ts`、`lib/storage/supabaseClient.ts`、`useSync.ts`、`useSupabaseAuth.ts` |
| UI 组件、液态玻璃引擎、路由、主题与快捷键 | [`docs/agent/ui-liquid-glass.md`](docs/agent/ui-liquid-glass.md) | `liquid-glass/`、`lib/ui/`、`AdaptiveModalSheet.tsx`、`App.tsx` |
| 静态词库、词书热更、离线缓存与 `scripts/dicts:*` | [`docs/agent/dicts-pipeline.md`](docs/agent/dicts-pipeline.md) | `lib/dicts/`、`public/dicts/`、`scripts/*dict*`、`public/_headers` |
| Capacitor 原生能力、提醒/发音、Android 与 CF 部署 | [`docs/agent/native-deploy.md`](docs/agent/native-deploy.md) | `lib/platform/`、`android-dev.mjs`、`android-build.mjs`、`cloudflare.config.ts` |
| 后台管理系统（`/admin`）、统计摘要表与管理员接口 | [`docs/agent/admin-dashboard.md`](docs/agent/admin-dashboard.md) | `src/admin/`、`worker/admin-api.mjs`、`supabase/admin_dashboard.sql` |

---

## 全局约定与红线

1. **验证基线**：改动 `src/` 代码后，至少执行 `npm test` 与 `npm run build` 确认通过；涉及核心纯函数逻辑应同步补充 `src/lib/__tests__/*.test.ts`。
2. **TypeScript 严格模式**：`tsconfig.json` 开启 `strict`、`noUnusedLocals`、`noUnusedParameters`，路径别名 `@/*` 指向 `src/*`。
3. **跨端兼容底线**：
   - Web 端保留 PWA Service Worker，Capacitor 原生端**严禁**注册 SW（见 `src/main.tsx` 与 `vite.config.ts` 的 `injectRegister: false`）。
   - 调用原生插件（StatusBar / Haptics / TTS / LocalNotifications）必须经由 `src/lib/platform/native.ts`、`speech.ts`、`reminders.ts` 提供 Web 降级。
4. **目录稳定边界**：
   - 不要擅自重组 `src/components/liquid-glass/` 内部结构（按 vendored 引擎对待）。
   - 不要把 `public/dicts/` 拆成子目录（直接耦合 `index.json` 与 Workbox `/dicts/` 缓存规则）。
5. **模块化治理与代码整洁红线（按职责演进，不机械拆分）**：
   - **复用优先、严禁复制相似文件**：新建组件、Hook 或工具模块前，必须先检索仓库是否存在相似实现。面对**桌面端 Modal vs 移动端 Sheet**、相似弹窗、同类请求/数据加载逻辑时，**必须抽取共享的核心内容组件、状态 Hook 或底层函数**，差异部分仅保留薄壳封装（或统一为单一响应式容器），严禁整份拷贝出两个极度相似的文件。
   - **按职责边界拆合（不按行数硬切）**：是否拆分只看**职责是否独立或混杂**，不设固定行数门槛。若一个文件即使较长（如上千行）但本身是单一、高度内聚的独立模块，保持完整即可，严禁为了压行数机械切碎；反之，向已有页面或组件新增**独立功能**（如新弹窗/抽屉、新设置区块、独立子流程、独立状态机、纯算法或外部请求）时，**必须新建独立模块再由宿主文件组合调用**，不要把不同职责的实现细节原地堆进同一个文件。
   - **单目录防平铺堆积**：当业务/工具目录（如 `src/lib/`、`src/hooks/`、`src/components/<domain>/`、`scripts/`）平铺文件达到 ~10–12 个且已分化出清晰业务子域时，**不要继续往根目录平铺新增同主题文件**；优先放入已有子目录，或按子域建目录归类（`public/dicts/` 与 `src/components/liquid-glass/` 按上条边界保持不变）。
   - **改前自检与演进节奏**：新增功能（非小修 bug）动手编码前，先确认：① 有无现成模块可复用或抽公共层；② 新文件应归属哪个子目录；③ 是否应独立成模块再接入宿主文件。平时遵循“触及即评估、渐进式演进”，不擅自大改与当前任务无关的存量结构；涉及批量目录迁移或跨文件 import 重构时，先列方案确认再执行，并同步更新 `AGENTS.md` 与 `docs/agent/` 索引。
6. **敏感信息保护**：`.env.local` 不入库；切勿将个人同步口令（`VITE_SUPABASE_PROFILE_ID`）或 Gist Token 写入公开构建产物或源码。
7. **语言习惯**：用户面向的文案、注释与业务说明默认使用简体中文；代码标识符与类型名使用英文。
