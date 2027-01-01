# Capacitor 原生能力、Android 构建与 Cloudflare 部署

> 适用任务：修改 PWA / Service Worker 注册逻辑、状态栏/启动屏/触觉反馈、TTS 发音、每日复习通知、Android 打包脚本或 Cloudflare Workers 部署配置。

---

## 关键文件

- `src/main.tsx`：Web PWA 与 Capacitor 原生端 Service Worker 隔离入口
- `vite.config.ts`：`VitePWA` 配置（`injectRegister: false`、Workbox 缓存策略）
- `capacitor.config.ts`：Capacitor 应用 ID（`app.ebbinghaus.vocab`）、插件与开发热重载配置
- `src/lib/platform/native.ts`：平台判断、状态栏、启动屏、触觉反馈、Android 物理返回键拦截
- `src/lib/platform/speech.ts`：跨端发音引擎（原生端优先 `@capacitor-community/text-to-speech`，Web 端优先在线真人发音 + LRU 缓存/超时/熔断 + WebView 解锁，异常回退 Web Speech API）
- `src/lib/platform/reminders.ts`、`src/lib/platform/reminderSettings.ts`、`src/hooks/platform/useReminders.ts` & `android/app/src/main/java/app/ebbinghaus/vocab/ReminderSettingsPlugin.java`：未来 7 天每日本地通知规划、权限检测与 Android 厂商防杀后台（忽略电池优化/自启动/精确闹钟）引导跳转
- `scripts/android-env.mjs`：Android SDK / JDK 自动探测、ADB 设备/转发封装、局域网 IP 探测与调试壳状态指纹
- `scripts/android-dev.mjs`：真机 Live Reload 一键脚本（支持 USB `adb reverse` 与局域网 Wi-Fi 模式，自动复用已安装调试壳）
- `scripts/android-build.mjs`：离线 APK 构建脚本（自动剥离 `CAP_SERVER_URL`、执行前端构建、`cap sync`、Gradle 打包与 `adb` 安装）
- `cloudflare.config.ts`、`worker/ai-proxy.mjs`、`worker/tts-proxy.mjs`、`worker/release-proxy.mjs`、`scripts/build-cf-worker.mjs`：Cloudflare Workers 静态 SPA + 无状态 `/api/ai-proxy` 跨域转发、`/api/tts` 语音代理与 `/api/releases/latest` 边缘缓存版本检查接口
- `src/lib/platform/appUpdate.ts`、`src/lib/platform/androidUpdate.ts`、`src/hooks/platform/useAppUpdate.ts`、`src/components/ui/AppUpdateModal.tsx`：仅面向 Electron 桌面端与 Android 原生端的应用内更新检查、进度下载与安装弹窗（Web/PWA 端不展示）
- `ota.config.json`、`scripts/build-ota-bundle.mjs`、`electron/otaZip.mjs`、`electron/otaUpdater.mjs`、`android/app/src/main/java/app/ebbinghaus/vocab/OtaBundleManager.java`、`OtaUpdaterPlugin.java`、`src/lib/platform/otaUpdate.ts`、`src/hooks/platform/useOtaUpdate.ts`：自托管前端 OTA 热更新管道（复用 Cloudflare Workers `/ota/manifest.json` 与 ~1MB 精简包、SHA-256 校验、`/dicts/*` 内置叠层回退、启动看门狗自动回滚、后台静默下载并在下次启动生效）
- `electron/updater.mjs` & `android/app/src/main/java/app/ebbinghaus/vocab/AppUpdatePlugin.java`：Electron `electron-updater` 自动更新（含缺失 yml 时直链进度下载降级）与 Android 原生 APK 进度下载 + FileProvider 调起系统安装插件
- `src/lib/__tests__/reminders.test.ts`、`src/lib/__tests__/speech.test.ts`、`src/lib/__tests__/appUpdate.test.ts`、`src/lib/__tests__/otaUpdate.test.ts`、`src/lib/__tests__/releaseProxy.test.ts`、`electron/__tests__/updater.test.mjs`、`electron/__tests__/ota.test.mjs`：提醒排期、跨端发音、客户端更新与前端热更新单元测试

---

## Web PWA 与原生端隔离（红线）

