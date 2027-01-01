import type { SettingsSection, TabKey } from '../../types/vocab';
import type { LapsedSortMode, LapsedTier, LapsedTimeRange } from '../learning/lapsedWords';

export type VocabFilterKey = 'all' | 'lapsed' | 'new' | 'learning' | 'mastered';

export interface StatsViewSnapshot {
  selectedLapsedTiers: LapsedTier[];
}

export interface VocabViewSnapshot {
  filter: VocabFilterKey;
  query: string;
  searchScope?: 'book' | 'all';
  selectedLapsedTiers: LapsedTier[];
  lapsedTimeRange: LapsedTimeRange;
  lapsedSortBy: LapsedSortMode;
  includeMasteredLapsed: boolean;
  maskLapsedMeaning: boolean;
  visibleCount: number;
}

export interface ReturnEntry {
  tab: TabKey;
  settingsSection: SettingsSection;
  scrollTop: number;
  statsSnapshot?: StatsViewSnapshot;
  vocabSnapshot?: VocabViewSnapshot;
}

export const MAX_RETURN_STACK_SIZE = 12;

/** 同一详情既能从首页打开，也能从别的详情进入，层级跟随历史记录。 */
export function getSettingsDepth(route: Pick<ReturnEntry, 'tab' | 'settingsSection'>, state: unknown): number {
  if (route.tab !== 'settings' || route.settingsSection === 'plan') return 0;
  const depth = (state as { settingsDepth?: unknown } | null)?.settingsDepth;
  return typeof depth === 'number' && Number.isSafeInteger(depth) && depth > 0 ? depth : 1;
}

export function isSameRouteTarget(
  a: Pick<ReturnEntry, 'tab' | 'settingsSection'>,
  b: Pick<ReturnEntry, 'tab' | 'settingsSection'>
): boolean {
  if (a.tab !== b.tab) return false;
  if (a.tab === 'settings') {
    return a.settingsSection === b.settingsSection;
  }
  return true;
}

/**
 * 将上下文跳转的来源快照压入返回栈：
 * - 若来源与目标完全相同则忽略
 * - 栈顶若与本次来源路由一致则更新快照（避免重复入栈）
 * - 超出最大深度时丢弃最早一条
 */
export function pushReturnEntry(
  stack: ReturnEntry[],
  from: ReturnEntry,
  to: Pick<ReturnEntry, 'tab' | 'settingsSection'>
): ReturnEntry[] {
  if (isSameRouteTarget(from, to)) {
    return stack;
  }

  const normalizedFrom: ReturnEntry = {
    tab: from.tab,
    settingsSection: from.tab === 'settings' ? from.settingsSection : 'plan',
    scrollTop: Math.max(0, Math.round(from.scrollTop || 0)),
    ...(from.statsSnapshot
      ? { statsSnapshot: { selectedLapsedTiers: [...from.statsSnapshot.selectedLapsedTiers] } }
      : {}),
    ...(from.vocabSnapshot
      ? {
          vocabSnapshot: {
            ...from.vocabSnapshot,
            selectedLapsedTiers: [...from.vocabSnapshot.selectedLapsedTiers],
          },
        }
      : {}),
  };

  const next = stack.slice();
  const top = next[next.length - 1];
  if (top && isSameRouteTarget(top, normalizedFrom)) {
    next[next.length - 1] = normalizedFrom;
  } else {
    next.push(normalizedFrom);
  }

  if (next.length > MAX_RETURN_STACK_SIZE) {
    return next.slice(next.length - MAX_RETURN_STACK_SIZE);
  }
  return next;
}

export function popReturnEntry(stack: ReturnEntry[]): {
  entry: ReturnEntry | null;
  rest: ReturnEntry[];
} {
  if (stack.length === 0) {
    return { entry: null, rest: stack };
  }
  const entry = stack[stack.length - 1];
  return {
    entry,
    rest: stack.slice(0, -1),
  };
}

/**
 * 从 browser history.state 中安全读取 ReturnEntry（用于 Web 端浏览器后退恢复滚动与子状态）
 */
export function extractReturnSnapshotFromHistoryState(state: unknown): ReturnEntry | null {
  if (!state || typeof state !== 'object') return null;
  const candidate = (state as { returnSnapshot?: unknown }).returnSnapshot;
  if (!candidate || typeof candidate !== 'object') return null;
  const obj = candidate as Partial<ReturnEntry>;
  if (
    obj.tab !== 'study' &&
    obj.tab !== 'vocab' &&
    obj.tab !== 'stats' &&
    obj.tab !== 'settings'
  ) {
    return null;
  }
  const scrollTop =
    typeof obj.scrollTop === 'number' && Number.isFinite(obj.scrollTop)
      ? Math.max(0, Math.round(obj.scrollTop))
      : 0;
  return {
    tab: obj.tab,
    settingsSection: obj.settingsSection ?? 'plan',
    scrollTop,
    ...(obj.statsSnapshot ? { statsSnapshot: obj.statsSnapshot } : {}),
    ...(obj.vocabSnapshot ? { vocabSnapshot: obj.vocabSnapshot } : {}),
  };
}
