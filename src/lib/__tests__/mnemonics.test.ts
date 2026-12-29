import { describe, expect, it } from 'vitest';
import type { WordItem } from '../../types/vocab';
import {
  appendMnemonicOnWord,
  appendMnemonicsOnWord,
  editActiveMnemonicOnWord,
  getActiveMnemonicIndex,
  getWordMnemonics,
  mergeMnemonicCandidates,
  selectMnemonicOnWord,
} from '../learning/mnemonics';

function makeWord(overrides: Partial<WordItem> = {}): WordItem {
  return {
    id: 'w-1',
    word: 'persistent',
    phonetic: '',
    pos: 'adj.',
    meaning: '坚持不懈的',
    example: '',
    exampleCn: '',
    mnemonic: '词根版',
    mnemonics: ['词根版', '同根词版'],
    activeMnemonicIndex: 0,
    stage: 1,
    ease: 1,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'learning',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('multi-mnemonic selector utilities', () => {
  it('merges and deduplicates mnemonic candidates preserving order', () => {
    const merged = mergeMnemonicCandidates(['词根版', '同根词版'], ['词根版！', '谐音版']);
    expect(merged).toEqual(['词根版', '同根词版', '谐音版']);
  });

  it('cycles active mnemonic index with wrap-around', () => {
    const w = makeWord();
    const next = selectMnemonicOnWord(w, 1, 2000);
    expect(next.activeMnemonicIndex).toBe(1);
    expect(next.mnemonic).toBe('同根词版');

    const wrappedPrev = selectMnemonicOnWord(w, -1, 3000);
    expect(wrappedPrev.activeMnemonicIndex).toBe(1);
    expect(wrappedPrev.mnemonic).toBe('同根词版');
  });

  it('appends personal mnemonic without overwriting built-ins and selects it', () => {
    const w = makeWord();
    const next = appendMnemonicOnWord(w, '我自己的联想', 2000);
    expect(getWordMnemonics(next)).toEqual(['词根版', '同根词版', '我自己的联想']);
    expect(getActiveMnemonicIndex(next)).toBe(2);
    expect(next.mnemonic).toBe('我自己的联想');
  });

  it('appends multiple AI mnemonics deduplicated and activates the first newly added one', () => {
    const w = makeWord();
    const next = appendMnemonicsOnWord(w, ['谐音版', '场景版', '词根版'], 2500);
    expect(getWordMnemonics(next)).toEqual(['词根版', '同根词版', '谐音版', '场景版']);
    expect(getActiveMnemonicIndex(next)).toBe(2);
    expect(next.mnemonic).toBe('谐音版');
  });

  it('edits active mnemonic or removes it when cleared', () => {
    const w = makeWord({ activeMnemonicIndex: 1, mnemonic: '同根词版' });
    const edited = editActiveMnemonicOnWord(w, '修改后的同根词', 2000);
    expect(getWordMnemonics(edited)).toEqual(['词根版', '修改后的同根词']);
    expect(edited.mnemonic).toBe('修改后的同根词');

    const removed = editActiveMnemonicOnWord(edited, '   ', 3000);
    expect(getWordMnemonics(removed)).toEqual(['词根版']);
    expect(removed.activeMnemonicIndex).toBe(0);
    expect(removed.mnemonic).toBe('词根版');
  });
});
