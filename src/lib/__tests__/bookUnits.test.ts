import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DictBookMeta, UserSettings, WordItem } from '../../types/vocab';
import {
  areActiveBookUnitsEqual,
  buildStudyScopeKey,
  formatActiveBookScopeName,
  formatSelectedUnitsChip,
  getBookUnitsBadgeText,
  groupBookUnitsByVolume,
  makeWordUnitKey,
  mergeWordUnitKeys,
  removeBookUnitKeys,
  setBookSelectedUnitIds,
} from '../dicts/bookUnits';
import { isWordInBook } from '../dicts/dictLoader';
import {
  DEFAULT_SETTINGS,
  buildTodayQueue,
  restorePersistedExtraQueue,
} from '../learning/ebbinghaus';
import { mergeBookState, mergeSyncData } from '../storage/sync';

const SENIOR_1_BOOK: DictBookMeta = {
  id: 'pep-senior-1',
  name: '高一（必修 1-2）',
  category: '高中英语',
  description: '人教版高中英语必修 1 & 2 词汇',
  count: 630,
  file: '/dicts/pep-senior-1.json',
  units: [
    { id: 'b1-u1', volume: '必修 1', name: 'Unit 1', subtitle: 'Friendship', count: 64 },
    { id: 'b1-u2', volume: '必修 1', name: 'Unit 2', subtitle: 'English around the world', count: 60 },
    { id: 'b2-u1', volume: '必修 2', name: 'Unit 1', subtitle: 'Cultural relics', count: 68 },
    { id: 'b2-u2', volume: '必修 2', name: 'Unit 2', subtitle: 'The Olympic Games', count: 53 },
  ],
};

function makeWord(partial: Partial<WordItem> & { id: string; word: string }): WordItem {
  return {
    phonetic: '',
    pos: '',
    meaning: '测试释义',
    example: '',
    exampleCn: '',
    stage: 0,
    ease: 1,
    stabilityHours: 12,
    nextReviewAt: 0,
    lastReviewedAt: null,
    reviewCount: 0,
    lapseCount: 0,
    inSessionRetry: false,
    status: 'new',
    createdAt: 1000,
    updatedAt: 1000,
    ...partial,
  };
}

