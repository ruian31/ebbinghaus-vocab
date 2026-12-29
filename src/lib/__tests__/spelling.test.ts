import { describe, expect, it } from 'vitest';
import {
  buildSpellingEvaluation,
  extractEditableLetters,
  getListeningMaskSegments,
  isEditableSpellChar,
  matchNextSpellingChar,
  recommendSpellingRating,
  shouldAutoAdvanceSpelling,
} from '../learning/spelling';

describe('spelling engine', () => {
  it('identifies editable ASCII letters vs separators', () => {
    expect(isEditableSpellChar('a')).toBe(true);
    expect(isEditableSpellChar('Z')).toBe(true);
    expect(isEditableSpellChar('-')).toBe(false);
    expect(isEditableSpellChar(' ')).toBe(false);
    expect(isEditableSpellChar("'")).toBe(false);
    expect(isEditableSpellChar('ab')).toBe(false);
  });

  it('extracts editable letters from hyphenated words and multi-word phrases', () => {
    expect(extractEditableLetters('well-known')).toEqual([
      'w', 'e', 'l', 'l', 'k', 'n', 'o', 'w', 'n',
    ]);
    expect(extractEditableLetters("o'clock")).toEqual(['o', 'c', 'l', 'o', 'c', 'k']);
    expect(extractEditableLetters('in spite of')).toEqual([
      'i', 'n', 's', 'p', 'i', 't', 'e', 'o', 'f',
    ]);
  });

  it('matches characters case-insensitively and ignores separator inputs', () => {
    expect(matchNextSpellingChar('Ephemeral', 0, 'e')).toBe('correct');
    expect(matchNextSpellingChar('Ephemeral', 0, 'E')).toBe('correct');
    expect(matchNextSpellingChar('Ephemeral', 0, 'a')).toBe('wrong');
    expect(matchNextSpellingChar('well-known', 4, '-')).toBe('ignore');
    expect(matchNextSpellingChar('well-known', 4, ' ')).toBe('ignore');
    expect(matchNextSpellingChar('well-known', 4, 'k')).toBe('correct');
    expect(matchNextSpellingChar('ab', 2, 'c')).toBe('ignore');
  });

  it('builds per-letter evaluation slots with correct, hinted, cursor, wrong, pending, and separators', () => {
    const evalMid = buildSpellingEvaluation(
      'up-to',
      2,
      new Set([1]),
      { editableIndex: 2, char: 'x' }
    );

    expect(evalMid.editableCount).toBe(4);
    expect(evalMid.completedCount).toBe(2);
    expect(evalMid.isComplete).toBe(false);
    expect(evalMid.cursorEditableIndex).toBe(2);
    expect(evalMid.progress).toBe(0.5);

    expect(evalMid.slots).toEqual([
      { kind: 'letter', charIndex: 0, editableIndex: 0, expected: 'u', displayChar: 'u', state: 'correct' },
      { kind: 'letter', charIndex: 1, editableIndex: 1, expected: 'p', displayChar: 'p', state: 'hinted' },
      { kind: 'separator', charIndex: 2, char: '-' },
      { kind: 'letter', charIndex: 3, editableIndex: 2, expected: 't', displayChar: 'x', state: 'wrong' },
      { kind: 'letter', charIndex: 4, editableIndex: 3, expected: 'o', displayChar: null, state: 'pending' },
    ]);

    const evalDone = buildSpellingEvaluation('up-to', 4, new Set());
    expect(evalDone.isComplete).toBe(true);
    expect(evalDone.cursorEditableIndex).toBe(-1);
    expect(evalDone.progress).toBe(1);
  });

  it('computes listening mask segments accurately for words and phrases', () => {
    expect(getListeningMaskSegments('abandon')).toEqual({
      segments: [7],
      totalLetters: 7,
    });
    expect(getListeningMaskSegments('in spite of')).toEqual({
      segments: [2, 5, 2],
      totalLetters: 9,
    });
    expect(getListeningMaskSegments('up-to-date')).toEqual({
      segments: [8],
      totalLetters: 8,
    });
  });

  it('recommends Ebbinghaus rating accurately from objective spelling performance', () => {
    expect(
      recommendSpellingRating({ editableCount: 8, mistakes: 0, hints: 0, skipped: false })
    ).toBe(3);

    expect(
      recommendSpellingRating({ editableCount: 8, mistakes: 1, hints: 0, skipped: false })
    ).toBe(2);

    expect(
      recommendSpellingRating({ editableCount: 8, mistakes: 0, hints: 2, skipped: false })
    ).toBe(2);

    expect(
      recommendSpellingRating({ editableCount: 8, mistakes: 3, hints: 0, skipped: false })
    ).toBe(1);

    expect(
      recommendSpellingRating({ editableCount: 6, mistakes: 0, hints: 3, skipped: false })
    ).toBe(1);

    expect(
      recommendSpellingRating({ editableCount: 8, mistakes: 0, hints: 0, skipped: true })
    ).toBe(1);
  });

  it('only auto-advances on perfect non-skipped spellings when enabled', () => {
    const perfectSummary = {
      wordId: 'w1',
      editableCount: 8,
      mistakes: 0,
      hints: 0,
      perfect: true,
      skipped: false,
      recommendedRating: 3 as const,
    };
    expect(shouldAutoAdvanceSpelling(perfectSummary, true)).toBe(true);
    expect(shouldAutoAdvanceSpelling(perfectSummary, false)).toBe(false);
    expect(
      shouldAutoAdvanceSpelling(
        { ...perfectSummary, mistakes: 1, perfect: false, recommendedRating: 2 },
        true
      )
    ).toBe(false);
    expect(
      shouldAutoAdvanceSpelling(
        { ...perfectSummary, skipped: true, perfect: false, recommendedRating: 1 },
        true
      )
    ).toBe(false);
  });
});
