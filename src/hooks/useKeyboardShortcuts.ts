import { useEffect } from 'react';
import type { ReviewRating } from '../types/vocab';

interface StudyShortcutHandlers {
  enabled: boolean;
  revealed: boolean;
  onReveal: () => void;
  onSpeak: () => void;
  onRate: (rating: ReviewRating) => void;
}

export function useKeyboardShortcuts({
  enabled,
  revealed,
  onReveal,
  onSpeak,
  onRate,
}: StudyShortcutHandlers) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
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

      if (e.code === 'Space') {
        e.preventDefault();
        if (!revealed) {
          onReveal();
        } else {
          onSpeak();
        }
        return;
      }

      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        onSpeak();
        return;
      }

      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        e.preventDefault();
        if (!revealed) {
          onReveal();
          return;
        }
        onRate(Number(e.key) as ReviewRating);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, revealed, onReveal, onSpeak, onRate]);
}
