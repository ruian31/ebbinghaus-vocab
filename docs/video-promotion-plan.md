# 视频推广前功能优化与新增规划

本文档记录项目在视频公开推广前后的功能优化、留存转化、出片增强与安全加固清单，按优先级（`P0` → `P1` → `P2`）分阶段逐步落地。

---

## 总览清单

| 编号 | 优先级 | 功能 / 改动项 | 状态 | 主要涉及模块 |
|---|---|---|---|---|
| **1** | **P0** | 新用户首屏引导 & 剥离默认假数据（抽离 Demo 模式） | 已完成 | `src/data/seedWords.ts`、`src/lib/db.ts`、`src/lib/demoMode.ts`、`BookSwitchTooltip.tsx`、`src/App.tsx` |
| **2** | **P0** | Web 端在线真人发音兜底（兼容微信 / B 站 / 小红书 WebView） | 已完成 | `src/lib/speech.ts`、`src/types/vocab.ts` |
| **3** | **P0** | `/api/ai-proxy` 公网防滥用加固（同源校验与防护） | 已完成 | `worker/ai-proxy.mjs`、`vite.config.ts` |
| **4** | **P0** | 社交分享 OG 元信息与 PWA PNG 图标补齐 | 已完成 | `index.html`、`vite.config.ts`、`public/` |
| **5** | **P1** | 一键「标熟 / 斩词」（直接标记已掌握 + 支持撤销） | 待实现 | `src/lib/ebbinghaus.ts`、`src/hooks/useStudySession.ts`、`RatingBar.tsx` |
| **6** | **P1** | 例句点击朗读 | 已完成 | `src/components/study/Flashcard.tsx`、`src/components/study/DailyReviewModal.tsx`、`src/lib/speech.ts`、`src/hooks/useStudySession.ts` |
| **7** | **P1** | 轻量学习模式切换（认词 / 听音 / 拼写默写） | 待实现 | `src/pages/StudyPage.tsx`、`Flashcard.tsx`、`FlashcardDeck.tsx` |
| **8** | **P1** | Web 端引导安装 PWA 与下载 Android APK 入口 | 已完成 | `src/lib/appInstall.ts`、`src/hooks/usePwaInstall.ts`、`AppInstallAboutCard.tsx`、`InstallAppGuideModal.tsx`、`SettingsPage.tsx`、`AppShell.tsx` |
| **9** | **P2** | 「今日打卡 / 成就海报」一键生成与分享 | 已完成 | `src/lib/qrMatrix.ts`、`src/lib/checkinPoster.ts`、`src/lib/posterShare.ts`、`CheckinPosterModal.tsx`、`SessionComplete.tsx`、`StatsPage.tsx` |
| **10** | **P2** | 极轻量交互微音效（Web Audio API 合成，可选开关） | 待实现 | `src/lib/sound.ts`、`AppearanceSettingsCard.tsx` |
| **11** | **P2** | 降低 AI 助记小白门槛（免费 Key 指引 / 可选限流试用） | 待实现 | `AiSettingsCard.tsx`、`worker/ai-proxy.mjs` |
| **12** | **P2** | 首次卡片滑动手势轻提示 | 已完成 | `src/lib/swipeHint.ts`、`SwipeGestureHint.tsx`、`FlashcardDeck.tsx`、`StudyPage.tsx` |

---

## P0：推广前必做（防翻车 & 留住第一波观众）