- `vite.config.ts` 刻意设置 `VitePWA({ injectRegister: false })`，把注册逻辑交由 `src/main.tsx` 按运行时平台分支处理：
- **Web 生产环境**：`window.load` 后注册 `/sw.js`，Workbox 预缓存应用壳层（开启 `skipWaiting` / `clientsClaim`），对 `/dicts/` 走 `CacheFirst`。
- **Capacitor 原生 App（`Capacitor.isNativePlatform()`）与 Electron 桌面端（`isElectronApp()`）**：**禁止注册 SW**，并主动注销历史残留 SW 及清理 `workbox-*` / `precache` 缓存，防止覆盖安装新版客户端后命中旧静态包。
- 修改 `vite.config.ts` 或 `src/main.tsx` 时，**不得恢复 `injectRegister: 'auto'`**。

---

## 原生能力封装约定

1. **统一入口与 Web 降级**：
   - `native.ts`：`syncNativeStatusBar`、`hideNativeSplash`、`triggerHapticImpact`（Web 降级 `navigator.vibrate`）、`subscribeNativeBackButton`。所有插件调用均需 `try/catch` 兜底（例如 Android 15+ edge-to-edge 限制）。
   - `speech.ts`：原生端优先调用 `TextToSpeech.speak`（`QueueStrategy.Flush`），失败时依次降级在线真人音频与 `window.speechSynthesis`；Web 端（含微信 / B 站 / 小红书 WebView）对单词与短语优先播放在线真人音频（区分 `en-US`/`en-GB`，带内存 LRU 缓存、超时保护、网络熔断与 `WeixinJSBridge` / 手势音频解锁），离线、长例句或失败时平滑回退 `window.speechSynthesis`。
2. **每日提醒（`reminders.ts`）**：
   - 通知渠道 `REMINDER_CHANNEL_ID = 'ebbinghaus-review'`。
   - 采用 7 天滚动排期，固定使用通知 ID `DAILY_REMINDER_IDS = [4201..4207]`，测试提醒 ID `4999`，并清理历史遗留 ID `LEGACY_WINDOW_REMINDER_IDS = [4101, 4102, 4103]`。
   - `planReviewReminders()` 是纯函数，排期逻辑优先在此处修改并用 `reminders.test.ts` 覆盖。

---

## Android 构建与调试（`scripts/android-dev.mjs` / `scripts/android-build.mjs`）

- **Debug / Release 共存隔离**：`android/app/build.gradle` 为 `debug` 构建配置了 `applicationIdSuffix ".debug"` 与 `versionNameSuffix "-debug"`，并在 `android/app/src/debug/res/` 提供独立的「背单词 Dev」名称及带 `DEV` 标识的深色图标。开发版包名为 `app.ebbinghaus.vocab.debug`，可与正式版 `app.ebbinghaus.vocab` 在同一部手机上共存且本地数据完全隔离。
- 环境要求：本地 Android SDK（自动检查 `ANDROID_HOME`、`ANDROID_SDK_ROOT`、`~/Android/Sdk` 等）+ **JDK 17+**（脚本优先选 **JDK 21 LTS** 以兼容 Capacitor 9 / AGP）。脚本会自动写入 `android/local.properties`。
- 真机热重载（Live Reload，改代码保存秒级刷新，免重复装 APK）：
  ```bash
  npm run android:dev                          # USB + adb reverse（默认 http://localhost:5173）
  npm run android:dev:lan                      # 局域网 Wi-Fi 无线热重载（自动探测局域网 IP）
  node scripts/android-dev.mjs --rebuild       # 强制重装调试壳 APK（通常脚本会自动检测原生变化）
  node scripts/android-dev.mjs --port 5174     # 指定自定义 Vite 端口
  ```
  - 首次运行会自动编译并安装一次调试壳 APK，并记录设备指纹到 `android/.live-reload-state.json`（已忽略入库）；后续只要 `serverUrl` 与 Capacitor 原生配置未变，将自动跳过打包与安装，直接配好端口转发并拉起 Vite 与手机应用。
  - 若需排查手机端 WebView 控制台日志或网络请求，可在电脑 Chrome 打开 `chrome://inspect`。
- 离线 APK 打包与安装（自动清除 `CAP_SERVER_URL`，防误将开发地址打入离线包）：
  ```bash
  npm run android:sync                         # 仅构建前端并同步到 android/
  npm run android:apk                          # 完整构建 Debug APK
  npm run android:release                      # 构建 Release APK（已配签名产出 app-release.apk，未配产出 unsigned）
  node scripts/android-build.mjs --skip-sync   # 跳过前端 build 与 cap sync（若残留热重载地址会自动回退完整同步）
  npm run android:install                      # 构建并 adb install -r + 启动真机离线应用
  ```
