import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  BookmarkPlus,
  BookPlus,
  Check,
  GitBranch,
  Loader2,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { toast } from '@/components/ui/Toast';
import type { AccentType, AiMnemonicConfig, DictBookMeta, ShortcutMap, WordItem } from '../../types/vocab';
import { DEFAULT_AI_CONFIG, isAiConfigReady } from '../../lib/aiMnemonic';
import { generateAiWordRootAnalysis } from '../../lib/aiWordRoot';
import { parseActiveBookIds } from '../../lib/dictLoader';
import { sortBookIdsForDisplay } from '../../lib/globalSearch';
import { SHEET_EXIT_TRANSITION, refreshNestedGlass } from '../../lib/motion';
import { triggerHapticImpact, triggerHapticNotification } from '../../lib/native';
import { DEFAULT_SHORTCUTS, formatKeyCode, matchesShortcut } from '../../lib/shortcuts';
import { speakWord } from '../../lib/speech';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import {
  buildWordRootAnalysis,
  formatRootAnalysisAsMnemonic,
  formatWordMeaningPreview,
  type AnalyzedMorphemePart,
} from '../../lib/wordRoots';
import {
  addLookupResultToVocab,
  findMorphemeFamilyWords,
  findMorphemeFamilyWordsSync,
  lookupWordWithRoots,
  lookupWordWithRootsSync,
  persistAiRootMnemonicToWord,
  persistAiWordRootAnalysis,
  type MorphemeFamilyResult,
  type WordLookupResult,
} from '../../lib/wordLookup';
import { useAnchoredModal } from '../../hooks/useAnchoredModal';
import { useBackInterceptor } from '../../hooks/useBackInterceptor';
import { useGlassReady } from '../../hooks/useGlassReady';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useMobileResizableSheet } from '../../hooks/useMobileResizableSheet';
import { ModalBackdrop } from '../ui/ModalBackdrop';
import { BookBadgeList } from '../vocab/BookBadgeList';
import {
  DesktopWordRootModal,
  WORD_DRILL_STAGE_VARIANTS,
} from './DesktopWordRootModal';

export interface WordLookupTarget {
  word: string;
  knownWord?: WordItem;
}

interface WordRootSheetProps {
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

function getMorphemeChipStyle(kind: AnalyzedMorphemePart['kind'], selected: boolean): string {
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

function getMorphemeKindLabel(kind: AnalyzedMorphemePart['kind']): string {
  if (kind === 'prefix') return '前缀';
  if (kind === 'root') return '词根';
  if (kind === 'suffix') return '后缀';
  return '词干';
}

export function WordRootSheet({
  target,
  accent,
  activeBookId,
  catalog = [],
  installedSet: installedSetProp,
  aiConfig = DEFAULT_AI_CONFIG,
  shortcuts = DEFAULT_SHORTCUTS,
  onWordAdded,
  onOpenAiSettings,
  onClose,
}: WordRootSheetProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const mobileGlass = glass && isMobile;
  const safeShortcuts = shortcuts ?? DEFAULT_SHORTCUTS;
  const speakKeyLabel = safeShortcuts.speak ? formatKeyCode(safeShortcuts.speak) : '';
  const rootsKeyLabel = safeShortcuts.roots ? formatKeyCode(safeShortcuts.roots) : '';

  const initialSyncRef = useRef<{
    result: WordLookupResult | null;
    activeMorphemeId: string | null;
    familyResult: MorphemeFamilyResult | null;
    familyKey: string | null;
  } | null>(null);
  if (initialSyncRef.current === null) {
    const syncResult = lookupWordWithRootsSync(target.word, target.knownWord);
    const syncMorphemeId = syncResult?.analysis.explorableMorphemeIds[0] ?? null;
    const syncFamily =
      syncResult && syncMorphemeId
        ? findMorphemeFamilyWordsSync(syncMorphemeId, syncResult.word)
        : undefined;
    initialSyncRef.current = {
      result: syncResult,
      activeMorphemeId: syncMorphemeId,
      familyResult: syncFamily ?? null,
      familyKey:
        syncResult && syncMorphemeId && syncFamily !== undefined
          ? `${syncResult.word}::${syncMorphemeId}`
          : null,
    };
  }

  const [history, setHistory] = useState<WordLookupTarget[]>([target]);
  const [navDirection, setNavDirection] = useState(0);
  const [result, setResult] = useState<WordLookupResult | null>(() => initialSyncRef.current!.result);
  const [loading, setLoading] = useState(() => !initialSyncRef.current!.result);
  const [activeMorphemeId, setActiveMorphemeId] = useState<string | null>(
    () => initialSyncRef.current!.activeMorphemeId
  );
  const [familyResult, setFamilyResult] = useState<MorphemeFamilyResult | null>(
    () => initialSyncRef.current!.familyResult
  );
  const [loadingFamily, setLoadingFamily] = useState(false);
  const [desktopEntered, setDesktopEntered] = useState(() => isMobile);
  const [adding, setAdding] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [savingToMnemonic, setSavingToMnemonic] = useState(false);
  const [savedToMnemonic, setSavedToMnemonic] = useState(false);

  const currentTarget = history[history.length - 1] ?? target;
  const stageKey = `${history.length}:${currentTarget.word.toLowerCase()}`;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const prevTargetRef = useRef(target);
  const loadedTargetRef = useRef<WordLookupTarget | null>(
    initialSyncRef.current.result ? target : null
  );
  const loadedFamilyKeyRef = useRef<string | null>(initialSyncRef.current.familyKey);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);

  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 16,
    disabled: isMobile,
    onEntered: () => {
      setDesktopEntered(true);
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });

