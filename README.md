# 艾宾浩斯背单词 (`ebbinghaus-vocab`)

一款**跨端、离线优先**的艾宾浩斯间隔重复背单词应用，支持 **Web PWA**、**Android 原生应用（Capacitor）** 与 **Cloudflare Workers** 一体化部署。

项目结合科学的艾宾浩斯复习调度、WebGL2 液态玻璃视觉引擎、35+ 开源精选词库、多平台 AI 助记生成与多端云同步，在桌面端和移动端均提供顺滑、专注的记忆体验。

![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Capacitor 9](https://img.shields.io/badge/Capacitor-9-119EFF?logo=capacitor&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-Deploy-F38020?logo=cloudflare&logoColor=white)

---

## 核心特性

### 1. 科学的艾宾浩斯记忆引擎
- **凌晨 04:00 学习日对齐**：将 `00:00–03:59` 归入前一个学习日，跨天复习时间统一对齐到目标日 `04:00`，避免深夜背词导致次日上午无法复习。
- **三套复习节奏预设**：
  - **标准（Standard）**：`12h / 24h / 2d / 4d / 7d / 15d / 30d`
  - **轻松（Relaxed）**：`24h / 2d / 5d / 10d / 21d / 45d`
  - **冲刺（Intensive）**：`6h / 12h / 24h / 2d / 3d / 5d / 10d / 20d`
- **会话内短期巩固**：评为「忘记」需在当前会话连续答对 3 次、「模糊」需连续答对 2 次，中途退出进度自动持久化，下次优先巩固。
- **新词比例保护与灵活加练**：每日任务到期旧词优先，新词上限受比例保护防止次日爆仓；支持**加练新词 / 加练到期 / 提前复习 / 易忘词专项** 4 种加练模式与最多 **20 步撤销栈**。

### 2. 海量词库、自定义导入与云端热更
- **内置 35 本静态词书 + 1 本入门词书**：覆盖小学、初中、高中、四六级、考研专四专八、雅思/托福/GRE/SAT、新概念/剑桥、牛津 3000 与编程商务英语，合计 **66,500+ 词条**。
- **跨词书共享进度**：同一单词在不同词书间自动关联，切换或卸载词书不会丢失已有记忆数据。
- **灵活导入**：支持从文本、CSV、JSON 批量导入个人生词本。
- **离线缓存与原生热更**：Web PWA 通过 Workbox 缓存词书，Android App 内置基础词库并支持联网比对 SHA-256 版本签名自动热更新、无损回填音标/助记/例句。

### 3. AI 多风格助记生成
- **多平台接入**：内置 DeepSeek、OpenAI、Google Gemini、Anthropic Claude、通义千问、智谱 GLM、Kimi (Moonshot)、硅基流动、OpenRouter，并支持任意 OpenAI 兼容中转站或本地 Ollama。
- **5 种助记风格自由组合**（单次最多任选 3 种）：词根词缀、谐音联想、拆词拼写、场景画面、形近对比。
- **隐私与跨域兼顾**：API Key 支持 **AES-256-GCM 端到端加密**后随云同步流转；部署于 Cloudflare Workers 时内置无状态 `/api/ai-proxy` 跨域转发（带 SSRF 防护，不记录 Key）。

### 4. 可视化学习统计
- **记忆保持率模型**：基于指数衰减公式 `R = e^(-t / S)` 绘制遗忘曲线与保持率分布。
- **多维复习洞察**：提供未来复习负荷预测、学习日历热力图、每日背词清单（按新学/复习/忘过归类）与易忘顽固词排行。

### 5. 离线优先与多端云同步
- **本地零延迟**：基于 Dexie v4（IndexedDB）存储全部词条、复习日志与词库缓存，断网亦可完整背词。
- **三种同步方案**：
  - **Supabase 账号登录（默认）**：纯用户名 + 密码认证，数据受 Postgres RLS 严格隔离。
  - **Supabase 防枚举口令同步（免注册）**：12 位以上专属口令经服务端 `SECURITY DEFINER` RPC + SHA-256 精确匹配。
  - **GitHub Gist 同步**：开发者/高级模式可选，直接读写个人私有 Gist。
- **防冲突合并**：采用瘦身上传、单词级 LWW（Last-Write-Wins）合并、撤销墓碑标记与重置水位线（`progressResetAt`），避免多端覆盖或误删日志复活。

### 6. 液态玻璃质感与全端原生体验
- **WebGL2 液态玻璃 UI**：支持流体折射质感，同时提供一键切换**轻量模式**，兼顾老旧设备续航与流畅度；支持亮色 / 暗色 / 跟随系统主题及首屏防白闪启动。
- **桌面端效率快捷键**：基于物理键位（`KeyboardEvent.code`）响应，内置「默认数字键」「右手盲打」「方向键」三套预设并支持全键自定义。
- **移动端深度打磨**：提供 4 种评分栏布局（4 键横排 / 2×2 网格 / 分层 / 滑块）与吸底开关；Android 原生端支持原生 TTS 发音、触觉反馈、状态栏适配、物理返回键分层拦截及 7 天滚动本地复习提醒。

---

## 内置词库一览

除随应用打包的入门词书 `starter-core`（36 个高频词）外，`public/dicts/` 共收录 **35 本**词书（合计 **66,588 词条**）：

| 分类 | 数量 | 包含词书 |
|---|---:|---|
| **小学英语** | 6 | 人教版新起点小学一至六年级 |
| **初中英语** | 4 | 人教版初一至初三同步词汇、中考核心大纲词 |
| **高中英语** | 5 | 人教版高一至高三必修/选修、高考真题高频核心、高考大纲 3500 词 |
| **大学四六级** | 4 | 四级精选核心、CET-4 完整词库、六级精选核心、CET-6 完整词库 |
| **考研 · 专四专八** | 3 | 考研英语核心词汇、TEM-4、TEM-8 |
| **出国留学** | 4 | 雅思（IELTS）、托福（TOEFL）、GRE 核心 3000 词、SAT 核心词汇 |
| **新概念 · 剑桥** | 6 | 新概念英语第一至四册、剑桥 KET、剑桥 PET |
| **实用 · 职场编程** | 3 | 牛津核心 3000 词、编程与计算机英语、BEC 商务英语中级 |

---

## 技术栈

| 领域 | 技术选型 |
|---|---|
| 前端框架 | React 19、TypeScript 5.8（Strict Mode）、Vite 6 |
| 样式与动效 | Tailwind CSS v4、Motion (Framer Motion v12)、自研 WebGL2 液态玻璃组件库、Lucide Icons |
| 本地存储与离线 | Dexie v4 (IndexedDB)、`vite-plugin-pwa` (Workbox) |
| 云同步与后端 | Supabase (`@supabase/supabase-js`)、GitHub Gist、Cloudflare Workers |
| 原生跨端 | Capacitor 9（Android：TTS、LocalNotifications、Haptics、StatusBar、SplashScreen） |
| 单元测试 | Vitest 3 |

---

## 快速开始

### 环境要求
- **Node.js** `>= 20`（推荐 LTS）与 `npm`
- 如需构建 Android APK：另需本地 **Android SDK** 与 **JDK 17+**（推荐 **JDK 21 LTS**）

### 本地开发

```bash
# 1. 克隆仓库
git clone https://github.com/ruian31/ebbinghaus-vocab.git
cd ebbinghaus-vocab

# 2. 安装依赖
npm install

# 3. （可选）配置环境变量，用于接入 Supabase 云同步或自定义词库热更源
cp .env.example .env.local

# 4. 启动本地开发服务器（默认监听 0.0.0.0:5173，同时挂载 /api/ai-proxy）
npm run dev
```

### 测试与构建

```bash
# 运行全部单元测试
npm test

# 监听模式运行测试
npm run test:watch

# TypeScript 类型检查 + 生产构建
npm run build

# 本地预览生产构建产物
npm run preview
```

---

## 环境变量说明

参考 [`.env.example`](.env.example)，本地开发可写入 `.env.local`（已被 `.gitignore` 忽略，请勿提交）：

```env
# Supabase 云同步配置（仅填项目 URL 与 Publishable Key）
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_publishable_key

# Android 原生端词库云端热更源（指向你部署的 Cloudflare Workers 域名）
VITE_DICT_REMOTE_BASE_URL=https://your-domain.workers.dev
```

> **安全提示**：切勿将个人同步口令（`VITE_SUPABASE_PROFILE_ID`）、GitHub Token 或 Supabase Service Role Key 写入源码或公开构建环境变量。

---

## 云同步与部署

### 1. 配置 Supabase 云同步（可选）
1. 在 Supabase 创建项目，并在 SQL Editor 中执行 [`src/lib/sync.ts`](src/lib/sync.ts) 导出的 `SUPABASE_SETUP_SQL`（应用内「设置 → 同步与数据」也提供一键复制），用于创建账号同步表（含 RLS 策略）及口令同步 RPC 函数。
2. 在环境变量中填入 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_PUBLISHABLE_KEY`，即可在应用内使用用户名登录或防枚举口令跨端同步。

### 2. 部署到 Cloudflare Workers
项目使用 [`cloudflare.config.ts`](cloudflare.config.ts) 托管静态 SPA，并挂载 [`worker/ai-proxy.mjs`](worker/ai-proxy.mjs) 处理 `/api/ai-proxy` 跨域转发，同时通过 [`public/_headers`](public/_headers) 为 `/dicts/*` 提供 CORS 与缓存头以支持原生 App 热更新。

```bash
# 需先登录 Cloudflare CLI (npx cf login)
npm run deploy
```

### 3. 构建与调试 Android APK
项目内置自动化构建脚本 [`scripts/android-build.mjs`](scripts/android-build.mjs)，会自动探测本地 Android SDK 与 JDK（优先 JDK 21）并写入 `android/local.properties`：

```bash
# 构建前端并同步到 android/ 工程
npm run android:sync

# 构建 Debug APK
npm run android:apk

# 构建 Release Unsigned APK
node scripts/android-build.mjs --release

# 跳过前端编译与 cap sync，仅重新运行 Gradle 打包
node scripts/android-build.mjs --skip-sync

# 构建并通过 adb 安装启动到已连接的真机
npm run android:install
```

**局域网真机热重载**：开发阶段可临时设置 `CAP_SERVER_URL=http://<局域网IP>:5173` 后执行 `npx cap sync android` 指向本地 Vite 服务（正式打包前请取消该环境变量）。

---

## 词库维护管道

若需从开源仓库更新词库、补充助记例句或手动修改 `public/dicts/*.json`，请按以下流程同步更新版本号（`index.json` 的 12 位 SHA-256 `version` 用于驱动原生 App 热更新）：

```bash
# 从开源词库拉取并生成静态 JSON
npm run dicts:sync

# 补充多角度助记、同根词与双语例句（末尾自动重算版本签名）
npm run dicts:enrich

# 手动编辑词书 JSON 后，单独重算 index.json 版本签名
npm run dicts:stamp
```

---

## 项目结构

```text
ebbinghaus-vocab/
├── src/
│   ├── App.tsx / main.tsx       # 启动编排、防闪屏过渡、PWA 与原生 SW 平台隔离
│   ├── types/vocab.ts           # 核心数据模型（WordItem / ReviewLog / UserSettings / SyncPayload）
│   ├── pages/                   # 4 个主页面：StudyPage / VocabPage / StatsPage / SettingsPage
│   ├── hooks/                   # 会话状态机、云同步、词库目录、快捷键、主题与提醒 Hooks
│   ├── lib/                     # 艾宾浩斯算法、Dexie DB、云同步、AI 助记、原生桥接与单元测试 (__tests__/)
│   ├── data/seedWords.ts        # 内置入门词书 starter-core
│   └── components/
│       ├── study/               # 闪卡、评分栏、加练抽屉、AI 助记交互
│       ├── vocab/               # 词书管理、词表检索、导入与编辑
│       ├── stats/               # 遗忘曲线、热力图、每日清单与易忘词统计
│       ├── settings/            # 学习计划、外观、AI 配置、快捷键与云同步设置
│       ├── layout/ & ui/        # 响应式导航壳层与通用基础组件
│       └── liquid-glass/        # WebGL2 液态玻璃 UI 引擎与玻璃控件集
├── public/dicts/                # 35 本静态词书 JSON 与 index.json 目录清单
├── worker/                      # Cloudflare Workers 入口（/api/ai-proxy 无状态转发）
├── scripts/                     # 词库同步/增强/签名脚本、CF 构建脚本与 Android 打包脚本
├── android/                     # Capacitor Android 原生工程
└── docs/agent/                  # 分模块技术架构与维护文档
```

---

## 常用脚本速查

| 命令 | 说明 |
|---|---|
| `npm run dev` | 启动 Vite 本地开发服务器 (`0.0.0.0:5173`) |
| `npm run build` | TypeScript 类型检查 + Vite 生产构建 |
| `npm run preview` | 本地预览生产构建结果 |
| `npm test` | 运行全部 Vitest 单元测试 |
| `npm run test:watch` | 监听模式运行单元测试 |
| `npm run deploy` | 构建静态资源与 Worker 并部署到 Cloudflare Workers |
| `npm run dicts:sync` | 同步开源词库并生成 `public/dicts/*.json` |
| `npm run dicts:enrich` | 补充多角度助记、同根词与双语例句并更新版本签名 |
| `npm run dicts:stamp` | 重算 `public/dicts/index.json` 的 SHA-256 版本签名 |
| `npm run android:sync` | 构建前端并执行 `cap sync android` |
| `npm run android:apk` | 构建 Android Debug APK |
| `npm run android:install` | 构建并通过 `adb` 安装到真机 |

---

## 更多文档与致谢

- **架构与开发文档**：参见 [`AGENTS.md`](AGENTS.md) 以及 `docs/agent/` 下的分领域文档（学习引擎、云同步、液态玻璃 UI、词库管道、原生与部署）。
- **开源词库致谢**：静态词库与助记例句数据整理自 [RealKai42/qwerty-learner](https://github.com/RealKai42/qwerty-learner) 与 [kajweb/dict](https://github.com/kajweb/dict) 等优秀开源项目。