### 1. 新用户首屏引导 & 剥离默认假打卡数据
- **现状问题**：`src/data/seedWords.ts` 目前为首次访问用户预置了 5 天假打卡日志、3 个已掌握词和 5 个学习中词条，且默认停在 36 词的 `starter-core` 入门词书。真实观众点开后既容易对“刚打开就连续打卡 5 天”感到困惑，也容易误以为全站只有 36 个词。
- **规划要点**：
  1. **5 秒极简首屏引导**：首次进入时展示轻量选书引导（选择目标词书 + 设置每日学习量，支持一键跳过），让观众第一时间看到内置的 35 本（66,500+ 词）全阶段词库。
  2. **真实新用户零起步**：默认不再注入虚假复习日志和已掌握进度，保持统计页数据真实干净。
  3. **录视频专用 Demo 模式**：保留预置演示数据生成器，改为通过 URL 参数（如 `?demo=1`）或开发者模式一键灌入演示数据，方便拍摄视频时快速呈现饱满的热力图、遗忘曲线与易忘词排行。

### 2. Web 端在线真人发音兜底
- **现状问题**：`src/lib/speech.ts` 在 Web 端仅依赖 `window.speechSynthesis`。从 B 站、小红书、微信等 App 内置 WebView 点开链接时，Web Speech API 经常无声或机械音严重。
- **规划要点**：
  - Web 端单词朗读支持优先使用在线真人发音音频（区分 `en-US` / `en-GB`，带短暂超时与内存/浏览器缓存），网络异常或加载失败时平滑回退到 `window.speechSynthesis`。
  - 原生 Android 端保持现有原生 TTS 优先策略，同时确保静音或失败场景有合理兜底。

### 3. `/api/ai-proxy` 公网防滥用加固
- **现状问题**：`worker/ai-proxy.mjs` 虽具备完善的 SSRF 内网防护，但尚未限制请求来源（`Origin` / `Sec-Fetch-Site`），且允许转发至任意公网 HTTPS 地址。公开推广后存在被当作开放 HTTPS 代理刷爆 Cloudflare Workers 免费额度的风险。
- **规划要点**：
  - 校验同源请求头（放行线上自有域名，开发模式按选项放行本地地址），拒绝跨域盗刷。
  - 结合 Cloudflare 侧 Rate Limiting 规则或请求特征约束（仅放行合法 AI API 路径/请求体结构），守住免费额度。

### 4. 社交分享 OG 元信息与 PWA PNG 图标补齐
- **现状问题**：
  - `index.html` 缺少 `meta description`、`og:title`、`og:description`、`og:image` 与 `apple-touch-icon`，在微信/QQ/群聊/评论区分享链接时缺少图文卡片预览；
  - `vite.config.ts` 中 `manifest.icons` 仅有 `icon.svg`，在 iOS Safari「添加到主屏幕」及部分安卓浏览器中易导致图标异常或无法触发 PWA 安装提示。
- **规划要点**：
  - 补充 `192×192`、`512×512` PNG 图标、`apple-touch-icon.png` 以及社交媒体预览图 `og-cover.png`。
  - 完善 `index.html` 的 SEO / Open Graph / Twitter Card 元标签与 `vite.config.ts` 的 Manifest 图标配置。

---

## P1：视频评论区高频需求与跨端转化

### 5. 一键「标熟 / 斩词」
- **目标**：解决用户面对四六级/考研词书中早已认识的基础词时，只能点「简单」多次重复复习的痛点。
- **规划要点**：
  - 在闪卡或评分栏提供克制的「标熟 / 斩词」入口（兼顾桌面快捷键与移动端防误触），点击后直接将单词置为 `mastered`（或高稳定性长周期），不再进入近期复习队列。
  - 完整接入现有 20 步撤销栈与云同步字段，误点可一键撤销。

### 6. 例句点击朗读
- **目标**：补足词卡听读闭环，提升视频演示细节质感。
- **规划要点**：
  - 在 `Flashcard.tsx` 展开释义后的英文例句旁增加轻巧朗读按钮（或支持点击例句直接朗读），复用 `speakWord(word.example, accent)` 并遵循当前美音/英音设置。