  const mobileSheet = useMobileResizableSheet({
    enabled: isMobile,
    storageKey: 'ebbinghaus-word-root-sheet-ratio-v1',
    minRatio: 0.46,
    defaultRatio: 0.68,
    maxRatio: 0.9,
    dismissRatio: 0.3,
    onClose,
  });

  const sheetEntered = isMobile ? mobileSheet.hasEntered : desktopEntered;

  const applySyncTransitionForTarget = useCallback((nextTarget: WordLookupTarget): boolean => {
    const syncRes = lookupWordWithRootsSync(nextTarget.word, nextTarget.knownWord);
    if (!syncRes) {
      loadedTargetRef.current = null;
      loadedFamilyKeyRef.current = null;
      setLoading(true);
      setResult(null);
      setActiveMorphemeId(null);
      setFamilyResult(null);
      setLoadingFamily(false);
      setAiError(null);
      setSavedToMnemonic(false);
      return false;
    }
    const nextMorphemeId = syncRes.analysis.explorableMorphemeIds[0] ?? null;
    const syncFamily = nextMorphemeId
      ? findMorphemeFamilyWordsSync(nextMorphemeId, syncRes.word)
      : undefined;
    loadedTargetRef.current = nextTarget;
    loadedFamilyKeyRef.current =
      nextMorphemeId && syncFamily !== undefined ? `${syncRes.word}::${nextMorphemeId}` : null;
    setResult(syncRes);
    setActiveMorphemeId(nextMorphemeId);
    setFamilyResult(syncFamily ?? null);
    setLoadingFamily(false);
    setLoading(false);
    setAiError(null);
    setSavedToMnemonic(false);
    return true;
  }, []);

  // 外部 target 变更时重置历史栈（跳过首帧冗余更新）
  useEffect(() => {
    if (prevTargetRef.current === target) return;
    prevTargetRef.current = target;
    setNavDirection(0);
    setHistory([target]);
  }, [target]);

  const handleBackOrClose = useCallback(() => {
    if (history.length > 1) {
      triggerHapticImpact('light');
      const prevTarget = history[history.length - 2];
      setNavDirection(-1);
      if (prevTarget) {
        applySyncTransitionForTarget(prevTarget);
      }
      setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
      return;
    }
    onClose();
  }, [history, onClose, applySyncTransitionForTarget]);

