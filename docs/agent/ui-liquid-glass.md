# UI 组件、液态玻璃引擎、路由与交互规范

> 适用任务：修改页面布局、液态玻璃特效/开关、主题切换、动画节奏、路由跳转、桌面端快捷键或移动端评分栏布局。

---

## 关键文件

- `src/App.tsx`：顶层启动编排、首屏 boot splash 退场、`AppReadyFrame` / `TabReadyFrame`、`GlassModeTransitionOverlay`
- `src/components/layout/AppShell.tsx`：桌面侧栏 / 移动底栏导航壳层
- `src/components/liquid-glass/`：WebGL2 液态玻璃引擎与玻璃控件集
- `src/lib/ui/liquidGlassMode.ts`：液态玻璃开关存储（`useSyncExternalStore` + `localStorage['ebbinghaus-liquid-glass']`）
- `src/hooks/ui/useGlassReady.ts`：等待玻璃画布首帧稳定，防止页面切换闪烁
- `src/lib/ui/router.ts` & `src/hooks/ui/useRouteState.ts`：轻量 History API 路由与上下文返回栈
- `src/lib/ui/navigationStack.ts`：上下文跳转来源快照（`ReturnEntry`）与 `history.state` 恢复工具
- `src/lib/ui/backInterceptor.ts` & `src/hooks/ui/useBackInterceptor.ts`：弹窗/弹层 LIFO 返回键拦截注册器
- `src/hooks/platform/useTheme.ts` & `src/index.css`：亮/暗/跟随系统主题与 CSS 变量
- `src/lib/ui/motion.ts`：Motion 弹簧与过渡参数常量
- `src/lib/ui/shortcuts.ts` & `src/hooks/ui/useKeyboardShortcuts.ts`：桌面端快捷键配置与监听
- `src/lib/__tests__/`：`router.test.ts`、`navigationStack.test.ts`、`shortcuts.test.ts`

---

## 液态玻璃目录边界（`src/components/liquid-glass/`）

- 该目录本质上是**整包引入的独立 UI 引擎**（`index.ts` 注释标明整体拷贝架构，依赖 `@ui-sdk/core` / `@ui-sdk/react` 与自研 WebGL2 渲染管线 `engine.ts` / `controls/glass/runtime.ts`）。
- **改动原则**：
  - **不要擅自重排内部目录或删除“未引用”组件**（如 `glass-accordion`、`glass-dropdown-menu`、`glass-menu`、`glass-popover`、`glass-select` 等），除非用户明确要求瘦身或分叉重构。
  - 优先从 `@/components/liquid-glass` 聚合入口导入；部分未在 `index.ts` 导出的组件（`glass-input`、`glass-toast`、`glass-dialog`、`glass-date-reel`、`engine`）可按现有习惯直接引用具体文件。
- **轻量模式降级**：
  - 关闭液态玻璃时，`liquidGlassMode.ts` 会在 `<html>` 上切换 `.no-liquid-glass` 类名，并在 `src/index.css` 中隐藏 WebGL ambient canvas 与高开销效果。
  - 任何新增的玻璃样式或动效都应确保在 `.no-liquid-glass` 下视觉与交互依然清晰可用。
- **首屏与切换防闪烁**：
  - `App.tsx` 在初始化完成且 `useGlassReady` 就绪后，调用 `dismissBootSplash()` 和 `hideNativeSplash()`；切 Tab 时由 `TabReadyFrame` 短暂等待玻璃就绪（超时 160ms）避免白闪。

---

## 路由规范（`src/lib/ui/router.ts`）

无第三方路由库，直接使用浏览器 History API，规范路径为：
- `/` -> `study`（同时兼容 `/study` 并规范化回 `/`）
- `/vocab` -> `vocab`
- `/stats` -> `stats`
- `/settings` -> `settings`（`section = 'plan'`，首页显示学习计划与各详情入口）
- `/settings/:section` -> `section` 取值为 `'plan' | 'appearance' | 'ai' | 'shortcuts' | 'sync' | 'about'`（兼容旧查询参数 `?section=...` 并由 `getCanonicalUrl` 规范化）

主导航点击「设置」时总是前往设置首页。进入详情使用 `onSectionChange(section, { contextual: true })`，页内返回和 Android 返回键优先按进入路径恢复来源页及滚动位置。直接打开详情且没有来源时回到设置首页。手机端误入快捷键页也使用 `{ replace: true }` 回到设置首页，避免后退时再次进入该页。

设置转场按历史条目中的 `settingsDepth` 判断方向。仅标题和当前面板参与动画，保留已访问的表单与玻璃控件。首次打开和系统开启「减少动态效果」时不播放。

新增一级页面或设置子分区时，需同步更新 `src/types/vocab.ts`、`src/lib/ui/router.ts` 与 `src/lib/__tests__/router.test.ts`。

---

## 主题、快捷键与移动端适配

- **主题同步**：`saveSettings()` 会镜像写入 `localStorage['ebbinghaus-theme']`，供 `index.html` 首屏防闪脚本与 `useTheme` 读取；暗色模式切换时还会调用 `syncNativeStatusBar(isDark)`。
- **快捷键（`src/lib/ui/shortcuts.ts`）**：统一使用 `KeyboardEvent.code`（而非 `key`），避免大小写或输入法导致失灵；修改快捷键逻辑须遵守 `isReservedKeyCode` 检查并避免在 `<input>` / `<textarea>` 聚焦时误触发。
- **移动端评分栏**：`UserSettings.mobileRatingLayout` 支持 `'row4' | 'grid2x2' | 'tiered' | 'slider'`，外加 `mobileRatingSticky` 吸底开关；修改 `RatingBar.tsx` / `FlashcardDeck.tsx` 时需同时兼顾四种布局与滑动手势。

---

## 改动自检

```bash
npx vitest run src/lib/__tests__/router.test.ts src/lib/__tests__/navigationStack.test.ts src/lib/__tests__/shortcuts.test.ts
npm run build
```