describe('bookUnits helpers', () => {
  it('groups units by volume while preserving order and counts', () => {
    const groups = groupBookUnitsByVolume(SENIOR_1_BOOK);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      volume: '必修 1',
      railLabel: '必修 1',
      totalCount: 124,
    });
    expect(groups[1]).toMatchObject({
      volume: '必修 2',
      railLabel: '必修 2',
      totalCount: 121,
    });
    expect(getBookUnitsBadgeText(SENIOR_1_BOOK)).toBe('2册 · 4单元');
  });

  it('formats scope names for single unit, full volume, multi-unit, and whole book', () => {
    expect(formatActiveBookScopeName(SENIOR_1_BOOK, [])).toBe('高一（必修 1-2）');
    expect(formatActiveBookScopeName(SENIOR_1_BOOK, ['b1-u1'])).toBe('高一 · 必修 1 Unit 1');
    expect(formatActiveBookScopeName(SENIOR_1_BOOK, ['b1-u1', 'b1-u2'])).toBe('高一 · 必修 1');
    expect(formatActiveBookScopeName(SENIOR_1_BOOK, ['b1-u1', 'b2-u1'])).toBe('高一 · 2单元');
    expect(
      formatActiveBookScopeName(SENIOR_1_BOOK, ['b1-u1', 'b1-u2', 'b2-u1', 'b2-u2'])
    ).toBe('高一（必修 1-2）');

    expect(formatSelectedUnitsChip(SENIOR_1_BOOK, ['b1-u1'])).toBe('必修 1 Unit 1');
    expect(formatSelectedUnitsChip(SENIOR_1_BOOK, ['b1-u1', 'b1-u2'])).toBe('必修 1全册');
    expect(formatSelectedUnitsChip(SENIOR_1_BOOK, ['b1-u1', 'b2-u1'])).toBe('已选 2 单元');
  });

  it('normalizes setBookSelectedUnitIds and scope keys cleanly', () => {
    const step1 = setBookSelectedUnitIds({}, 'pep-senior-1', ['b1-u2', 'b1-u1'], 4);
    expect(step1).toEqual({ 'pep-senior-1': ['b1-u1', 'b1-u2'] });

    // 选满全书自动归一化为空对象（表示整本）
    const allSelected = setBookSelectedUnitIds(
      step1,
      'pep-senior-1',
      ['b1-u1', 'b1-u2', 'b2-u1', 'b2-u2'],
      4
    );
    expect(allSelected).toEqual({});

    expect(buildStudyScopeKey('pep-senior-1', {})).toBe('pep-senior-1');
    expect(buildStudyScopeKey('pep-senior-1', { 'pep-senior-1': ['b1-u2', 'b1-u1'] })).toBe(
      'pep-senior-1|pep-senior-1:b1-u1+b1-u2'
    );
    expect(
      areActiveBookUnitsEqual(
        { 'pep-senior-1': ['b1-u2', 'b1-u1'] },
        { 'pep-senior-1': ['b1-u1', 'b1-u2'] }
      )
    ).toBe(true);
  });

  it('merges and removes word unit keys per book without touching other books', () => {
    const merged = mergeWordUnitKeys(
      [makeWordUnitKey('pep-senior-1', 'b1-u1')],
      [makeWordUnitKey('pep-junior-8', '8a-u1'), makeWordUnitKey('pep-senior-1', 'b1-u1')]
    );
    expect(merged).toEqual(['pep-senior-1::b1-u1', 'pep-junior-8::8a-u1']);

    const afterRemove = removeBookUnitKeys(merged, 'pep-senior-1');
    expect(afterRemove).toEqual(['pep-junior-8::8a-u1']);
  });
});

