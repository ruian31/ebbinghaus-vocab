import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { GlassCard } from '@/components/liquid-glass';
import { SHEET_EXIT_TRANSITION, refreshNestedGlass } from '../../lib/ui/motion';
import { useLiquidGlassEnabled } from '../../lib/ui/liquidGlassMode';
import { useAnchoredModal } from '../../hooks/ui/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/ui/useBackInterceptor';
import { useGlassReady } from '../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../hooks/ui/useIsMobile';
import { useMobileResizableSheet } from '../../hooks/ui/useMobileResizableSheet';
import { ModalBackdrop } from './ModalBackdrop';

export type MobileResizableSheetHandle = ReturnType<typeof useMobileResizableSheet>;

export interface AdaptiveModalSheetContext {
  glass: boolean;
  isMobile: boolean;
  useWebGL: boolean;
  mobileGlass: boolean;
  /** 弹窗/抽屉入场动画是否已落稳（入场期间应避免内部 layoutId 触发跨坐标系偏移） */
  entered: boolean;
  mobileSheet: MobileResizableSheetHandle;
  /** 可直接展开到 header 容器上的拖拽手势属性（桌面端为空对象） */
  mobileDragProps: Partial<MobileResizableSheetHandle['dragHandlers']>;
}

export interface AdaptiveModalSheetProps {
  ariaLabel: string;
  storageKey: string;
  onClose: () => void;
  zIndexClass?: string;
  portal?: boolean;
  closeOnEscape?: boolean;
  interceptBack?: boolean;
  minRatio?: number;
  defaultRatio?: number;
  maxRatio?: number;
  dismissRatio?: number;
  mobileRadiusClass?: string;
  mobileGlassSurfaceClassName?: string;
  desktopSizeClass?: string;
  desktopOverlayPaddingClass?: string;
  desktopSurfaceClassName?: string;
  glassTint?: number;
  glassBlur?: number;
  glassCardClassName?: string;
  glassInnerClassName?: string;
  fallbackY?: number;
  /** 移动端底部贴底悬浮栏（随抽屉 GPU footerY 同步位移） */
  mobileFooter?: ReactNode | ((ctx: AdaptiveModalSheetContext) => ReactNode);
  mobileFooterClassName?: string;
  mobileFooterExitY?: number | string;
  children: (ctx: AdaptiveModalSheetContext) => ReactNode;
}

/**
 * 移动端底部抽屉顶部拖拽抓手（支持上下拖动调节高度与轻点切换展开）
 */
export function MobileSheetGrabHandle({ isNearExpanded }: { isNearExpanded: boolean }) {
  return (
    <div
      data-sheet-handle="true"
      title="上下拖动调节高度，轻点切换展开"
      className="flex justify-center pt-2.5 pb-1"
    >
      <span
        className={`h-1 rounded-full transition-[width,background-color] duration-200 ${
          isNearExpanded
            ? 'w-11 bg-black/22 dark:bg-white/30'
            : 'w-9 bg-black/15 dark:bg-white/22'
        }`}
      />
    </div>
  );
}

/**
 * 跨端自适应弹窗/抽屉通用外壳：
 * - 移动端：120fps 纯 GPU 可调高底部抽屉（记住偏好高度、下滑关闭、实时背景淡出、可选底部悬浮栏）
 * - 桌面液态玻璃模式：WebGL2 GlassCard 居中锚点弹窗（等待玻璃首帧就绪并刷新嵌套玻璃）
 * - 桌面经典模式：居中圆角卡片弹窗
 * - 内置返回键 LIFO 拦截与可选 Esc 关闭，避免各弹窗重复手写三套外壳样板
 */
