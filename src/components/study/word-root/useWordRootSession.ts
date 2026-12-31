import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/components/ui/Toast';
import type {
  AccentType,
  AiMnemonicConfig,
  DictBookMeta,
  ShortcutMap,
  WordItem,
} from '../../../types/vocab';
import {
  DEFAULT_AI_CONFIG,
  generateAiWordNuance,
  generateAiWordRootAnalysis,
  isAiConfigReady,
  loadCachedAiWordNuance,
  type AiWordNuance,
} from '../../../lib/ai';
import { parseActiveBookIds } from '../../../lib/dicts/dictLoader';
import { sortBookIdsForDisplay } from '../../../lib/dicts/globalSearch';
import {
  lookupInLearnerDictBank,
  lookupInLearnerDictBankSync,
  type LearnerDictEntry,
} from '../../../lib/dicts/learnerDictBank';
import { triggerHapticImpact, triggerHapticNotification } from '../../../lib/platform/native';
import { DEFAULT_SHORTCUTS, formatKeyCode, matchesShortcut } from '../../../lib/ui/shortcuts';
import { speakWord } from '../../../lib/platform/speech';
import {
  buildWordRootAnalysis,
  formatRootAnalysisAsMnemonic,
  getWordStemCandidates,
} from '../../../lib/dicts/wordRoots';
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
} from '../../../lib/dicts/wordLookup';
import { useBackInterceptor } from '../../../hooks/ui/useBackInterceptor';
import {
  readPreferredWordDetailTab,
  savePreferredWordDetailTab,
  type WordDetailTab,
  type WordLookupTarget,
  type WordRootController,
} from './types';

function getLearnerLookupCandidates(word: string, resolvedWord?: string): string[] {
  const candidates: string[] = [];
  const pushUnique = (w?: string) => {
    const clean = (w || '').trim();
    if (!clean) return;
    if (!candidates.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      candidates.push(clean);
    }
  };
  pushUnique(resolvedWord);
  pushUnique(word);
  for (const stem of getWordStemCandidates(word)) {
    pushUnique(stem);
  }
  if (resolvedWord && resolvedWord.toLowerCase() !== word.toLowerCase()) {
    for (const stem of getWordStemCandidates(resolvedWord)) {
      pushUnique(stem);
    }
  }
  return candidates;
}

interface SyncLookupSnapshot {
  result: WordLookupResult | null;
  activeMorphemeId: string | null;
  familyResult: MorphemeFamilyResult | null;
  familyKey: string | null;
}

function resolveSyncSnapshot(target: WordLookupTarget): SyncLookupSnapshot {
  const syncResult = lookupWordWithRootsSync(target.word, target.knownWord);
  if (!syncResult) {
    return {
      result: null,
      activeMorphemeId: null,
      familyResult: null,
      familyKey: null,
    };
  }
  const syncMorphemeId = syncResult.analysis.explorableMorphemeIds[0] ?? null;
  const syncFamily = syncMorphemeId
    ? findMorphemeFamilyWordsSync(syncMorphemeId, syncResult.word)
    : undefined;
  return {
    result: syncResult,
    activeMorphemeId: syncMorphemeId,
    familyResult: syncFamily ?? null,
    familyKey:
      syncMorphemeId && syncFamily !== undefined
        ? `${syncResult.word}::${syncMorphemeId}`
        : null,
  };
}

interface UseWordRootSessionParams {
  target: WordLookupTarget;
  accent: AccentType;
  activeBookId: string;
  catalog: DictBookMeta[];
  installedSet?: Set<string>;
  aiConfig: AiMnemonicConfig;
  shortcuts: ShortcutMap;
  sheetEntered: boolean;
  onWordAdded?: (word: WordItem) => void;
  onOpenAiSettings?: () => void;
  onClose: () => void;
}