describe('unit filtering across dictLoader, study queue, and cloud sync', () => {
  const words: WordItem[] = [
    makeWord({
      id: 'dict-survey',
      word: 'survey',
      bookIds: ['pep-senior-1'],
      unitIds: ['pep-senior-1::b1-u1'],
      createdAt: 1001,
    }),
    makeWord({
      id: 'dict-subway',
      word: 'subway',
      bookIds: ['pep-senior-1', 'cet4-core'],
      unitIds: ['pep-senior-1::b1-u2'],
      createdAt: 1002,
    }),
    makeWord({
      id: 'dict-abandon',
      word: 'abandon',
      bookIds: ['cet4-core'],
      createdAt: 1003,
    }),
  ];

  it('filters words accurately by activeBookUnits for single and multi-book modes', () => {
    const unitScope = { 'pep-senior-1': ['b1-u1'] };
    expect(isWordInBook(words[0], 'pep-senior-1', unitScope)).toBe(true);
    expect(isWordInBook(words[1], 'pep-senior-1', unitScope)).toBe(false);
    // 整本未限定单元时全部匹配
    expect(isWordInBook(words[1], 'pep-senior-1', {})).toBe(true);
    // 多书联合：pep-senior-1 仅限 b1-u1，cet4-core 整本 -> subway 通过 cet4-core 匹配
    expect(isWordInBook(words[1], 'cet4-core,pep-senior-1', unitScope)).toBe(true);
    expect(isWordInBook(words[2], 'cet4-core,pep-senior-1', unitScope)).toBe(true);
  });

  it('restricts buildTodayQueue and persisted extra queue restoration to selected units', () => {
    const settings: UserSettings = {
      ...DEFAULT_SETTINGS,
      activeBookId: 'pep-senior-1',
      activeBookUnits: { 'pep-senior-1': ['b1-u1'] },
    };
    const { queue } = buildTodayQueue(words, settings, 0, 0, 10_000);
    expect(queue.map((w) => w.word)).toEqual(['survey']);

    const scopeKey = buildStudyScopeKey(settings.activeBookId, settings.activeBookUnits);
    const restored = restorePersistedExtraQueue(
      {
        mode: 'extra-new',
        bookId: scopeKey,
        studyDayStart: 5000,
        items: [
          { id: 'dict-survey', lastReviewedAt: null },
          { id: 'dict-subway', lastReviewedAt: null },
        ],
      },
      words,
      settings.activeBookId,
      5000,
      10_000,
      settings.activeBookUnits
    );
    expect(restored?.queue.map((w) => w.word)).toEqual(['survey']);

    // 切换单元后旧加练快照自动失效
    const invalidated = restorePersistedExtraQueue(
      {
        mode: 'extra-new',
        bookId: scopeKey,
        studyDayStart: 5000,
        items: [{ id: 'dict-survey', lastReviewedAt: null }],
      },
      words,
      settings.activeBookId,
      5000,
      10_000,
      { 'pep-senior-1': ['b1-u2'] }
    );
    expect(invalidated).toBeNull();
  });

  it('merges word unitIds and book activeBookUnits cleanly during cloud sync', () => {
    const mergedData = mergeSyncData(
      {
        words: [
          makeWord({
            id: 'dict-subway',
            word: 'subway',
            bookIds: ['pep-senior-1'],
            unitIds: ['pep-senior-1::b1-u2'],
            updatedAt: 2000,
          }),
        ],
        reviewLogs: [],
      },
      {
        words: [
          makeWord({
            id: 'dict-subway',
            word: 'subway',
            bookIds: ['pep-junior-7'],
            unitIds: ['pep-junior-7::7b-u3'],
            updatedAt: 3000,
          }),
        ],
        reviewLogs: [],
      }
    );
    expect(mergedData.words[0].unitIds).toEqual(
      expect.arrayContaining(['pep-senior-1::b1-u2', 'pep-junior-7::7b-u3'])
    );

    const syncedState = mergeBookState(
      {
        installedBookIds: ['starter-core', 'pep-senior-1'],
        activeBookId: 'pep-senior-1',
        activeBookUnits: { 'pep-senior-1': ['b1-u1'] },
        bookStateUpdatedAt: 1000,
      },
      {
        installedBookIds: ['starter-core', 'pep-senior-1'],
        activeBookId: 'pep-senior-1',
        activeBookUnits: { 'pep-senior-1': ['b1-u2'], 'removed-book': ['u1'] },
        bookStateUpdatedAt: 2000,
      }
    );
    expect(syncedState.activeBookUnits).toEqual({ 'pep-senior-1': ['b1-u2'] });
  });
});

describe('public/dicts textbook unit metadata integrity', () => {
  it('ensures every unit-enabled textbook JSON matches index.json unit counts with 100% coverage', () => {
    const dictsDir = path.resolve(process.cwd(), 'public/dicts');
    const catalog = JSON.parse(
      fs.readFileSync(path.join(dictsDir, 'index.json'), 'utf8')
    ) as DictBookMeta[];

    const unitBooks = catalog.filter((b) => Array.isArray(b.units) && b.units.length > 0);
    expect(unitBooks.length).toBe(12);

    for (const book of unitBooks) {
      const entries = JSON.parse(
        fs.readFileSync(path.join(dictsDir, path.basename(book.file)), 'utf8')
      ) as Array<{ w: string; u?: string }>;

      const countsByUnit = new Map<string, number>();
      for (const entry of entries) {
        expect(entry.u, `${book.id}:${entry.w} should have unit tag`).toBeTruthy();
        countsByUnit.set(entry.u!, (countsByUnit.get(entry.u!) || 0) + 1);
      }

      let sum = 0;
      for (const unit of book.units!) {
        expect(countsByUnit.get(unit.id)).toBe(unit.count);
        sum += unit.count;
      }
      expect(sum).toBe(entries.length);
      expect(sum).toBe(book.count);
    }
  });
});
