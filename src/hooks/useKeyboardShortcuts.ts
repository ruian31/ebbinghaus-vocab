import { useEffect } from 'react';
import type { ReviewRating, ShortcutMap } from '../types/vocab';
import { DEFAULT_SHORTCUTS, matchesShortcut } from '../lib/shortcuts';

interface StudyShortcutHandlers {
  enabled: boolean;
  revealed: boolean;
  shortcuts: ShortcutMap;
  onReveal: () => void;
  onSpeak: () => void;
  onRate: (rating: ReviewRating) => void;
}

export function useKeyboardShortcuts({
  enabled,
  revealed,
  shortcuts,
  onReveal,
  onSpeak,
  onRate,
}: StudyShortcutHandlers) {
  useEffect(() => {
    if (!enabled) return;

    const activeShortcuts = shortcuts ?? DEFAULT_SHORTCUTS;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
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

      const rateChecks: Array<[string, ReviewRating]> = [
        [activeShortcuts.rate1, 1],
        [activeShortcuts.rate2, 2],
        [activeShortcuts.rate3, 3],
        [activeShortcuts.rate4, 4],
      ];

      for (const [configuredCode, rating] of rateChecks) {
        if (matchesShortcut(e.code, configuredCode)) {
          e.preventDefault();
          if (!revealed) {
            onReveal();
          } else {
            onRate(rating);
          }
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, revealed, shortcuts, onReveal, onSpeak, onRate]);
}
