import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_PRESETS,
  findShortcutPreset,
  assignShortcut,
  formatKeyCode,
  isReservedKeyCode,
  matchesShortcut,
} from '../ui/shortcuts';

describe('keyboard shortcuts utilities', () => {
  it('identifies a preset by its bindings and detects custom shortcuts', () => {
    expect(findShortcutPreset()?.id).toBe('default');
    for (const preset of SHORTCUT_PRESETS) {
      expect(findShortcutPreset({ ...preset.map })).toBe(preset);
    }
    expect(findShortcutPreset({ ...DEFAULT_SHORTCUTS, roots: 'KeyA' })).toBeUndefined();
  });

  it('formats KeyboardEvent codes into readable keycap labels', () => {
    expect(formatKeyCode('Space')).toBe('Space');
    expect(formatKeyCode('KeyR')).toBe('R');
    expect(formatKeyCode('Digit1')).toBe('1');
    expect(formatKeyCode('ArrowLeft')).toBe('←');
    expect(formatKeyCode('Semicolon')).toBe(';');
  });

  it('matches digit shortcuts with numpad equivalents', () => {
    expect(matchesShortcut('Digit2', 'Digit2')).toBe(true);
    expect(matchesShortcut('Numpad2', 'Digit2')).toBe(true);
    expect(matchesShortcut('KeyJ', 'Digit2')).toBe(false);
  });

  it('blocks reserved modifier keys', () => {
    expect(isReservedKeyCode('ShiftLeft')).toBe(true);
    expect(isReservedKeyCode('Tab')).toBe(true);
    expect(isReservedKeyCode('KeyJ')).toBe(false);
  });

  it('auto-swaps conflicting shortcut bindings smoothly', () => {
    const { next, swappedWith } = assignShortcut(DEFAULT_SHORTCUTS, 'rate1', 'KeyR');
    expect(swappedWith).toBe('speak');
    expect(next.rate1).toBe('KeyR');
    expect(next.speak).toBe('Digit1');
  });

  it('includes undo, master, and roots shortcuts by default and swaps cleanly on conflict', () => {
    expect(DEFAULT_SHORTCUTS.undo).toBe('KeyZ');
    expect(DEFAULT_SHORTCUTS.master).toBe('KeyM');
    expect(DEFAULT_SHORTCUTS.roots).toBe('KeyE');
    const { next, swappedWith } = assignShortcut(DEFAULT_SHORTCUTS, 'undo', 'KeyR');
    expect(swappedWith).toBe('speak');
    expect(next.undo).toBe('KeyR');
    expect(next.speak).toBe('KeyZ');

    const masterSwap = assignShortcut(DEFAULT_SHORTCUTS, 'master', 'KeyZ');
    expect(masterSwap.swappedWith).toBe('undo');
    expect(masterSwap.next.master).toBe('KeyZ');
    expect(masterSwap.next.undo).toBe('KeyM');

    const rootsSwap = assignShortcut(DEFAULT_SHORTCUTS, 'roots', 'KeyR');
    expect(rootsSwap.swappedWith).toBe('speak');
    expect(rootsSwap.next.roots).toBe('KeyR');
    expect(rootsSwap.next.speak).toBe('KeyE');
  });
});
