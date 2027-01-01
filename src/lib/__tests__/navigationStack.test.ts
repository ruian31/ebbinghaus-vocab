import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractReturnSnapshotFromHistoryState,
  getSettingsDepth,
  isSameRouteTarget,
  MAX_RETURN_STACK_SIZE,
  popReturnEntry,
  pushReturnEntry,
  type ReturnEntry,
} from '../ui/navigationStack';
import {
  clearBackInterceptorsForTest,
  dispatchBackIntercept,
  getBackInterceptorCount,
  registerBackInterceptor,
} from '../ui/backInterceptor';

describe('navigationStack contextual return stack', () => {
  it('preserves nested settings depth and treats a direct detail link as the first level', () => {
    const detail = { tab: 'settings', settingsSection: 'sync' } as const;
    expect(getSettingsDepth(detail, null)).toBe(1);
    expect(getSettingsDepth(detail, { settingsDepth: 2, returnSnapshot: {} })).toBe(2);
    expect(getSettingsDepth(detail, { settingsDepth: -1 })).toBe(1);
    expect(getSettingsDepth({ ...detail, settingsSection: 'plan' }, { settingsDepth: 2 })).toBe(0);
    expect(getSettingsDepth({ tab: 'study', settingsSection: 'plan' }, null)).toBe(0);
  });

  it('pushes and pops contextual return entries in LIFO order with snapshots preserved', () => {
    let stack: ReturnEntry[] = [];

    stack = pushReturnEntry(
      stack,
      {
        tab: 'stats',
        settingsSection: 'plan',
        scrollTop: 642.6,
        statsSnapshot: { selectedLapsedTiers: ['stubborn', 'frequent'] },
      },
      { tab: 'vocab', settingsSection: 'plan' }
    );

    stack = pushReturnEntry(
      stack,
      {
        tab: 'vocab',
        settingsSection: 'plan',
        scrollTop: 210,
        vocabSnapshot: {
          filter: 'lapsed',
          query: 'ab',
          selectedLapsedTiers: ['stubborn'],
          lapsedTimeRange: '30d',
          lapsedSortBy: 'severity',
          includeMasteredLapsed: false,
          maskLapsedMeaning: true,
          visibleCount: 60,
        },
      },
      { tab: 'study', settingsSection: 'plan' }
    );

    expect(stack).toHaveLength(2);

    const firstPop = popReturnEntry(stack);
    expect(firstPop.entry?.tab).toBe('vocab');
    expect(firstPop.entry?.scrollTop).toBe(210);
    expect(firstPop.entry?.vocabSnapshot?.filter).toBe('lapsed');
    expect(firstPop.entry?.vocabSnapshot?.maskLapsedMeaning).toBe(true);

    const secondPop = popReturnEntry(firstPop.rest);
    expect(secondPop.entry?.tab).toBe('stats');
    expect(secondPop.entry?.scrollTop).toBe(643);
    expect(secondPop.entry?.statsSnapshot?.selectedLapsedTiers).toEqual(['stubborn', 'frequent']);

    const emptyPop = popReturnEntry(secondPop.rest);
    expect(emptyPop.entry).toBeNull();
    expect(emptyPop.rest).toEqual([]);
  });

  it('ignores jumps whose source and destination routes are identical', () => {
    const stack = pushReturnEntry(
      [],
      { tab: 'settings', settingsSection: 'ai', scrollTop: 120 },
      { tab: 'settings', settingsSection: 'ai' }
    );
    expect(stack).toEqual([]);

    const crossSection = pushReturnEntry(
      [],
      { tab: 'settings', settingsSection: 'ai', scrollTop: 120 },
      { tab: 'settings', settingsSection: 'sync' }
    );
    expect(crossSection).toHaveLength(1);
    expect(crossSection[0]).toEqual({
      tab: 'settings',
      settingsSection: 'ai',
      scrollTop: 120,
    });
  });

  it('caps stack depth at MAX_RETURN_STACK_SIZE and compares route targets accurately', () => {
    let stack: ReturnEntry[] = [];
    for (let i = 0; i < MAX_RETURN_STACK_SIZE + 5; i += 1) {
      const fromTab = i % 2 === 0 ? 'stats' : 'vocab';
      const toTab = i % 2 === 0 ? 'vocab' : 'stats';
      stack = pushReturnEntry(
        stack,
        { tab: fromTab, settingsSection: 'plan', scrollTop: i * 10 },
        { tab: toTab, settingsSection: 'plan' }
      );
    }
    expect(stack).toHaveLength(MAX_RETURN_STACK_SIZE);
    expect(stack[stack.length - 1].scrollTop).toBe((MAX_RETURN_STACK_SIZE + 4) * 10);

    expect(
      isSameRouteTarget(
        { tab: 'stats', settingsSection: 'sync' },
        { tab: 'stats', settingsSection: 'plan' }
      )
    ).toBe(true);
    expect(
      isSameRouteTarget(
        { tab: 'settings', settingsSection: 'ai' },
        { tab: 'settings', settingsSection: 'sync' }
      )
    ).toBe(false);
  });

  it('extracts valid returnSnapshot from history.state and rejects malformed payloads', () => {
    expect(extractReturnSnapshotFromHistoryState(null)).toBeNull();
    expect(extractReturnSnapshotFromHistoryState({ returnSnapshot: { tab: 'invalid' } })).toBeNull();

    const parsed = extractReturnSnapshotFromHistoryState({
      returnSnapshot: {
        tab: 'stats',
        settingsSection: 'plan',
        scrollTop: -20,
        statsSnapshot: { selectedLapsedTiers: ['stalled'] },
      },
    });
    expect(parsed).toEqual({
      tab: 'stats',
      settingsSection: 'plan',
      scrollTop: 0,
      statsSnapshot: { selectedLapsedTiers: ['stalled'] },
    });
  });
});

describe('backInterceptor LIFO modal/overlay registry', () => {
  afterEach(() => {
    clearBackInterceptorsForTest();
  });

  it('dispatches to the most recently registered interceptor first and respects unregistration', () => {
    const order: string[] = [];
    const unregisterOuter = registerBackInterceptor(() => {
      order.push('outer');
    });
    const unregisterInner = registerBackInterceptor(() => {
      order.push('inner');
    });

    expect(getBackInterceptorCount()).toBe(2);
    expect(dispatchBackIntercept()).toBe(true);
    expect(order).toEqual(['inner']);

    unregisterInner();
    expect(dispatchBackIntercept()).toBe(true);
    expect(order).toEqual(['inner', 'outer']);

    unregisterOuter();
    expect(dispatchBackIntercept()).toBe(false);
    expect(getBackInterceptorCount()).toBe(0);
  });

  it('falls through when a top handler explicitly returns false', () => {
    const outerSpy = vi.fn();
    registerBackInterceptor(outerSpy);
    registerBackInterceptor(() => false);

    expect(dispatchBackIntercept()).toBe(true);
    expect(outerSpy).toHaveBeenCalledTimes(1);
  });
});