### 7. 轻量学习模式切换（认词 / 听音 / 拼写默写）
- **目标**：满足考研/四六级用户“不仅认得出，还要听得出、拼得对”的需求，同时显著提升推广视频的画面交互丰富度。
- **规划要点**：
  - 在学习页顶栏或卡片区域支持快速切换学习模式：
    - **认词模式（默认）**：现有看英忆中闪卡；
    - **听音模式**：隐藏英文拼写，仅自动发音 + 可选音标，点击/翻卡后揭示拼写与释义；
    - **拼写模式**：展示中文释义（与可选音标/首字母提示），键盘输入逐字母实时高亮对错，拼完自动结算或进入评分。
  - 拼写模式下妥善隔离桌面端全局单键快捷键，避免打字触发评分或翻卡。

### 8. Web 端引导安装 PWA 与下载 Android APK 入口
- **目标**：将网页尝鲜流量转化为桌面/手机常驻用户，充分释放已有 PWA 与 Capacitor Android 原生端的价值。
- **规划要点**：
  - 监听浏览器 `beforeinstallprompt` 事件，在设置页（或低调入口）提供「安装到桌面 / 主屏幕」按钮；iOS Safari 下弹出简洁的“分享 → 添加到主屏幕”图文指引。
  - 同步提供 Android APK（如 GitHub Releases 最新版）下载入口，以及精简的「关于与反馈」卡片。

---

## P2：视频出片与自然社交裂变

### 9. 「今日打卡 / 成就海报」一键生成与分享
- **目标**：借用户完成每日计划后的成就感，形成“看完视频 → 打卡晒图 → 带来免费二次自然流量”的传播闭环。
- **规划要点**：
  - 在 `SessionComplete.tsx` 与 `StatsPage.tsx` 新增「生成打卡海报」按钮。
  - 使用 Canvas/SVG 生成适配小红书/朋友圈的竖屏液态玻璃风格打卡图，展示连续打卡天数、今日词汇量、平均记忆保持率、当前词书及极简站点水印/二维码，支持一键保存图片与调用 Web Share API。

### 10. 极轻量交互微音效（可选开关）
- **目标**：配合现有 WebGL2 液态玻璃折射、120fps 拖拽光晕与移动端触觉震动，增强视听“丝滑解压”爽感，提升视频观感。
- **规划要点**：
  - 基于 Web Audio API 零外部音频文件合成极轻量微音效（翻卡、记得/简单清脆和弦、忘记/模糊柔和低音、拼写按键与打卡完成音效）。
  - 在「设置 → 外观手感」增加独立开关，避免在图书馆等静音场景打扰用户。

### 11. 降低 AI 助记小白上手门槛
- **目标**：让非技术背景的学生也能顺畅体验项目极具差异化的「AI 多风格助记」卖点。
- **规划要点**：
  - 在 `AiSettingsCard.tsx` 增加简明「1 分钟免费获取 API Key 指引」（指向硅基流动 / DeepSeek / Gemini 等常用低门槛平台）。
  - （可选）在 Cloudflare Worker 侧按 IP 提供每日少量（如 3 次）内置免费体验额度，让观众零配置先体验一次 AI 生成助记，再引导填写个人 Key。

### 12. 首次卡片滑动手势轻提示
- **目标**：放大 `FlashcardDeck.tsx` 拖拽评分与四色边缘光晕的手感亮点。
- **规划要点**：
  - 仅在用户首次翻开闪卡时展示一次性轻量提示（提示支持左右/四向拖拽评分及快捷键操作），关闭或完成一次拖拽后永久不再打扰。

---

## 分平台推进建议

- **偏 B 站 / 极客与开源向视频**：优先完成 **P0 全套 + 7（拼写模式）+ 10（交互微音效）**，突出液态玻璃 WebGL2 引擎、离线优先架构、AI 端到端加密同步与自定义快捷键。
- **偏小红书 / 抖音学生向视频**：优先完成 **P0 全套 + 5（标熟斩词）+ 6（例句朗读）+ 8（PWA/APK 安装引导）+ 9（打卡海报）**，突出高颜值、35 本免费无广告词库、防爆仓艾宾浩斯与每日打卡仪式感。
