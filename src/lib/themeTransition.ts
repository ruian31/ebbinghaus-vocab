import { refreshNestedGlass } from './motion';

export interface ThemeTransitionPoint {
  x: number;
  y: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition?: () => void;
}

type StartViewTransitionFn = (
  updateCallback: () => void | Promise<void>
) => ViewTransitionLike;

const ORIGIN_MAX_AGE_MS = 650;
const FALLBACK_TRANSITION_MS = 280;
const FADE_DURATION_MS = 280;
const THEME_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

let pendingOrigin: (ThemeTransitionPoint & { timestamp: number }) | null = null;
let activeTransition: ViewTransitionLike | null = null;
let transitionSeq = 0;
let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 计算以 `origin` 为圆心、完整覆盖整个视口四角所需的最小圆形扩散半径（px）。
 * 额外留出 2px 余量以避免高分屏缩放下的亚像素边角缝隙。
 */
export function computeRevealRadius(
  origin: ThemeTransitionPoint,
  viewport: ViewportSize
): number {
  const maxX = Math.max(origin.x, viewport.width - origin.x);
  const maxY = Math.max(origin.y, viewport.height - origin.y);
  return Math.ceil(Math.hypot(maxX, maxY)) + 2;
}

/**
 * 根据扩散半径自适应动画时长（移动端紧凑干脆 ~360ms，桌面宽屏舒展 ~460ms），
 * 保持一致的视觉波前传播速度。
 */
export function computeRevealDuration(radius: number): number {
  const scaled = Math.round(280 + radius * 0.11);
  return Math.min(460, Math.max(340, scaled));
}

/** 手动记录一次主题切换的扩散中心坐标 */
export function recordThemeTransitionOrigin(point: ThemeTransitionPoint): void {
  pendingOrigin = {
    x: point.x,
    y: point.y,
    timestamp: performance.now(),
  };
}

/**
 * 从鼠标 / 指针 / 键盘事件中提取主题切换的扩散中心坐标：
 * - 真实指针点击：取精确点击位置 `(clientX, clientY)`
 * - 键盘触发（`clientX === 0 && clientY === 0` 或无坐标）：取触发控件中心点
 */
export function recordThemeTransitionOriginFromEvent(event: {
  clientX?: number;
  clientY?: number;
  currentTarget?: EventTarget | null;
  target?: EventTarget | null;
}): void {
  const hasPointerCoords =
    typeof event.clientX === 'number' &&
    typeof event.clientY === 'number' &&
    (event.clientX !== 0 || event.clientY !== 0);

  if (hasPointerCoords) {
    recordThemeTransitionOrigin({
      x: event.clientX as number,
      y: event.clientY as number,
    });
    return;
  }

  const el =
    (event.currentTarget instanceof Element ? event.currentTarget : null) ??
    (event.target instanceof Element ? event.target : null);
  if (!el) return;

  const rect = el.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    recordThemeTransitionOrigin({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
  }
}

/** 读取并消费最近一次记录的扩散中心坐标（超时自动失效） */
export function consumeThemeTransitionOrigin(
  maxAgeMs: number = ORIGIN_MAX_AGE_MS
): ThemeTransitionPoint | null {
  const current = pendingOrigin;
  pendingOrigin = null;
  if (!current) return null;
  if (performance.now() - current.timestamp > maxAgeMs) {
    return null;
  }
  return { x: current.x, y: current.y };
}

/** 清空尚未消费的扩散中心坐标（如实际明暗未变化时调用） */
export function clearThemeTransitionOrigin(): void {
  pendingOrigin = null;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getStartViewTransition(): StartViewTransitionFn | null {
  if (typeof document === 'undefined') return null;
  const doc = document as Document & { startViewTransition?: StartViewTransitionFn };
  return typeof doc.startViewTransition === 'function'
    ? doc.startViewTransition.bind(doc)
    : null;
}

function runFallbackCssTransition(applyDom: () => void): void {
  const root = document.documentElement;
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  root.classList.add('theme-transitioning');
  applyDom();
  fallbackTimer = setTimeout(() => {
    root.classList.remove('theme-transitioning');
    fallbackTimer = null;
  }, FALLBACK_TRANSITION_MS);
}

/**
 * 执行丝滑的主题切换过渡动画：
 * 1. 优先使用原生 View Transitions API（GPU 快照零重排，兼容 WebGL2 液态玻璃）：
 *    - 点击按钮/选项切换时：以点击位置为圆心，向外圆形涟漪展开新主题；
 *    - 系统自动切换深浅色时：以柔和交叉淡入淡出过渡。
 * 2. 不支持 View Transitions API 时：平滑降级为短时 CSS 色彩过渡。
 * 3. `prefers-reduced-motion: reduce` 时：直接切换，不播放动画。
 */
export function runThemeTransition(applyDom: () => void): void {
  const origin = consumeThemeTransitionOrigin();

  if (typeof document === 'undefined' || prefersReducedMotion()) {
    applyDom();
    return;
  }

  const startViewTransition = getStartViewTransition();
  if (!startViewTransition) {
    runFallbackCssTransition(applyDom);
    return;
  }

  // 若用户在过渡中途再次点击，立刻结束上一次过渡避免队列卡顿
  if (activeTransition?.skipTransition) {
    try {
      activeTransition.skipTransition();
    } catch {
      // ignore if already finished
    }
  }

  const seq = ++transitionSeq;
  const root = document.documentElement;
  root.dataset.themeTransition = origin ? 'radial' : 'fade';

  let transition: ViewTransitionLike;
  try {
    // 必须同步提交 DOM 变更：View Transitions 回调期间浏览器会暂停渲染管线，
    // 严禁在回调内 await requestAnimationFrame，否则会导致界面冻结卡顿。
    transition = startViewTransition(() => {
      applyDom();
    });
  } catch {
    delete root.dataset.themeTransition;
    runFallbackCssTransition(applyDom);
    return;
  }

  activeTransition = transition;

  transition.ready
    .then(() => {
      if (seq !== transitionSeq) return;
      if (typeof root.animate !== 'function') return;

      if (origin) {
        const radius = computeRevealRadius(origin, {
          width: window.innerWidth,
          height: window.innerHeight,
        });
        const duration = computeRevealDuration(radius);

        root.animate(
          {
            clipPath: [
              `circle(0px at ${origin.x}px ${origin.y}px)`,
              `circle(${radius}px at ${origin.x}px ${origin.y}px)`,
            ],
          },
          {
            duration,
            easing: THEME_EASING,
            pseudoElement: '::view-transition-new(root)',
          }
        );
      } else {
        root.animate(
          { opacity: [0, 1] },
          {
            duration: FADE_DURATION_MS,
            easing: THEME_EASING,
            pseudoElement: '::view-transition-new(root)',
          }
        );
      }
    })
    .catch(() => {
      // View transition may be skipped or aborted when rapidly toggling
    });

  transition.finished
    .catch(() => {})
    .finally(() => {
      if (seq === transitionSeq) {
        delete root.dataset.themeTransition;
        activeTransition = null;
        if (!root.classList.contains('no-liquid-glass')) {
          refreshNestedGlass(root);
        }
      }
    });
}

/** 测试辅助：重置内部模块状态 */
export function __resetThemeTransitionForTest(): void {
  pendingOrigin = null;
  activeTransition = null;
  transitionSeq = 0;
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}