  useBackInterceptor(true, handleBackOrClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        handleBackOrClose();
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Backspace' && history.length > 1) {
        e.preventDefault();
        handleBackOrClose();
        return;
      }

      if (safeShortcuts.roots && matchesShortcut(e.code, safeShortcuts.roots)) {
        e.preventDefault();
        onClose();
        return;
      }

      if (safeShortcuts.speak && matchesShortcut(e.code, safeShortcuts.speak) && result?.word) {
        e.preventDefault();
        void speakWord(result.word, accent);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleBackOrClose, history.length, safeShortcuts, onClose, result?.word, accent]);

  // 查询当前目标词（优先命中内存同步快路径，避免首帧及串查时骨架屏闪烁）
  useEffect(() => {
    if (loadedTargetRef.current === currentTarget) return;

    const syncRes = lookupWordWithRootsSync(currentTarget.word, currentTarget.knownWord);
    if (syncRes) {
      const nextMorphemeId = syncRes.analysis.explorableMorphemeIds[0] ?? null;
      const syncFamily = nextMorphemeId
        ? findMorphemeFamilyWordsSync(nextMorphemeId, syncRes.word)
        : undefined;
      loadedTargetRef.current = currentTarget;
      loadedFamilyKeyRef.current =
        nextMorphemeId && syncFamily !== undefined ? `${syncRes.word}::${nextMorphemeId}` : null;
      setResult(syncRes);
      setActiveMorphemeId(nextMorphemeId);
      setFamilyResult(syncFamily ?? null);
      setLoadingFamily(false);
      setLoading(false);
      setAiError(null);
      setSavedToMnemonic(false);
      return;
    }

    let cancelled = false;
    loadedTargetRef.current = null;
    loadedFamilyKeyRef.current = null;
    setLoading(true);
    setAiError(null);
    setSavedToMnemonic(false);
    setFamilyResult(null);

    void lookupWordWithRoots(currentTarget.word, currentTarget.knownWord)
      .then((res) => {
        if (cancelled) return;
        const nextMorphemeId = res.analysis.explorableMorphemeIds[0] ?? null;
        const syncFamily = nextMorphemeId
          ? findMorphemeFamilyWordsSync(nextMorphemeId, res.word)
          : undefined;
        loadedTargetRef.current = currentTarget;
        loadedFamilyKeyRef.current =
          nextMorphemeId && syncFamily !== undefined ? `${res.word}::${nextMorphemeId}` : null;
        setResult(res);
        setActiveMorphemeId(nextMorphemeId);
        if (syncFamily !== undefined) {
          setFamilyResult(syncFamily);
          setLoadingFamily(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentTarget]);

  // 查询当前选中词根/词缀的同族词：
  // 缓存已热时同步秒出；首次冷启动需扫描 IndexedDB / 词典 JSON 时延后至抽屉入场动画结束后再执行，
  // 彻底避免滑升至顶部附近时阻塞主线程与二次重排闪烁。
  useEffect(() => {
    if (!activeMorphemeId || !result) {
      loadedFamilyKeyRef.current = null;
      setFamilyResult(null);
      setLoadingFamily(false);
      return;
    }

    const familyKey = `${result.word}::${activeMorphemeId}`;
    if (loadedFamilyKeyRef.current === familyKey) {
      return;
    }

    const syncFamily = findMorphemeFamilyWordsSync(activeMorphemeId, result.word);
    if (syncFamily !== undefined) {
      loadedFamilyKeyRef.current = familyKey;
      setFamilyResult(syncFamily);
      setLoadingFamily(false);
      return;
    }

    if (!sheetEntered) {
      return;
    }

    let cancelled = false;
    const spinnerTimer = window.setTimeout(() => {
      if (!cancelled) setLoadingFamily(true);
    }, 80);

    void findMorphemeFamilyWords(activeMorphemeId, result.word)
      .then((fam) => {
        if (cancelled) return;
        loadedFamilyKeyRef.current = familyKey;
        setFamilyResult(fam);
      })
      .finally(() => {
        window.clearTimeout(spinnerTimer);
        if (!cancelled) setLoadingFamily(false);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(spinnerTimer);
    };
  }, [activeMorphemeId, result?.word, sheetEntered]);

  const handleDrillWord = useCallback(
    (nextWord: string) => {
      const cleaned = nextWord.trim();
      if (!cleaned) return;
      const top = history[history.length - 1];
      if (top && top.word.toLowerCase() === cleaned.toLowerCase()) return;
      triggerHapticImpact('light');
      const nextTarget: WordLookupTarget = { word: cleaned };
      setNavDirection(1);
      applySyncTransitionForTarget(nextTarget);
      setHistory((prev) => [...prev.slice(-11), nextTarget]);
    },
    [history, applySyncTransitionForTarget]
  );

  const handleJumpHistory = useCallback(
    (index: number) => {
      if (index < 0 || index >= history.length - 1) return;
      const targetEntry = history[index];
      setNavDirection(-1);
      if (targetEntry) {
        applySyncTransitionForTarget(targetEntry);
      }
      setHistory((prev) => prev.slice(0, index + 1));
    },
    [history, applySyncTransitionForTarget]
  );

  const handleSelectMorpheme = useCallback((morphemeId: string) => {
    triggerHapticImpact('light');
    setActiveMorphemeId((prev) => (prev === morphemeId ? null : morphemeId));
  }, []);

  const handleAddToVocab = useCallback(async () => {
    if (!result || adding || result.existingWord) return;
    setAdding(true);
    try {
      const added = await addLookupResultToVocab(result, activeBookId);
      setResult((prev) =>
        prev
          ? {
              ...prev,
              existingWord: added,
              dictionarySource: 'local-vocab',
            }
          : prev
      );
      onWordAdded?.(added);
      triggerHapticNotification('success');
      toast.success(`已将「${added.word}」加入词库`);
    } catch {
      toast.error('加入词库失败，请稍后重试');
    } finally {
      setAdding(false);
    }
  }, [result, adding, activeBookId, onWordAdded]);

  const handleAiBreakdown = useCallback(async () => {
    if (!result || aiLoading) return;
    if (!isAiConfigReady(aiConfig)) {
      if (onOpenAiSettings) {
        onClose();
        onOpenAiSettings();
      } else {
        toast.info('请先在「设置 → AI 助记」中配置模型与 API Key');
      }
      return;
    }

    setAiLoading(true);
    setAiError(null);
    setSavedToMnemonic(false);
    try {
      const generated = await generateAiWordRootAnalysis(
        {
          word: result.word,
          phonetic: result.phonetic,
          pos: result.pos,
          meaning: result.meaning || result.word,
        },
        aiConfig
      );
      const saved = (await persistAiWordRootAnalysis(generated.analysis)) ?? generated.analysis;
      const nextAnalysis = buildWordRootAnalysis(result.word, result.mnemonics, saved);
      setResult((prev) =>
        prev
          ? {
              ...prev,
              analysis: nextAnalysis,
            }
          : prev
      );
      setActiveMorphemeId(nextAnalysis.explorableMorphemeIds[0] ?? null);
      toast.success('AI 词根词缀拆解已生成并同步保存');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI 拆解失败，请稍后重试');
    } finally {
      setAiLoading(false);
    }
  }, [result, aiLoading, aiConfig, onOpenAiSettings, onClose]);

  const handleSaveRootToMnemonic = useCallback(async () => {
    if (!result?.existingWord || !result.analysis || savingToMnemonic || savedToMnemonic) return;
    const text = formatRootAnalysisAsMnemonic(result.analysis).trim();
    if (!text) return;
    setSavingToMnemonic(true);
    try {
      const updated = await persistAiRootMnemonicToWord(result.existingWord.id, text);
      if (updated) {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                existingWord: updated,
                mnemonics: [text, ...prev.mnemonics.filter((m) => m !== text)],
              }
            : prev
        );
        setSavedToMnemonic(true);
        onWordAdded?.(updated);
        toast.success('已同步添加到该词的助记');
      }
    } catch {
      toast.error('存入助记失败，请稍后重试');
    } finally {
      setSavingToMnemonic(false);
    }
  }, [result, savingToMnemonic, savedToMnemonic, onWordAdded]);

  const aiReady = isAiConfigReady(aiConfig);
  const installedSet = useMemo(() => installedSetProp ?? new Set<string>(), [installedSetProp]);
  const catalogMap = useMemo(() => new Map(catalog.map((b) => [b.id, b])), [catalog]);
  const activeBookSet = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    if (!parsed) return new Set(installedSet);
    return new Set(parsed);
  }, [activeBookId, installedSet]);
  const displayBookIds = useMemo(
    () =>
      result?.bookIds && result.bookIds.length > 0
        ? sortBookIdsForDisplay(result.bookIds, activeBookSet, installedSet)
        : [],
    [result?.bookIds, activeBookSet, installedSet]
  );
  const analysis = result?.analysis;
  const hasRootContent = Boolean(
    analysis &&
      (analysis.parts.length > 0 || analysis.logic.trim() || analysis.etymology?.trim())
  );
  const cognates = analysis?.cognates ?? [];
  const otherMnemonics = (result?.mnemonics ?? []).filter(
    (m) =>
      m &&
      m !== analysis?.rawFormula &&
      !m.startsWith('同根词：') &&
      !m.startsWith('同根词:') &&
      !m.startsWith('高频搭配：') &&
      !m.startsWith('高频搭配:')
  );

  const modalBody = (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Mobile Drag Handle */}
      {isMobile && (
        <div
          data-sheet-handle="true"
          className="flex shrink-0 touch-none items-center justify-center pt-2.5 pb-1 cursor-grab active:cursor-grabbing"
          {...mobileSheet.dragHandlers}
        >
          <span className="h-1 w-10 rounded-full bg-black/15 dark:bg-white/20" />
        </div>
      )}

      {/* Top Header */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2 px-5 ${
          isMobile ? 'pt-1.5 pb-3' : 'pt-4 pb-3'
        } border-b border-[var(--border-subtle)]`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {history.length > 1 ? (
            <button
              type="button"
              onClick={handleBackOrClose}
              className="inline-flex h-7 items-center justify-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)]/80 px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="text-trim">返回</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-secondary)]">
              <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="text-trim">词根词缀与释义</span>
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭查词抽屉"
          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-black/6 hover:text-[var(--text-primary)] dark:hover:bg-white/10 active:scale-90 transition cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Content with Push/Pop Navigation Animation */}
      <div className="relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden">
        <AnimatePresence initial={false} custom={navDirection}>
          <motion.div
            key={stageKey}
            custom={navDirection}
            variants={WORD_DRILL_STAGE_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            style={{
              paddingBottom: Math.max(24, mobileSheet.bottomScrollPad + 20),
              contain: 'layout style',
            }}
            className="col-start-1 row-start-1 h-full min-h-0 w-full overflow-y-auto overscroll-contain px-5 py-4 space-y-4 will-change-transform"
          >
        {loading || !result ? (
          <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            <span>正在检索词根词缀与释义…</span>
          </div>
        ) : (
          <>
            {/* Word Identity & Translation */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[22px] font-bold tracking-[-0.02em] leading-tight text-[var(--text-primary)] break-words">
                    {result.word}
                  </h3>
                  {result.phonetic && (
                    <span className="font-mono text-[12.5px] text-[var(--text-muted)]">
                      {result.phonetic}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void speakWord(result.word, accent)}
                    aria-label={`朗读 ${result.word}`}
                    title="朗读发音"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 text-[var(--text-secondary)] hover:border-[var(--accent)]/40 hover:text-[var(--accent)] active:scale-90 transition cursor-pointer"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {result.matchedLemma &&
                  result.queryWord.toLowerCase() !== result.word.toLowerCase() && (
                    <p className="mt-1 text-[11.5px] text-[var(--text-muted)]">
                      由例句词形 <span className="font-mono text-[var(--text-secondary)]">{result.queryWord}</span> 自动还原原型
                    </p>
                  )}

                {result.meaning ? (
                  <p className="mt-2 text-[14.5px] font-medium leading-relaxed text-[var(--text-primary)]">
                    {result.pos ? (
                      <span className="mr-1.5 inline-block rounded bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-[var(--text-secondary)]">
                        {result.pos}
                      </span>
                    ) : null}
                    {result.meaning}
                  </p>
                ) : (
                  <p className="mt-2 text-[13px] text-[var(--text-muted)]">
                    本地离线词典暂未收录该词释义，已自动尝试下方词根词缀拆解。
                  </p>
                )}

                {displayBookIds.length > 0 && (
                  <div className="mt-2.5">
                    <BookBadgeList
                      bookIds={displayBookIds}
                      catalogMap={catalogMap}
                      activeBookSet={activeBookSet}
                      installedSet={installedSet}
                      maxVisible={4}
                      compact
                      showPrefixIcon
                    />
                  </div>
                )}
              </div>

              {/* Add to Vocab Button */}
              {result.existingWord ? (
                <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>已在词库</span>
                </span>
              ) : result.meaning ? (
                <button
                  type="button"
                  disabled={adding}
                  onClick={() => void handleAddToVocab()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-white shadow-xs hover:opacity-92 active:scale-95 disabled:opacity-50 transition cursor-pointer"
                >
                  {adding ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BookPlus className="h-3.5 w-3.5" />
                  )}
                  <span>加入词库</span>
                </button>
              ) : null}
            </div>

            {/* Structured Root & Affix Breakdown */}
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/65 dark:bg-white/[0.03] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                  <span>词根词缀拆解</span>
                  {analysis && analysis.source !== 'none' && (
                    <span className="rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-normal text-[var(--text-muted)]">
                      {analysis.source === 'ai-saved'
                        ? 'AI 拆解'
                        : analysis.source === 'bank-ai'
                        ? '预置词根库'
                        : analysis.source === 'dict-formula'
                        ? '词库拆解'
                        : '词根引擎'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {hasRootContent &&
                    (analysis?.source === 'ai-saved' || analysis?.source === 'bank-ai') &&
                    result.existingWord && (
                      <button
                        type="button"
                        disabled={savingToMnemonic || savedToMnemonic}
                        onClick={() => void handleSaveRootToMnemonic()}
                        title="可选：将此拆解复制一条到闪卡助记中"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/80 px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 disabled:opacity-60 transition cursor-pointer"
                      >
                        {savedToMnemonic ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : savingToMnemonic ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <BookmarkPlus className="h-3 w-3" />
                        )}
                        <span>{savedToMnemonic ? '已存入助记' : '存入助记'}</span>
                      </button>
                    )}
                  {aiReady && (
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void handleAiBreakdown()}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent)] hover:opacity-90 active:scale-95 disabled:opacity-50 transition cursor-pointer"
                    >
                      {aiLoading ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      <span>
                        {aiLoading
                          ? '拆解中…'
                          : analysis?.source === 'ai-saved'
                          ? '重新拆解'
                          : 'AI 拆解'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {analysis && hasRootContent ? (
                <>
                  {analysis.parts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {analysis.parts.map((part, idx) => {
                        const clickable = Boolean(part.morphemeId);
                        const isSelected = Boolean(
                          part.morphemeId && part.morphemeId === activeMorphemeId
                        );
                        return (
                          <div key={`${part.text}-${idx}`} className="inline-flex items-center gap-1.5">
                            {idx > 0 && (
                              <span className="text-[12px] font-bold text-[var(--text-muted)]">+</span>
                            )}
                            <button
                              type="button"
                              disabled={!clickable}
                              onClick={() => {
                                if (!part.morphemeId) return;
                                triggerHapticImpact('light');
                                setActiveMorphemeId((prev) =>
                                  prev === part.morphemeId ? null : part.morphemeId!
                                );
                              }}
                              title={clickable ? '点击查看该词根/词缀的同族词' : undefined}
                              className={`rounded-xl border px-2.5 py-1.5 text-left transition ${getMorphemeChipStyle(
                                part.kind,
                                isSelected
                              )} ${clickable ? 'cursor-pointer active:scale-95' : 'cursor-default'}`}
                            >
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-[13px] font-bold leading-none">
                                  {part.text}
                                </span>
                                <span className="text-[10.5px] opacity-75">
                                  {getMorphemeKindLabel(part.kind)}
                                </span>
                              </div>
                              <div className="mt-1 text-[11.5px] leading-snug text-[var(--text-primary)] opacity-90">
                                {part.meaning}
                              </div>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {analysis.logic && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 dark:bg-black/20 px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                      <span className="mr-1 font-medium text-[var(--text-primary)]">推导：</span>
                      {analysis.logic}
                    </div>
                  )}

                  {analysis.etymology && analysis.etymology !== analysis.logic && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/65 dark:bg-black/15 px-3 py-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                      <span className="mr-1 font-medium text-[var(--text-primary)]">词源：</span>
                      {analysis.etymology}
                    </div>
                  )}

                  {analysis.curatedMnemonic && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/65 dark:bg-black/15 px-3 py-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                      <span className="mr-1 font-medium text-[var(--text-primary)]">精选助记：</span>
                      {analysis.curatedMnemonic}
                    </div>
                  )}

                  {analysis.explorableMorphemeIds.length > 0 && (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      提示：点击上方带色词根或词缀块，可展开同根/同缀词族并继续点词串查。
                    </p>
                  )}
                </>
              ) : (
                <div className="space-y-2 text-[12.5px] text-[var(--text-muted)]">
                  <p>
                    该词属于基础根词或暂无现成词根拆分。
                    {otherMnemonics[0] ? `可参考记忆法：「${otherMnemonics[0]}」` : ''}
                  </p>
                  {!aiReady && onOpenAiSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAiSettings();
                      }}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>配置 AI 助记可对任意生词实时生成词根拆解 →</span>
                    </button>
                  )}
                </div>
              )}

              {aiError && (
                <p className="text-[12px] text-rose-600 dark:text-rose-400">{aiError}</p>
              )}
            </section>

            {/* Cognates from dictionary `同根词：` */}
            {cognates.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
                  <span>同根衍生词</span>
                  <span className="font-normal text-[var(--text-muted)]">点击直接查词</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {cognates.slice(0, 8).map((c) => (
                    <button
                      key={c.word}
                      type="button"
                      onClick={() => handleDrillWord(c.word)}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 dark:bg-white/[0.04] px-3 py-2 text-left hover:border-[var(--accent)]/45 active:scale-[0.98] transition cursor-pointer"
                    >
                      <div className="truncate font-mono text-[13px] font-semibold text-[var(--text-primary)]">
                        {c.word}
                      </div>
                      <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
                        {formatWordMeaningPreview(c.pos, c.meaning)}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Expanded Morpheme Word Family */}
            {(loadingFamily || (familyResult && familyResult.words.length > 0)) && (
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    {familyResult
                      ? `${getMorphemeKindLabel(familyResult.morpheme.kind)}「${familyResult.morpheme.label}」同族词 · ${familyResult.morpheme.meaning}`
                      : '正在加载同族词…'}
                  </span>
                </div>
                {loadingFamily ? (
                  <div className="flex items-center gap-1.5 py-2 text-[12px] text-[var(--text-muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>匹配词库中…</span>
                  </div>
                ) : (
                  familyResult && (
                    <div className="grid grid-cols-2 gap-2">
                      {familyResult.words.map((item) => (
                        <button
                          key={item.word}
                          type="button"
                          onClick={() => handleDrillWord(item.word)}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 dark:bg-white/[0.04] px-3 py-2 text-left hover:border-violet-500/45 active:scale-[0.98] transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate font-mono text-[13px] font-semibold text-[var(--text-primary)]">
                              {item.word}
                            </span>
                            {item.inVocab && (
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" title="已在本地词库" />
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
                            {formatWordMeaningPreview(item.pos, item.meaning)}
                          </div>
                        </button>
                      ))}
                    </div>
                  )
                )}
              </section>
            )}

            {/* Compact Example Sentence (useful when drilling into a cognate or sentence word) */}
            {result.example && (
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 dark:bg-white/[0.025] px-3.5 py-2.5 space-y-1">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">例句</div>
                <p className="text-[13px] italic leading-relaxed text-[var(--text-secondary)]">
                  {result.example}
                </p>
                {result.exampleCn && (
                  <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                    {result.exampleCn}
                  </p>
                )}
              </section>
            )}
          </>
        )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );

  if (!isMobile) {
    return (
      <DesktopWordRootModal
        dialogRef={dialogRef}
        useWebGLModal={useWebGLModal}
        history={history}
        stageKey={stageKey}
        navDirection={navDirection}
        currentWord={currentTarget.word}
        accent={accent}
        result={result}
        displayBookIds={displayBookIds}
        catalogMap={catalogMap}
        activeBookSet={activeBookSet}
        installedSet={installedSet}
        loading={loading}
        analysis={analysis}
        hasRootContent={hasRootContent}
        cognates={cognates}
        otherMnemonics={otherMnemonics}
        activeMorphemeId={activeMorphemeId}
        familyResult={familyResult}
        loadingFamily={loadingFamily}
        adding={adding}
        aiReady={aiReady}
        aiLoading={aiLoading}
        aiError={aiError}
        savingToMnemonic={savingToMnemonic}
        savedToMnemonic={savedToMnemonic}
        speakKeyLabel={speakKeyLabel}
        rootsKeyLabel={rootsKeyLabel}
        onSelectMorpheme={handleSelectMorpheme}
        onDrillWord={handleDrillWord}
        onJumpHistory={handleJumpHistory}
        onBackOrClose={handleBackOrClose}
        onClose={onClose}
        onAddToVocab={() => void handleAddToVocab()}
        onAiBreakdown={() => void handleAiBreakdown()}
        onSaveRootToMnemonic={() => void handleSaveRootToMnemonic()}
        onOpenAiSettings={onOpenAiSettings}
      />
    );
  }

  return (
    <div
      data-glass-skip=""
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-end justify-center overflow-clip"
    >
      <ModalBackdrop
        onClick={onClose}
        dragOpacity={mobileSheet.dragBackdropOpacity}
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`${currentTarget.word} · 词根词缀与释义`}
        style={{
          y: mobileSheet.sheetY,
          height: mobileSheet.metrics.maxHeight + mobileSheet.sheetBottomSkirt,
          marginBottom: -mobileSheet.sheetBottomSkirt,
        }}
        exit={{
          y: mobileSheet.metrics.maxHeight + mobileSheet.sheetBottomSkirt,
          transition: SHEET_EXIT_TRANSITION,
        }}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex w-full flex-col overflow-hidden rounded-t-[28px] will-change-transform ${
          mobileGlass
            ? 'border-t border-x border-black/10 bg-[#fbfcfe] shadow-[0_-12px_40px_rgba(15,23,42,0.2)] dark:border-white/14 dark:bg-[#141923] dark:shadow-[0_-14px_46px_rgba(0,0,0,0.58)]'
            : 'border-t border-x border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl'
        }`}
      >
        {modalBody}
      </motion.div>
    </div>
  );
}
