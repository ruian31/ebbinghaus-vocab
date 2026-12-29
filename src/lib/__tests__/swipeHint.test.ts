import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SHORTCUTS } from '../ui/shortcuts';
import {
  SWIPE_HINT_STORAGE_KEY,
  formatRatingShortcutHint,
  markSwipeHintDismissed,
  resetSwipeHintState,
  shouldShowSwipeHint,
  type SwipeHintStorage,
} from '../ui/swipeHint';

function createMemoryStorage(): SwipeHintStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

describe('swipeHint state & shortcut formatting', () => {
  afterEach(() => {
    resetSwipeHintState(null);
  });

  it('defaults to showing the swipe hint before dismissal', () => {
    const storage = createMemoryStorage();
    expect(shouldShowSwipeHint(storage)).toBe(true);
  });

  it('persists permanent dismissal to storage', () => {
    const storage = createMemoryStorage();
    markSwipeHintDismissed(storage);

    expect(storage.map.get(SWIPE_HINT_STORAGE_KEY)).toBe('dismissed');
    expect(shouldShowSwipeHint(storage)).toBe(false);
  });

  it('reads dismissed state from existing storage across fresh memory state', () => {
    const storage = createMemoryStorage();
    storage.setItem(SWIPE_HINT_STORAGE_KEY, 'dismissed');

    resetSwipeHintState(null);
    expect(shouldShowSwipeHint(storage)).toBe(false);
  });

  it('falls back to in-memory dismissal when storage throws', () => {
    const throwingStorage: SwipeHintStorage = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };

    expect(shouldShowSwipeHint(throwingStorage)).toBe(true);
    markSwipeHintDismissed(throwingStorage);
    expect(shouldShowSwipeHint(throwingStorage)).toBe(false);
  });

  it('formats default numeric rating shortcuts concisely as 1–4', () => {
    expect(formatRatingShortcutHint(DEFAULT_SHORTCUTS)).toBe('1–4');
    expect(formatRatingShortcutHint(undefined)).toBe('1–4');
  });

  it('formats custom rating shortcuts as slash-separated labels', () => {
    expect(
      formatRatingShortcutHint({
        ...DEFAULT_SHORTCUTS,
        rate1: 'KeyA',
        rate2: 'KeyS',
        rate3: 'KeyD',
        rate4: 'KeyF',
      })
    ).toBe('A/S/D/F');
  });
});