export function useWordRootSession({
  target,
  accent,
  activeBookId,
  catalog,
  installedSet: installedSetProp,
  aiConfig = DEFAULT_AI_CONFIG,
  shortcuts = DEFAULT_SHORTCUTS,
  sheetEntered,
  onWordAdded,
  onOpenAiSettings,
  onClose,
}: UseWordRootSessionParams): WordRootController {
  const safeShortcuts = shortcuts ?? DEFAULT_SHORTCUTS;
  const speakKeyLabel = safeShortcuts.speak ? formatKeyCode(safeShortcuts.speak) : '';
  const rootsKeyLabel = safeShortcuts.roots ? formatKeyCode(safeShortcuts.roots) : '';

  const initialSyncRef = useRef<SyncLookupSnapshot | null>(null);
  if (initialSyncRef.current === null) {
    initialSyncRef.current = resolveSyncSnapshot(target);
  }

  const [activeTab, setActiveTab] = useState<WordDetailTab>(() => {
    if (target.initialTab) {
      savePreferredWordDetailTab(target.initialTab);
      return target.initialTab;
    }
    return readPreferredWordDetailTab();
  });
  const [tabDirection, setTabDirection] = useState(0);
  const [history, setHistory] = useState<WordLookupTarget[]>([target]);
  const [navDirection, setNavDirection] = useState(0);
  const [result, setResult] = useState<WordLookupResult | null>(
    () => initialSyncRef.current!.result
  );
  const [loading, setLoading] = useState(() => !initialSyncRef.current!.result);
  const [learnerEntry, setLearnerEntry] = useState<LearnerDictEntry | null>(() => {
    const syncHit = lookupInLearnerDictBankSync(
      getLearnerLookupCandidates(target.word, initialSyncRef.current!.result?.word)
    );
    return syncHit ?? null;
  });
  const [loadingLearnerDict, setLoadingLearnerDict] = useState(() => {
    const syncHit = lookupInLearnerDictBankSync(
      getLearnerLookupCandidates(target.word, initialSyncRef.current!.result?.word)
    );
    return syncHit === undefined;
  });
  const [aiNuance, setAiNuance] = useState<AiWordNuance | null>(() =>
    loadCachedAiWordNuance(initialSyncRef.current!.result?.word ?? target.word)
  );
  const [aiNuanceLoading, setAiNuanceLoading] = useState(false);
  const [aiNuanceError, setAiNuanceError] = useState<string | null>(null);
  const [activeMorphemeId, setActiveMorphemeId] = useState<string | null>(
    () => initialSyncRef.current!.activeMorphemeId
  );
  const [familyResult, setFamilyResult] = useState<MorphemeFamilyResult | null>(
    () => initialSyncRef.current!.familyResult
  );
  const [loadingFamily, setLoadingFamily] = useState(false);
  const [adding, setAdding] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [savingToMnemonic, setSavingToMnemonic] = useState(false);
  const [savedToMnemonic, setSavedToMnemonic] = useState(false);

  const currentTarget = history[history.length - 1] ?? target;
  const stageKey = `${history.length}:${currentTarget.word.toLowerCase()}`;
  const prevTargetRef = useRef(target);
  const loadedTargetRef = useRef<WordLookupTarget | null>(
    initialSyncRef.current.result ? target : null
  );
  const loadedFamilyKeyRef = useRef<string | null>(initialSyncRef.current.familyKey);

  const applySyncTransitionForTarget = useCallback((nextTarget: WordLookupTarget): boolean => {
    const snap = resolveSyncSnapshot(nextTarget);
    if (!snap.result) {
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
    loadedTargetRef.current = nextTarget;
    loadedFamilyKeyRef.current = snap.familyKey;
    setResult(snap.result);
    setActiveMorphemeId(snap.activeMorphemeId);
    setFamilyResult(snap.familyResult);
    setLoadingFamily(false);
    setLoading(false);
    setAiError(null);
    setSavedToMnemonic(false);
    return true;
  }, []);

  // 外部 target 变更时重置历史栈与初始页签（跳过首帧冗余更新）
  useEffect(() => {
    if (prevTargetRef.current === target) return;
    prevTargetRef.current = target;
    const nextTab = target.initialTab ?? readPreferredWordDetailTab();
    if (target.initialTab) {
      savePreferredWordDetailTab(target.initialTab);
    }
    setTabDirection(0);
    setActiveTab(nextTab);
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

    if (applySyncTransitionForTarget(currentTarget)) {
      return;
    }

    let cancelled = false;
    void lookupWordWithRoots(currentTarget.word, currentTarget.knownWord)
      .then((res) => {
        if (cancelled) return;
        const nextMorphemeId = res.analysis.explorableMorphemeIds[0] ?? null;
        const syncFamily = nextMorphemeId
          ? findMorphemeFamilyWordsSync(nextMorphemeId, res.word)
          : undefined;
        loadedTargetRef.current = currentTarget;
        loadedFamilyKeyRef.current =
          nextMorphemeId && syncFamily !== undefined
            ? `${res.word}::${nextMorphemeId}`
            : null;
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
  }, [currentTarget, applySyncTransitionForTarget]);

  // 按需懒加载离线双解学习词典包（首次打开词条自动拉取，常驻内存后同步秒出）
  const learnerLookupWord = result?.word || currentTarget.word;
  useEffect(() => {
    const candidates = getLearnerLookupCandidates(currentTarget.word, result?.word);
    const cachedNuance = loadCachedAiWordNuance(learnerLookupWord);
    setAiNuance(cachedNuance);
    setAiNuanceError(null);

    const syncEntry = lookupInLearnerDictBankSync(candidates);
    if (syncEntry !== undefined) {
      setLearnerEntry(syncEntry);
      setLoadingLearnerDict(false);
      return;
    }

    let cancelled = false;
    setLoadingLearnerDict(true);
    setLearnerEntry(null);
    void lookupInLearnerDictBank(candidates)
      .then((entry) => {
        if (!cancelled) {
          setLearnerEntry(entry);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingLearnerDict(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentTarget.word, result?.word, learnerLookupWord]);

  const handleChangeTab = useCallback((nextTab: WordDetailTab) => {
    setActiveTab((prev) => {
      if (prev === nextTab) return prev;
      triggerHapticImpact('light');
      setTabDirection(nextTab === 'roots' ? 1 : -1);
      savePreferredWordDetailTab(nextTab);
      return nextTab;
    });
  }, []);

  const handleGenerateAiNuance = useCallback(async () => {
    const wordText = (result?.word || currentTarget.word).trim();
    if (!wordText || aiNuanceLoading) return;
    if (!isAiConfigReady(aiConfig)) {
      if (onOpenAiSettings) {
        onClose();
        onOpenAiSettings();
      } else {
        toast.info('请先在「设置 → AI 助记」中配置模型与 API Key');
      }
      return;
    }

    setAiNuanceLoading(true);
    setAiNuanceError(null);
    try {
      const generated = await generateAiWordNuance(
        {
          word: wordText,
          phonetic: result?.phonetic || learnerEntry?.ukPhonetic || '',
          pos: result?.pos || '',
          meaning: result?.meaning || wordText,
        },
        aiConfig
      );
      setAiNuance(generated.nuance);
      toast.success('AI 意境与近义词辨析已生成并缓存');
    } catch (err) {
      setAiNuanceError(err instanceof Error ? err.message : 'AI 生成失败，请稍后重试');
    } finally {
      setAiNuanceLoading(false);
    }
  }, [
    result?.word,
    result?.phonetic,
    result?.pos,
    result?.meaning,
    currentTarget.word,
    learnerEntry?.ukPhonetic,
    aiNuanceLoading,
    aiConfig,
    onOpenAiSettings,
    onClose,
  ]);

  // 查询当前选中词根/词缀的同族词：
  // 缓存已热时同步秒出；首次冷启动需扫描 IndexedDB / 词典 JSON 时延后至抽屉入场动画结束后再执行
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
      const saved =
        (await persistAiWordRootAnalysis(generated.analysis)) ?? generated.analysis;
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

  return {
    activeTab,
    tabDirection,
    onChangeTab: handleChangeTab,
    history,
    currentTarget,
    stageKey,
    navDirection,
    result,
    loading,
    learnerEntry,
    loadingLearnerDict,
    aiNuance,
    aiNuanceLoading,
    aiNuanceError,
    onGenerateAiNuance: () => void handleGenerateAiNuance(),
    analysis,
    hasRootContent,
    cognates,
    otherMnemonics,
    activeMorphemeId,
    familyResult,
    loadingFamily,
    displayBookIds,
    catalogMap,
    activeBookSet,
    installedSet,
    adding,
    aiReady,
    aiLoading,
    aiError,
    savingToMnemonic,
    savedToMnemonic,
    speakKeyLabel,
    rootsKeyLabel,
    onSelectMorpheme: handleSelectMorpheme,
    onDrillWord: handleDrillWord,
    onJumpHistory: handleJumpHistory,
    onBackOrClose: handleBackOrClose,
    onAddToVocab: () => void handleAddToVocab(),
    onAiBreakdown: () => void handleAiBreakdown(),
    onSaveRootToMnemonic: () => void handleSaveRootToMnemonic(),
  };
}