export function AdaptiveModalSheet({
  ariaLabel,
  storageKey,
  onClose,
  zIndexClass = 'z-50',
  portal = false,
  closeOnEscape = false,
  interceptBack = true,
  minRatio = 0.48,
  defaultRatio = 0.68,
  maxRatio = 0.9,
  dismissRatio = 0.32,
  mobileRadiusClass = 'rounded-t-[24px]',
  mobileGlassSurfaceClassName = 'border-black/10 bg-[#fbfcfe] shadow-[0_-10px_36px_rgba(15,23,42,0.18)] dark:border-white/14 dark:bg-[#151a24] dark:shadow-[0_-12px_40px_rgba(0,0,0,0.55)]',
  desktopSizeClass = 'h-[min(78dvh,640px)] w-full max-w-[540px]',
  desktopOverlayPaddingClass = 'p-5',
  desktopSurfaceClassName = 'rounded-[24px]',
  glassTint = 0.82,
  glassBlur = 12,
  glassCardClassName = 'h-full w-full overflow-hidden rounded-[26px]',
  glassInnerClassName = 'h-full w-full',
  fallbackY = 16,
  mobileFooter,
  mobileFooterClassName = 'absolute inset-x-0 bottom-0 z-20 will-change-transform',
  mobileFooterExitY = '100%',
  children,
}: AdaptiveModalSheetProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGL = glass && !isMobile;
  const mobileGlass = glass && isMobile;

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [desktopEntered, setDesktopEntered] = useState(false);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGL);

  useAnchoredModal({
    dialogRef,
    ready: useWebGL ? glassReady : true,
    fallbackY: useWebGL ? 0 : fallbackY,
    disabled: isMobile,
    onEntered: () => {
      setDesktopEntered(true);
      if (useWebGL) refreshNestedGlass(dialogRef.current);
    },
  });

  useBackInterceptor(interceptBack, onClose);

  useEffect(() => {
    if (!closeOnEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeOnEscape, onClose]);

  const mobileSheet = useMobileResizableSheet({
    enabled: isMobile,
    storageKey,
    minRatio,
    defaultRatio,
    maxRatio,
    dismissRatio,
    onClose,
  });

  const ctx: AdaptiveModalSheetContext = {
    glass,
    isMobile,
    useWebGL,
    mobileGlass,
    entered: isMobile ? mobileSheet.hasEntered : desktopEntered,
    mobileSheet,
    mobileDragProps: isMobile ? mobileSheet.dragHandlers : {},
  };

  const renderedBody = children(ctx);
  const renderedMobileFooter =
    isMobile && mobileFooter
      ? typeof mobileFooter === 'function'
        ? mobileFooter(ctx)
        : mobileFooter
      : null;

  const content = isMobile ? (
    <div
      data-glass-skip=""
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className={`fixed inset-0 ${zIndexClass} flex items-end justify-center overflow-clip`}
    >
      <ModalBackdrop onClick={onClose} dragOpacity={mobileSheet.dragBackdropOpacity} />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        style={{
          y: mobileSheet.sheetY,
          height: mobileSheet.metrics.maxHeight + mobileSheet.sheetBottomSkirt,
          marginBottom: -mobileSheet.sheetBottomSkirt,
        }}
        exit={{
          y: mobileSheet.metrics.maxHeight + mobileSheet.sheetBottomSkirt,
          transition: SHEET_EXIT_TRANSITION,
        }}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex w-full flex-col overflow-hidden ${mobileRadiusClass} border-t border-x will-change-transform ${
          mobileGlass
            ? mobileGlassSurfaceClassName
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
        }`}
      >
        {renderedBody}
      </motion.div>

      {renderedMobileFooter && (
        <motion.div
          style={{ y: mobileSheet.footerY }}
          exit={{
            y: mobileFooterExitY,
            transition: SHEET_EXIT_TRANSITION,
          }}
          onClick={(e) => e.stopPropagation()}
          className={mobileFooterClassName}
        >
          {renderedMobileFooter}
        </motion.div>
      )}
    </div>
  ) : useWebGL ? (
    <div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center ${desktopOverlayPaddingClass}`}
    >
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 ${desktopSizeClass} will-change-transform`}
      >
        <GlassCard tint={glassTint} blur={glassBlur} className={glassCardClassName}>
          <div data-glass-skip="" className={glassInnerClassName}>
            {renderedBody}
          </div>
        </GlassCard>
      </div>
    </div>
  ) : (
    <div
      data-glass-skip=""
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center ${desktopOverlayPaddingClass}`}
    >
      <ModalBackdrop onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex ${desktopSizeClass} flex-col overflow-hidden ${desktopSurfaceClassName} border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl will-change-transform`}
      >
        {renderedBody}
      </div>
    </div>
  );

  if (portal) {
    if (typeof document === 'undefined') return null;
    return createPortal(content, document.body);
  }
  return content;
}