- **Release 正式签名配置**：`android/app/build.gradle` 支持从环境变量（`ANDROID_KEYSTORE_FILE`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`）或 `android/keystore.properties`（字段 `storeFile`、`storePassword`、`keyAlias`、`keyPassword`，均已加入 `.gitignore`）读取签名信息；仅在四项齐全且证书文件存在时启用正式签名。
- **Web 端安装 PWA 与下载 APK 入口**：`src/lib/platform/appInstall.ts` 与 `src/hooks/platform/usePwaInstall.ts` 在启动阶段捕获 `beforeinstallprompt` / `appinstalled`，并在 `AppShell`（仅 Web 未安装态）与「设置 → 关于与更新」（`/settings/about`）提供 PWA 安装指引与 Android APK 下载入口；可通过 `VITE_ANDROID_APK_URL` 指定自定义 APK 直链（如 Cloudflare R2），留空默认跳转 GitHub Releases 最新版。

---

## Electron 桌面端（`electron/` & `electron-builder.yml`）

- 关键文件：`electron/main.mjs`（主进程、单实例锁、系统托盘、`Alt+Shift+E` 全局唤起、Linux XDG / Windows 开机自启）、`electron/updater.mjs`（基于 `electron-updater` 的应用内进度下载与重启安装，缺失 `latest.yml` / `latest-linux.yml` 时自动降级为主进程直链进度下载 + 打开安装包）、`electron/preload.cjs`（安全 `contextBridge` 暴露 `window.ebbinghausDesktop` 与 `updater` API）、`electron/protocolHandler.mjs`（注册持久化安全源 `app://ebbinghaus.local` 并直接复用 `worker/ai-proxy.mjs`、`worker/tts-proxy.mjs` 与 `worker/release-proxy.mjs`）、`electron/windowState.mjs`（多屏安全窗口记忆）、`scripts/electron-after-pack.mjs`（裁剪冗余 Chromium 语言包）、`build/icon.ico`（Windows 多分辨率图标）。
- 常用命令：
  ```bash
  npm run desktop:dev   # 热重载调试桌面窗口
  npm run desktop:deb   # 生产构建并产出 release/ebbinghaus-vocab_<ver>_amd64.deb
  npm run desktop:win   # 在 Windows 环境构建 NSIS 安装版 release/ebbinghaus-vocab-<ver>-win-x64-setup.exe
  ```
- **Windows 自动打包与发布**：`.github/workflows/release-windows.yml` 监听 `release: published` 或手动 `workflow_dispatch`，在 `windows-latest` 构建 NSIS 安装版 `.exe` 并连同 `latest.yml` 与 `*.blockmap` 一并上传到对应 GitHub Release，供 `electron-updater` 自动更新与差量校验使用。
- 若直连 GitHub 下载 Electron 二进制受限，可附加 `ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"`。

---

## Cloudflare Workers 部署（`cloudflare.config.ts`）

- 配置文件：`cloudflare.config.ts`（`worker.name: 'app'`，`entrypoint: './worker/ai-proxy.mjs'`，`assets.notFoundHandling: 'single-page-application'`，`assets.runWorkerFirst: ['/api/*']`，已开启 `observability` 与 `traces`）。
- 跨域与语音代理：`worker/ai-proxy.mjs` 处理 `/api/ai-proxy`（无状态 AI 转发，内置同源校验、AI 路径与请求体结构约束、SSRF 与 30 次/分钟限流），并挂载 `worker/tts-proxy.mjs` 处理 `/api/tts`（同源防盗链英文例句语音代理，内置 30 天 Cloudflare 边缘缓存与 60 次/分钟限流，区分 `en-GB`/`en-US`）；本地开发由 `vite.config.ts` 复用同一处理器。其余静态资源直接走边缘资产托管。
- 部署命令：
  ```bash
  npm run deploy    # 等价于 npm run build && node scripts/build-ota-bundle.mjs && node scripts/build-cf-worker.mjs && cf deploy --prebuilt
  ```
- 部署后同时承担 Web PWA 托管、AI 助记跨域代理、原生 App 词库云端热更源（`/dicts/*`）与前端 OTA 热更新分发源（`/ota/manifest.json` + `/ota/bundle-<hash>.zip`，依赖 `public/_headers` 缓存与 CORS 规则）。改动仅涉及 `src/` 前端代码时直接 `npm run deploy` 即可覆盖 Web / Android / Electron 三端；若改动原生插件或 Electron 主进程，请递增 `ota.config.json` 中的 `minNativeVersion` / `nativeApiVersion` 并发布完整 Release。

---

## 改动自检

```bash
npx vitest run src/lib/__tests__/reminders.test.ts
npm run build
```
