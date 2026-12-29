import { useEffect } from 'react';
import type { ReviewRating, ShortcutMap } from '../../types/vocab';
import { DEFAULT_SHORTCUTS, matchesShortcut } from '../../lib/ui/shortcuts';

interface StudyShortcutHandlers {
  enabled: boolean;
  /** 拼写默写未揭晓阶段禁用单键快捷键（保留 Ctrl/Cmd+Z 撤销） */
  disableSingleKeyShortcuts?: boolean;
  hasCurrentWord: boolean;
  revealed: boolean;
  canUndo: boolean;
  shortcuts: ShortcutMap;
  onReveal: () => void;
  onSpeak: () => void;
  onUndo: () => void;
  onMaster: () => void;
  onOpenRoots?: () => void;
  onRate: (rating: ReviewRating) => void;
  /** 拼写模式揭晓后按 Enter 一键确认系统推荐评分 */
  onConfirmSuggested?: () => void;
}

export function useKeyboardShortcuts({
  enabled,
  disableSingleKeyShortcuts = false,
  hasCurrentWord,
  revealed,
  canUndo,
  shortcuts,
  onReveal,
  onSpeak,
  onUndo,
  onMaster,
  onOpenRoots,
  onRate,
  onConfirmSuggested,
}: StudyShortcutHandlers) {
  useEffect(() => {
    if (!enabled) return;

    const activeShortcuts = shortcuts ?? DEFAULT_SHORTCUTS;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }

      // 始终支持标准 Ctrl+Z / Cmd+Z 撤销（含本轮完成页与拼写模式）
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === 'KeyZ') {
        const target = e.target as HTMLElement | null;
        const isEditable =
          target &&
          (target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable ||
            (target.tagName === 'INPUT' && !disableSingleKeyShortcuts));
        if (!isEditable && canUndo) {
          e.preventDefault();
          onUndo();
        }
        return;
      }

      if (disableSingleKeyShortcuts) {
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (activeShortcuts.undo && matchesShortcut(e.code, activeShortcuts.undo)) {
        if (canUndo) {
          e.preventDefault();
          onUndo();
        }
        return;
      }

      if (!hasCurrentWord) return;

      if (matchesShortcut(e.code, activeShortcuts.reveal)) {
        e.preventDefault();
        if (!revealed) {
          onReveal();
        } else {
          onSpeak();
        }
        return;
      }

      if (matchesShortcut(e.code, activeShortcuts.speak)) {
        e.preventDefault();
        onSpeak();
        return;
      }

      if (activeShortcuts.master && matchesShortcut(e.code, activeShortcuts.master)) {
        e.preventDefault();
        onMaster();
        return;
      }

      if (
        revealed &&
        onOpenRoots &&
        activeShortcuts.roots &&
        matchesShortcut(e.code, activeShortcuts.roots)
      ) {
        e.preventDefault();
        onOpenRoots();
        return;
      }

      if (
        revealed &&
        onConfirmSuggested &&
        (e.code === 'Enter' || e.code === 'NumpadEnter')
      ) {
        e.preventDefault();
        onConfirmSuggested();
        return;
      }

      const rateChecks: Array<[string, ReviewRating]> = [
        [activeShortcuts.rate1, 1],
        [activeShortcuts.rate2, 2],
        [activeShortcuts.rate3, 3],
        [activeShortcuts.rate4, 4],
      ];

      for (const [configuredCode, rating] of rateChecks) {
        if (matchesShortcut(e.code, configuredCode)) {
          e.preventDefault();
          if (revealed) {
            onRate(rating);
          }
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    enabled,
    disableSingleKeyShortcuts,
    hasCurrentWord,
    revealed,
    canUndo,
    shortcuts,
    onReveal,
    onSpeak,
    onUndo,
    onMaster,
    onOpenRoots,
    onRate,
    onConfirmSuggested,
  ]);
}
