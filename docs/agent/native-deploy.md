# Capacitor 原生能力、Android 构建与 Cloudflare 部署

> 适用任务：修改 PWA / Service Worker 注册逻辑、状态栏/启动屏/触觉反馈、TTS 发音、每日复习通知、Android 打包脚本或 Cloudflare Workers 部署配置。

---

## 关键文件

- `src/main.tsx`：Web PWA 与 Capacitor 原生端 Service Worker 隔离入口
- `vite.config.ts`：`VitePWA` 配置（`injectRegister: false`、Workbox 缓存策略）
- `capacitor.config.ts`：Capacitor 应用 ID（`app.ebbinghaus.vocab`）、插件与开发热重载配置
- `src/lib/native.ts`：平台判断、状态栏、启动屏、触觉反馈、Android 物理返回键拦截
- `src/lib/speech.ts`：原生 TTS（`@capacitor-community/text-to-speech`）与 Web Speech API 降级
- `src/lib/reminders.ts` & `src/hooks/useReminders.ts`：未来 7 天每日本地通知规划与权限管理
- `scripts/android-build.mjs`：自动探测 Android SDK / JDK、执行前端构建、`cap sync`、Gradle 打包与 `adb` 安装
- `cloudflare.config.ts`、`worker/ai-proxy.mjs`、`scripts/build-cf-worker.mjs`：Cloudflare Workers 静态 SPA + 无状态 `/api/ai-proxy` 跨域转发部署配置
- `src/lib/__tests__/reminders.test.ts`：提醒排期纯函数测试

---

## Web PWA 与原生端隔离（红线）

- `vite.config.ts` 刻意设置 `VitePWA({ injectRegister: false })`，把注册逻辑交由 `src/main.tsx` 按运行时平台分支处理：
  - **Web 生产环境**：`window.load` 后注册 `/sw.js`，Workbox 预缓存应用壳层，对 `/dicts/` 走 `CacheFirst`。
  - **Capacitor 原生 App（`Capacitor.isNativePlatform()`）**：**禁止注册 SW**，并主动注销历史残留 SW 及清理 `workbox-*` / `precache` 缓存，防止覆盖安装新版 APK 后 WebView 命中旧静态包。
- 修改 `vite.config.ts` 或 `src/main.tsx` 时，**不得恢复 `injectRegister: 'auto'`**。

---

## 原生能力封装约定

1. **统一入口与 Web 降级**：
   - `native.ts`：`syncNativeStatusBar`、`hideNativeSplash`、`triggerHapticImpact`（Web 降级 `navigator.vibrate`）、`subscribeNativeBackButton`。所有插件调用均需 `try/catch` 兜底（例如 Android 15+ edge-to-edge 限制）。
   - `speech.ts`：原生端优先调用 `TextToSpeech.speak`（`QueueStrategy.Flush`），失败时自动降级 `window.speechSynthesis`。
2. **每日提醒（`reminders.ts`）**：
   - 通知渠道 `REMINDER_CHANNEL_ID = 'ebbinghaus-review'`。
   - 采用 7 天滚动排期，固定使用通知 ID `DAILY_REMINDER_IDS = [4201..4207]`，测试提醒 ID `4999`，并清理历史遗留 ID `LEGACY_WINDOW_REMINDER_IDS = [4101, 4102, 4103]`。
   - `planReviewReminders()` 是纯函数，排期逻辑优先在此处修改并用 `reminders.test.ts` 覆盖。

---

## Android 构建与调试（`scripts/android-build.mjs`）

- 环境要求：本地 Android SDK（自动检查 `ANDROID_HOME`、`ANDROID_SDK_ROOT`、`~/Android/Sdk` 等）+ **JDK 17+**（脚本优先选 **JDK 21 LTS** 以兼容 Capacitor 9 / AGP）。脚本会自动写入 `android/local.properties`。
- 常用命令：
  ```bash
  npm run android:sync                         # 仅构建前端并同步到 android/
  npm run android:apk                          # 完整构建 Debug APK
  node scripts/android-build.mjs --release     # 构建 Release Unsigned APK
  node scripts/android-build.mjs --skip-sync   # 跳过前端 build 与 cap sync，仅重编 Gradle
  npm run android:install                      # 构建并 adb install -r + 启动真机应用
  ```
- 局域网真机热重载：设置 `CAP_SERVER_URL=http://<局域网IP>:5173` 后运行 `npx cap sync android`（见 `capacitor.config.ts`），发布 APK 前务必取消该环境变量。

---

## Cloudflare Workers 部署（`cloudflare.config.ts`）

- 配置文件：`cloudflare.config.ts`（`worker.name: 'app'`，`entrypoint: './worker/ai-proxy.mjs'`，`assets.notFoundHandling: 'single-page-application'`，`assets.runWorkerFirst: ['/api/*']`，已开启 `observability` 与 `traces`）。
- 跨域代理：`worker/ai-proxy.mjs` 仅处理 `/api/ai-proxy`（无状态转发，不记录 API Key，含 SSRF 防护），其余静态资源直接走边缘资产托管；本地开发由 `vite.config.ts` 复用同一处理器挂载 `/api/ai-proxy`。
- 部署命令：
  ```bash
  npm run deploy    # 等价于 npm run build && node scripts/build-cf-worker.mjs && cf deploy --prebuilt
  ```
- 部署后同时承担 Web PWA 托管、AI 助记跨域代理与原生 App 词库云端热更源（依赖 `public/_headers` 对 `/dicts/*` 的 CORS 与缓存头）。

---

## 改动自检

```bash
npx vitest run src/lib/__tests__/reminders.test.ts
npm run build
```
