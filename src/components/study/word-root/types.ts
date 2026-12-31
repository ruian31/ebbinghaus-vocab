import type {
  AccentType,
  AiMnemonicConfig,
  DictBookMeta,
  ShortcutMap,
  WordItem,
} from '../../../types/vocab';
import type {
  AnalyzedMorphemePart,
  CognateEntry,
  WordRootAnalysis,
} from '../../../lib/dicts/wordRoots';
import type { LearnerDictEntry } from '../../../lib/dicts/learnerDictBank';
import type { AiWordNuance } from '../../../lib/ai';
import type { MorphemeFamilyResult, WordLookupResult } from '../../../lib/dicts/wordLookup';

export type WordDetailTab = 'dict' | 'roots';

const WORD_DETAIL_TAB_STORAGE_KEY = 'ebbinghaus-word-detail-tab-v1';

export function readPreferredWordDetailTab(): WordDetailTab {
  if (typeof window === 'undefined' || !window.localStorage) return 'dict';
  try {
    const saved = window.localStorage.getItem(WORD_DETAIL_TAB_STORAGE_KEY);
    if (saved === 'roots' || saved === 'dict') return saved;
  } catch {
    // ignore storage errors
  }
  return 'dict';
}

export function savePreferredWordDetailTab(tab: WordDetailTab): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(WORD_DETAIL_TAB_STORAGE_KEY, tab);
  } catch {
    // ignore storage errors
  }
}

export interface WordLookupTarget {
  word: string;
  knownWord?: WordItem;
  initialTab?: WordDetailTab;
}

export interface WordRootSheetProps {
  target: WordLookupTarget;
  accent: AccentType;
  activeBookId: string;
  catalog?: DictBookMeta[];
  installedSet?: Set<string>;
  aiConfig?: AiMnemonicConfig;
  shortcuts?: ShortcutMap;
  onWordAdded?: (word: WordItem) => void;
  onOpenAiSettings?: () => void;
  onClose: () => void;
}

export interface WordRootController {
  activeTab: WordDetailTab;
  tabDirection: number;
  onChangeTab: (tab: WordDetailTab) => void;
  history: WordLookupTarget[];
  currentTarget: WordLookupTarget;
  stageKey: string;
  navDirection: number;
  result: WordLookupResult | null;
  loading: boolean;
  learnerEntry: LearnerDictEntry | null;
  loadingLearnerDict: boolean;
  aiNuance: AiWordNuance | null;
  aiNuanceLoading: boolean;
  aiNuanceError: string | null;
  onGenerateAiNuance: () => void;
  analysis?: WordRootAnalysis;
  hasRootContent: boolean;
  cognates: CognateEntry[];
  otherMnemonics: string[];
  activeMorphemeId: string | null;
  familyResult: MorphemeFamilyResult | null;
  loadingFamily: boolean;
  displayBookIds: string[];
  catalogMap: Map<string, DictBookMeta>;
  activeBookSet: Set<string>;
  installedSet: Set<string>;
  adding: boolean;
  aiReady: boolean;
  aiLoading: boolean;
  aiError: string | null;
  savingToMnemonic: boolean;
  savedToMnemonic: boolean;
  speakKeyLabel: string;
  rootsKeyLabel: string;
  onSelectMorpheme: (morphemeId: string) => void;
  onDrillWord: (word: string) => void;
  onJumpHistory: (index: number) => void;
  onBackOrClose: () => void;
  onAddToVocab: () => void;
  onAiBreakdown: () => void;
  onSaveRootToMnemonic: () => void;
}

export const WORD_TAB_PANEL_VARIANTS = {
  enter: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? 18 : -18,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
    transition: {
      duration: 0.22,
      ease: [0.22, 1, 0.36, 1] as const,
    },
  },
  exit: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? -14 : 14,
    opacity: 0,
    transition: {
      duration: 0.14,
      ease: [0.32, 0.72, 0, 1] as const,
    },
  }),
};

export const WORD_DRILL_STAGE_VARIANTS = {
  enter: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? 32 : -32,
    opacity: direction === 0 ? 1 : 0,
  }),
  center: {
    x: 0,
    opacity: 1,
    transition: {
      duration: 0.24,
      ease: [0.22, 1, 0.36, 1] as const,
    },
  },
  exit: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? -24 : 24,
    opacity: 0,
    transition: {
      duration: 0.18,
      ease: [0.32, 0.72, 0, 1] as const,
    },
  }),
};

