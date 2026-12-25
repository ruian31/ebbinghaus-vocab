import { useEffect, useState } from 'react';
import { useIsMobile } from './useIsMobile';

function isTextInputElement(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color'].includes(
      type
    );
  }
  return false;
}

function getViewportHeight(): number {
  if (typeof window === 'undefined') return 0;
  return window.visualViewport?.height ?? window.innerHeight;
}

/**
 * 精准检测移动端软键盘是否弹起：
 * - 聚焦文本输入时立即响应（0ms 消除底部导航栏与大块留白，避免键盘弹起瞬间卡片被腰斩）
 * - 监听 visualViewport / window 高度回弹：当用户通过 Android 键盘收起键关闭键盘时，
 *   自动恢复常态布局并失焦隐藏输入框，确保再次点击可顺畅唤起键盘。
 */
export function useMobileKeyboardOpen(): boolean {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!isMobile || typeof window === 'undefined') {
      setOpen(false);
      return;
    }

    let baselineHeight = getViewportHeight();
    let sawShrink = false;
    let focusBlurTimer: number | null = null;

    const clearBlurTimer = () => {
      if (focusBlurTimer !== null) {
        window.clearTimeout(focusBlurTimer);
        focusBlurTimer = null;
      }
    };

    const handleViewportChange = () => {
      const h = getViewportHeight();
      if (h > baselineHeight) {
        baselineHeight = h;
      }

      const delta = baselineHeight - h;
      if (delta >= 120) {
        sawShrink = true;
        setOpen(true);
      } else if (sawShrink && delta < 72) {
        // 键盘通过系统收起键关闭，恢复完整布局并释放残留焦点
        sawShrink = false;
        setOpen(false);
        const active = document.activeElement;
        if (isTextInputElement(active) && active.dataset.spellingInput === 'true') {
          active.blur();
        }
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isTextInputElement(e.target as Element | null)) return;
      clearBlurTimer();
      setOpen(true);
    };

    const handleFocusOut = () => {
      clearBlurTimer();
      focusBlurTimer = window.setTimeout(() => {
        focusBlurTimer = null;
        if (!isTextInputElement(document.activeElement)) {
          sawShrink = false;
          setOpen(false);
        }
      }, 60);
    };

    const handleOrientationChange = () => {
      sawShrink = false;
      window.setTimeout(() => {
        baselineHeight = getViewportHeight();
        if (!isTextInputElement(document.activeElement)) {
          setOpen(false);
        }
      }, 240);
    };

    const vv = window.visualViewport;
    window.addEventListener('focusin', handleFocusIn, true);
    window.addEventListener('focusout', handleFocusOut, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleOrientationChange);
    vv?.addEventListener('resize', handleViewportChange);

    return () => {
      clearBlurTimer();
      window.removeEventListener('focusin', handleFocusIn, true);
      window.removeEventListener('focusout', handleFocusOut, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleOrientationChange);
      vv?.removeEventListener('resize', handleViewportChange);
    };
  }, [isMobile]);

  return isMobile && open;
}