export function getMorphemeKindLabel(kind: AnalyzedMorphemePart['kind']): string {
  if (kind === 'prefix') return '前缀';
  if (kind === 'root') return '词根';
  if (kind === 'suffix') return '后缀';
  return '词干';
}

export function getAnalysisSourceLabel(source?: WordRootAnalysis['source']): string | null {
  if (!source || source === 'none') return null;
  if (source === 'ai-saved') return 'AI 拆解';
  if (source === 'bank-ai') return '预置词根库';
  if (source === 'dict-formula') return '词库拆解';
  return '词根引擎';
}

export function getMobileMorphemeChipStyle(
  kind: AnalyzedMorphemePart['kind'],
  selected: boolean
): string {
  if (kind === 'prefix') {
    return selected
      ? 'border-blue-500/70 bg-blue-500/18 text-blue-700 ring-2 ring-blue-500/20 dark:border-blue-400/70 dark:bg-blue-500/24 dark:text-blue-200'
      : 'border-blue-500/30 bg-blue-500/[0.09] text-blue-700 hover:border-blue-500/55 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-300';
  }
  if (kind === 'root') {
    return selected
      ? 'border-violet-500/70 bg-violet-500/18 text-violet-700 ring-2 ring-violet-500/20 dark:border-violet-400/70 dark:bg-violet-500/24 dark:text-violet-200'
      : 'border-violet-500/30 bg-violet-500/[0.09] text-violet-700 hover:border-violet-500/55 dark:border-violet-400/30 dark:bg-violet-500/15 dark:text-violet-300';
  }
  if (kind === 'suffix') {
    return selected
      ? 'border-emerald-500/70 bg-emerald-500/18 text-emerald-700 ring-2 ring-emerald-500/20 dark:border-emerald-400/70 dark:bg-emerald-500/24 dark:text-emerald-200'
      : 'border-emerald-500/30 bg-emerald-500/[0.09] text-emerald-700 hover:border-emerald-500/55 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300';
  }
  return 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]';
}

export function getDesktopMorphemeChipStyle(
  kind: AnalyzedMorphemePart['kind'],
  selected: boolean
): {
  card: string;
  dot: string;
  tag: string;
} {
  if (kind === 'prefix') {
    return {
      card: selected
        ? 'border-sky-500/55 bg-sky-500/[0.14] ring-2 ring-sky-500/20 dark:border-sky-400/60 dark:bg-sky-400/[0.18] dark:ring-sky-400/20'
        : 'border-sky-500/20 bg-sky-500/[0.06] hover:border-sky-500/40 hover:bg-sky-500/[0.1] dark:border-sky-400/20 dark:bg-sky-400/[0.08] dark:hover:border-sky-400/40',
      dot: 'bg-sky-500 dark:bg-sky-400',
      tag: 'text-sky-700 dark:text-sky-300',
    };
  }
  if (kind === 'root') {
    return {
      card: selected
        ? 'border-violet-500/55 bg-violet-500/[0.14] ring-2 ring-violet-500/20 dark:border-violet-400/60 dark:bg-violet-400/[0.18] dark:ring-violet-400/20'
        : 'border-violet-500/20 bg-violet-500/[0.06] hover:border-violet-500/40 hover:bg-violet-500/[0.1] dark:border-violet-400/20 dark:bg-violet-400/[0.08] dark:hover:border-violet-400/40',
      dot: 'bg-violet-500 dark:bg-violet-400',
      tag: 'text-violet-700 dark:text-violet-300',
    };
  }
  if (kind === 'suffix') {
    return {
      card: selected
        ? 'border-emerald-500/55 bg-emerald-500/[0.14] ring-2 ring-emerald-500/20 dark:border-emerald-400/60 dark:bg-emerald-400/[0.18] dark:ring-emerald-400/20'
        : 'border-emerald-500/20 bg-emerald-500/[0.06] hover:border-emerald-500/40 hover:bg-emerald-500/[0.1] dark:border-emerald-400/20 dark:bg-emerald-400/[0.08] dark:hover:border-emerald-400/40',
      dot: 'bg-emerald-500 dark:bg-emerald-400',
      tag: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  return {
    card: 'border-black/[0.08] bg-black/[0.03] dark:border-white/[0.1] dark:bg-white/[0.05]',
    dot: 'bg-[var(--text-muted)]',
    tag: 'text-[var(--text-secondary)]',
  };
}
