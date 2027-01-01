import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { getGlassEngine, warmGlassEngine } from '@/components/liquid-glass/engine';
import {
  clearLocalUserDataOnSignOut,
  enableDemoModeData,
  ensureInitialized,
  markOnboardingCompleted,
} from './lib/storage/db';
import { STARTER_BOOK, isNoBookSelected, parseActiveBookIds } from './lib/dicts/dictLoader';
import { hasBookUnits } from './lib/dicts/bookUnits';
import { isAiConfigReady } from './lib/ai';
import { hasDemoQueryParam, stripDemoQueryParam } from './lib/storage/demoMode';
import { dispatchBackIntercept } from './lib/ui/backInterceptor';
import { isLiquidGlassEnabled } from './lib/ui/liquidGlassMode';
import { useModalBackgroundFreeze } from './lib/ui/modalBackgroundFreeze';
import type {
  ReturnEntry,
  StatsViewSnapshot,
  VocabViewSnapshot,
} from './lib/ui/navigationStack';
import {
  exitNativeApp,
  hideNativeSplash,
  setNativeHapticsEnabled,
  subscribeNativeBackButton,
} from './lib/platform/native';
import type { TabKey, UserSettings, WordItem } from './types/vocab';
import type { DailyReviewFilter } from './lib/learning/dailyReview';
import type { LapsedTier } from './lib/learning/lapsedWords';
import { useGlassReady, waitForGlassReady } from './hooks/ui/useGlassReady';
import { useSettings } from './hooks/account/useSettings';
import { useIsMobile } from './hooks/ui/useIsMobile';
import { useTheme } from './hooks/platform/useTheme';
import { useReminders } from './hooks/platform/useReminders';
import { useAppUpdate } from './hooks/platform/useAppUpdate';
import { useOtaUpdate } from './hooks/platform/useOtaUpdate';
import { useSupabaseAuth } from './hooks/account/useSupabaseAuth';
import { useSync } from './hooks/account/useSync';
import { useStudySession } from './hooks/study/useStudySession';
import { useDictCatalog } from './hooks/vocab/useDictCatalog';
import { usePlacementResult } from './hooks/study/usePlacementResult';
import { useRouteState } from './hooks/ui/useRouteState';
import { AppShell } from './components/layout/AppShell';
import { AppToaster, toast } from './components/ui/Toast';
import {
  GlassModeTransitionOverlay,
  type GlassModeTransitionState,
} from './components/ui/GlassModeTransitionOverlay';
import { BookSelectorModal } from './components/vocab/book-selector';
import { GlobalSearchModal } from './components/vocab/GlobalSearchModal';
import { PlacementTestModal } from './components/placement/PlacementTestModal';
import { DailyReviewModal } from './components/study/DailyReviewModal';
import { WordRootSheet, type WordDetailTab, type WordLookupTarget } from './components/study/word-root';
import { CheckinPosterModal } from './components/stats/CheckinPosterModal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { AppUpdateModal } from './components/ui/AppUpdateModal';
import { StudyPage } from './pages/StudyPage';
import { VocabPage, type VocabLapsedPreset, type VocabRestorePreset } from './pages/VocabPage';
import { StatsPage, type StatsRestorePreset } from './pages/StatsPage';
import { SettingsPage } from './pages/SettingsPage';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

function setBootSplashProgress(percent: number) {
  const bar = document.getElementById('app-boot-progress');
  if (!bar) return;
  const current = parseFloat(bar.dataset.progress || '0') || 0;
  if (percent > current) {
    const clamped = Math.min(100, percent);
    bar.dataset.progress = String(clamped);
    bar.style.transform = `scaleX(${clamped / 100})`;
  }
}

function dismissBootSplash() {
  const el = document.getElementById('app-boot-splash');
  if (!el || el.dataset.dismissing === '1') return;
  el.dataset.dismissing = '1';
  setBootSplashProgress(100);
  window.setTimeout(() => {
    el.classList.add('boot-splash-hidden');
    window.setTimeout(() => {
      el.remove();
    }, 200);
  }, 90);
}

function AppReadyFrame({
  frameRef,
  glassModeKey,
  onFirstReady,
  children,
}: {
  frameRef: RefObject<HTMLDivElement | null>;
  glassModeKey: 'glass-on' | 'glass-off';
  onFirstReady: () => void;
  children: ReactNode;
}) {
  const glassReady = useGlassReady(frameRef, 900);
  const frozenHeight = useModalBackgroundFreeze();

  useEffect(() => {
    if (glassReady) {
      onFirstReady();
    }
  }, [glassReady, onFirstReady]);

  return (
    <div className={frozenHeight !== null ? 'h-full w-full overflow-hidden' : 'h-full w-full'}>
      <div
        ref={frameRef}
        data-glass-mode={glassModeKey}
        style={
          frozenHeight !== null
            ? ({
                height: `${frozenHeight}px`,
                '--app-viewport-h': `${frozenHeight}px`,
              } as CSSProperties)
            : undefined
        }
        className={frozenHeight !== null ? 'w-full' : 'h-full w-full'}
      >
        {children}
      </div>
    </div>
  );
}

function TabReadyFrame({
  activeTab,
  skipGlassWait = false,
  children,
}: {
  activeTab: TabKey;
  skipGlassWait?: boolean;
  children: ReactNode;
}) {
  const tabRef = useRef<HTMLDivElement>(null);
  const [trackedTab, setTrackedTab] = useState<TabKey>(activeTab);
  const [hasSwitchedTab, setHasSwitchedTab] = useState(false);

  if (trackedTab !== activeTab) {
    setTrackedTab(activeTab);
    setHasSwitchedTab(true);
  }

  const tabGlassReady = useGlassReady(tabRef, 160, activeTab, !skipGlassWait);
  const visible = !hasSwitchedTab || tabGlassReady;

  return (
    <motion.div
      ref={tabRef}
      key={activeTab}
      initial={false}
      animate={{ opacity: visible ? 1 : 0 }}
      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
      className={activeTab === 'study' ? 'h-full' : 'shrink-0 w-full'}
    >
      {children}
    </motion.div>
  );
}

export function App() {
  const [ready, setReady] = useState(false);
  const [bootAnimDone, setBootAnimDone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (!isLiquidGlassEnabled()) return true;
    if (!document.getElementById('app-boot-splash')) return true;
    return Boolean((window as Window & { __bootSplashAnimDone?: boolean }).__bootSplashAnimDone);
  });
  const appUpdate = useAppUpdate({ enableStartupCheck: ready });
  const otaUpdate = useOtaUpdate({ enableSilentCheck: ready });

  useEffect(() => {
    const notice = appUpdate.pendingNotice;
    if (!notice) return;
    appUpdate.clearPendingNotice();

    if (notice.kind === 'available') {
      const toastId = toast.info(`发现新版本 v${notice.version}`, {
        description: '可在设置中升级，或点击右侧直接查看更新',
        duration: 8000,
        action: {
          label: '查看更新',
          onAction: () => {
            toast.dismiss(toastId);
            appUpdate.openModal();
          },
        },
      });
    } else if (notice.kind === 'downloaded') {
      const toastId = toast.success(`新版本 v${notice.version} 已下载完成`, {
        description: '点击右侧按钮即可开始安装升级',
        duration: 10000,
        action: {
          label: '立即安装',
          onAction: () => {
            toast.dismiss(toastId);
            appUpdate.openModal();
          },
        },
      });
    } else if (notice.kind === 'up-to-date') {
      toast.success(`当前已是最新版本（v${notice.version}）`);
    }
  }, [appUpdate]);
  const lastBackPressRef = useRef(0);
  const handleFirstReady = useCallback(() => {
    dismissBootSplash();
    void hideNativeSplash();
    void otaUpdate.confirmReady();
  }, [otaUpdate.confirmReady]);
  const appFrameRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const pendingScrollTopRef = useRef<number | null>(null);
  const statsSnapshotRef = useRef<StatsViewSnapshot | null>(null);
  const vocabSnapshotRef = useRef<VocabViewSnapshot | null>(null);
  const [scrollRestoreNonce, setScrollRestoreNonce] = useState(0);
  const [statsRestorePreset, setStatsRestorePreset] = useState<StatsRestorePreset | null>(null);
  const [vocabRestorePreset, setVocabRestorePreset] = useState<VocabRestorePreset | null>(null);

  const handleCaptureSnapshot = useCallback((currentTab: TabKey) => {
    const scrollTop = mainRef.current?.scrollTop ?? 0;
    return {
      scrollTop,
      ...(currentTab === 'stats' && statsSnapshotRef.current
        ? { statsSnapshot: statsSnapshotRef.current }
        : {}),
      ...(currentTab === 'vocab' && vocabSnapshotRef.current
        ? { vocabSnapshot: vocabSnapshotRef.current }
        : {}),
    };
  }, []);

  const handleRestoreSnapshot = useCallback((entry: ReturnEntry | null, resetToTop: boolean) => {
    if (entry) {
      pendingScrollTopRef.current = entry.scrollTop;
      setScrollRestoreNonce((n) => n + 1);
      if (entry.tab === 'stats' && entry.statsSnapshot) {
        setStatsRestorePreset({ ...entry.statsSnapshot, nonce: Date.now() });
      }
      if (entry.tab === 'vocab' && entry.vocabSnapshot) {
        setVocabRestorePreset({ ...entry.vocabSnapshot, nonce: Date.now() });
      }
      return;
    }
    if (resetToTop) {
      pendingScrollTopRef.current = 0;
      setScrollRestoreNonce((n) => n + 1);
    }
  }, []);

  const {
    activeTab,
    settingsSection,
    settingsDepth,
    navigateToTab,
    navigateToSettingsSection,
    goBackContextual,
  } = useRouteState({
    captureSnapshot: handleCaptureSnapshot,
    onRestoreSnapshot: handleRestoreSnapshot,
  });

  const handleSettingsBack = useCallback(() => {
    if (!goBackContextual()) {
      navigateToSettingsSection('plan', { replace: true });
    }
  }, [goBackContextual, navigateToSettingsSection]);

  const handleConsumeStatsRestorePreset = useCallback(() => {
    setStatsRestorePreset(null);
  }, []);

  const handleConsumeVocabRestorePreset = useCallback(() => {
    setVocabRestorePreset(null);
  }, []);
  const [bookModalState, setBookModalState] = useState<{
    open: boolean;
    previewBookId: string | null;
  }>({ open: false, previewBookId: null });
  const showBookModal = bookModalState.open;
  const [placementModalState, setPlacementModalState] = useState<{
    open: boolean;
    initialView: 'quiz' | 'result';
  }>({ open: false, initialView: 'quiz' });
  const handleOpenBookSelector = useCallback(() => {
    setBookModalState({ open: true, previewBookId: null });
  }, []);
  const handleCloseBookSelector = useCallback(() => {
    setBookModalState({ open: false, previewBookId: null });
  }, []);
  const handleOpenPlacementTest = useCallback((mode: 'quiz' | 'result' = 'quiz') => {
    setBookModalState({ open: false, previewBookId: null });
    setPlacementModalState({ open: true, initialView: mode });
  }, []);
  const handleClosePlacementTest = useCallback(() => {
    setPlacementModalState((prev) => ({ ...prev, open: false }));
  }, []);
  const handleBrowseAllFromPlacement = useCallback(() => {
    setPlacementModalState((prev) => ({ ...prev, open: false }));
    setBookModalState({ open: true, previewBookId: null });
  }, []);
  const [dailyReviewState, setDailyReviewState] = useState<{
    open: boolean;
    dateKey?: string;
    initialFilter?: DailyReviewFilter;
  }>({ open: false });
  const openDailyReview = useCallback((dateKey?: string, initialFilter?: DailyReviewFilter) => {
    setDailyReviewState({ open: true, dateKey, initialFilter });
  }, []);
  const handleOpenTodayReview = useCallback(() => {
    setDailyReviewState({ open: true });
  }, []);
  const closeDailyReview = useCallback(() => {
    setDailyReviewState({ open: false });
  }, []);
  const [showCheckinPoster, setShowCheckinPoster] = useState(false);
  const openCheckinPoster = useCallback(() => {
    setShowCheckinPoster(true);
  }, []);
  const closeCheckinPoster = useCallback(() => {
    setShowCheckinPoster(false);
  }, []);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const openGlobalSearch = useCallback(() => {
    setShowGlobalSearch(true);
  }, []);
  const closeGlobalSearch = useCallback(() => {
    setShowGlobalSearch(false);
  }, []);
  const [lookupTarget, setLookupTarget] = useState<WordLookupTarget | null>(null);
  const handleLookupWord = useCallback(
    (word: string, knownWord?: WordItem, initialTab?: WordDetailTab) => {
      const cleaned = word.trim();
      if (!cleaned) return;
      setLookupTarget({ word: cleaned, knownWord, initialTab });
    },
    []
  );
  const closeWordLookup = useCallback(() => {
    setLookupTarget(null);
  }, []);
  const { settings, loaded: settingsLoaded, updateSettings, reloadSettings } = useSettings();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [demoModeActive, setDemoModeActive] = useState(false);
  const [showDemoConfirm, setShowDemoConfirm] = useState(false);
  const isMobile = useIsMobile();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // 派生忽略 theme 字段的稳定引用，切换深浅色时不触发 StudyPage / StatsPage 等不依赖 theme 字段的整页重渲染
  const nonThemeSettingsRef = useRef(settings);
  const nonThemeSettings = useMemo(() => {
    const prev = nonThemeSettingsRef.current;
    const keys = Object.keys(settings) as Array<keyof UserSettings>;
    const sameExceptTheme =
      keys.length === Object.keys(prev).length &&
      keys.every((k) => k === 'theme' || prev[k] === settings[k]);
    if (sameExceptTheme) return prev;
    nonThemeSettingsRef.current = settings;
    return settings;
  }, [settings]);
  const glassSwitchingRef = useRef(false);
  const [glassTransition, setGlassTransition] = useState<GlassModeTransitionState | null>(null);

  const handleUpdateSettings = useCallback(
    async (partial: Partial<UserSettings>): Promise<UserSettings> => {
      if (
        typeof partial.liquidGlass !== 'boolean' ||
        partial.liquidGlass === settingsRef.current.liquidGlass
      ) {
        return updateSettings(partial);
      }

      if (glassSwitchingRef.current) {
        return settingsRef.current;
      }

      const target = partial.liquidGlass;
      glassSwitchingRef.current = true;
      const startedAt = performance.now();

      try {
        // 1. Smoothly veil the current page before mutating DOM or WebGL state (start progress cleanly at 0%)
        setGlassTransition({ target, phase: 'entering', progress: 0 });
        await nextFrame();
        await nextFrame();
        setGlassTransition({ target, phase: 'entering', progress: 28 });
        await sleep(180);
        await nextFrame();

        // 2. Preserve current scroll offset before remounting AppShell
        pendingScrollTopRef.current = mainRef.current?.scrollTop ?? 0;
        setGlassTransition({ target, phase: 'switching', progress: 48 });
        await nextFrame();

        // 3. Pre-warm WebGL2 shaders & control runtime while covered by the waiting veil
        if (target) {
          try {
            warmGlassEngine();
          } catch {
            // ignore WebGL2 unavailability; fallback CSS handles it cleanly
          }
          await import('@/components/liquid-glass/controls/glass/runtime')
            .then(({ getGlassRuntime }) => getGlassRuntime())
            .catch(() => {});
          setGlassTransition({ target, phase: 'switching', progress: 72 });
          await nextFrame();
        }

        // 4. Persist & commit mode switch atomically behind the veil
        const saved = await updateSettings(partial);

        // 5. Wait until every visible glass host & control canvas commits its first WebGL2 frame
        await waitForGlassReady(appFrameRef.current, {
          expectedMode: target ? 'glass-on' : 'glass-off',
          maxWaitMs: 1800,
        });

        // 6. Keep a calm minimum dwell so fast classic-mode switches don't blink
        const remainingDwell = 380 - (performance.now() - startedAt);
        if (remainingDwell > 0) {
          await sleep(remainingDwell);
        }

        // 7. Complete progress bar and smoothly fade out the veil to reveal the ready page
        setGlassTransition({ target, phase: 'switching', progress: 100 });
        await sleep(180);
        setGlassTransition({ target, phase: 'exiting', progress: 100 });
        await sleep(230);
        setGlassTransition(null);

        if (target) {
          toast.success('已开启液态玻璃动效');
        }

        return saved;
      } catch (err) {
        setGlassTransition(null);
        throw err;
      } finally {
        glassSwitchingRef.current = false;
      }
    },
    [updateSettings]
  );

  const isDark = useTheme(settings.theme, settingsLoaded);

  useEffect(() => {
    setNativeHapticsEnabled(settings.hapticsEnabled ?? true);
  }, [settings.hapticsEnabled]);

  useEffect(() => {
    const requestDemo =
      typeof window !== 'undefined' && hasDemoQueryParam(window.location.search);

    ensureInitialized({ requestDemo }).then(async (initResult) => {
      if (requestDemo && typeof window !== 'undefined') {
        const cleaned = stripDemoQueryParam(
          window.location.pathname,
          window.location.search,
          window.location.hash
        );
        if (cleaned.stripped) {
          try {
            window.history.replaceState(window.history.state, '', cleaned.url);
          } catch {
            // ignore history restriction
          }
        }
      }

      if (initResult.demoModeActive) {
        setDemoModeActive(true);
        await reloadSettings();
        if (requestDemo) {
          toast.info('已进入演示模式（云同步已自动暂停）');
        }
      } else if (initResult.isFirstLaunch) {
        await reloadSettings();
      }
      if (initResult.pendingDemoConfirm) {
        setShowDemoConfirm(true);
      }
      if (initResult.needsOnboarding) {
        setShowOnboarding(true);
      }
      setReady(true);
    });
  }, [reloadSettings]);

  // 等待首屏记忆曲线与 3 个圆点落位后再启动 WebGL2 着色器编译与玻璃宿主挂载，
  // 避免 GPU 进程编译长片段着色器时冻结圆点弹出动画
  useEffect(() => {
    if (bootAnimDone) return;
    const win = window as Window & { __bootSplashAnimDone?: boolean };
    if (win.__bootSplashAnimDone || !document.getElementById('app-boot-splash')) {
      setBootAnimDone(true);
      return;
    }
    let rafId = 0;
    const onDone = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => setBootAnimDone(true));
    };
    window.addEventListener('boot-splash-anim-done', onDone, { once: true });
    const fallback = window.setTimeout(onDone, 950);
    return () => {
      window.removeEventListener('boot-splash-anim-done', onDone);
      window.clearTimeout(fallback);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [bootAnimDone]);

  useEffect(() => {
    if (!bootAnimDone || !isLiquidGlassEnabled()) return;
    getGlassEngine();
  }, [bootAnimDone]);

  const session = useStudySession(settings, ready && settingsLoaded);
  const dict = useDictCatalog(settings, updateSettings);
  const placement = usePlacementResult(ready);
  const syncLifecycleRef = useRef<{
    flushBeforeSignOut: () => Promise<{ ok: boolean; error?: string }>;
    resetSyncStateAfterSignOut: () => void;
  }>({
    flushBeforeSignOut: async () => ({ ok: true }),
    resetSyncStateAfterSignOut: () => {},
  });
  const handleBeforeSignOut = useCallback(
    () => syncLifecycleRef.current.flushBeforeSignOut(),
    []
  );
  const handleAfterSignOut = useCallback(async () => {
    await clearLocalUserDataOnSignOut();
    syncLifecycleRef.current.resetSyncStateAfterSignOut();
    await reloadSettings();
    session.refreshQueue({ force: true });
  }, [reloadSettings, session.refreshQueue]);
  const auth = useSupabaseAuth(
    settings.supabaseUrl,
    settings.supabaseAnonKey,
    settings.syncProvider === 'supabase',
    {
      beforeSignOut: handleBeforeSignOut,
      afterSignOut: handleAfterSignOut,
    }
  );
  const sync = useSync(settings, updateSettings, {
    autoSyncReady: ready && settingsLoaded && !auth.loading && !demoModeActive,
    authSession: auth.session,
    authSessionOrigin: auth.sessionOrigin,
    onSynced: session.refreshQueue,
  });
  syncLifecycleRef.current = {
    flushBeforeSignOut: sync.flushBeforeSignOut,
    resetSyncStateAfterSignOut: sync.resetSyncStateAfterSignOut,
  };

  const [vocabLapsedPreset, setVocabLapsedPreset] = useState<VocabLapsedPreset | null>(null);
  const handleOpenLapsedVocab = useCallback(
    (categories: LapsedTier[] = []) => {
      statsSnapshotRef.current = { selectedLapsedTiers: [...categories] };
      setVocabLapsedPreset({ categories, nonce: Date.now() });
      navigateToTab('vocab', { contextual: true });
    },
    [navigateToTab]
  );
  const handleConsumeLapsedPreset = useCallback(() => {
    setVocabLapsedPreset(null);
  }, []);

  const handleStartLapsedPractice = useCallback(
    (targetWords: WordItem[], label: string = '易忘词', limit: number = 20) => {
      const loaded = session.loadLapsedReviews(targetWords, limit);
      if (loaded <= 0) return;
      navigateToTab('study', { contextual: true });
      toast.success(`已载入 ${loaded} 个${label}，开始专项巩固`);
    },
    [session.loadLapsedReviews, navigateToTab]
  );

  const handleToggleTheme = () => {
    const next = isDark ? 'light' : 'dark';
    void updateSettings({ theme: next });
  };

  const handleOpenSyncSettings = useCallback(() => {
    setShowGlobalSearch(false);
    setLookupTarget(null);
    navigateToSettingsSection('sync', { contextual: true });
  }, [navigateToSettingsSection]);

  const handleOpenAiSettings = useCallback(() => {
    setShowGlobalSearch(false);
    setLookupTarget(null);
    navigateToSettingsSection('ai', { contextual: true });
    if (!isAiConfigReady(settingsRef.current.aiConfig)) {
      toast.info('请先配置 AI 模型与 API Key');
    }
  }, [navigateToSettingsSection]);

  const handleSyncClick = () => {
    if (demoModeActive) {
      toast.info('当前处于演示模式，已暂停云端同步；可在开发者配置中还原后再同步');
      return;
    }

    if (!sync.isConfigured) {
      handleOpenSyncSettings();
      toast.info('请先登录或配置云端同步');
      return;
    }

    if (sync.status === 'syncing') {
      toast.info('正在同步云端数据，请稍候…');
      return;
    }

    toast.promise(
      sync.triggerManualSync().then((outcome) => {
        if (outcome.alreadySyncing) {
          return '正在同步云端数据，请稍候…';
        }
        if (!outcome.ok) {
          throw new Error(outcome.error || '云端同步失败，请稍后重试');
        }
        return '云端同步完成';
      }),
      {
        loading: '正在同步云端数据…',
        success: (msg) => msg,
        error: (err) => (err instanceof Error ? err.message : '云端同步失败，请稍后重试'),
      }
    );
  };

  const handleSelectBookFromModal = useCallback(
    async (book: Parameters<typeof dict.selectBook>[0]) => {
      const ok = await dict.selectBook(book);
      if (ok && showOnboarding) {
        void markOnboardingCompleted();
        setShowOnboarding(false);
      }
    },
    [dict.selectBook, showOnboarding]
  );

  const handleSelectBookUnitsFromModal = useCallback(
    async (
      book: Parameters<typeof dict.selectBookUnits>[0],
      unitIds: Parameters<typeof dict.selectBookUnits>[1]
    ) => {
      const ok = await dict.selectBookUnits(book, unitIds);
      if (ok && showOnboarding) {
        void markOnboardingCompleted();
        setShowOnboarding(false);
      }
    },
    [dict.selectBookUnits, showOnboarding]
  );

  const activeSingleUnitBookId = useMemo(() => {
    const parsed = parseActiveBookIds(settings.activeBookId);
    if (!parsed || parsed.length !== 1) return null;
    const found = dict.catalog.find((b) => b.id === parsed[0]);
    return hasBookUnits(found) ? found!.id : null;
  }, [settings.activeBookId, dict.catalog]);

  const handleOpenUnitSelector = useCallback(() => {
    if (!activeSingleUnitBookId) return;
    setBookModalState({ open: true, previewBookId: activeSingleUnitBookId });
  }, [activeSingleUnitBookId]);

  const handleSelectBooksFromModal = useCallback(
    async (books: Parameters<typeof dict.selectBooks>[0]) => {
      await dict.selectBooks(books);
      if (showOnboarding) {
        void markOnboardingCompleted();
        setShowOnboarding(false);
      }
    },
    [dict.selectBooks, showOnboarding]
  );

  const handleTryStarterBook = useCallback(() => {
    void handleSelectBookFromModal(STARTER_BOOK);
  }, [handleSelectBookFromModal]);

  const handleDismissBookHint = useCallback(() => {
    void markOnboardingCompleted();
    setShowOnboarding(false);
  }, []);

  useEffect(() => {
    if (showOnboarding && !isNoBookSelected(settings.activeBookId) && settings.bookStateUpdatedAt > 0) {
      void markOnboardingCompleted();
      setShowOnboarding(false);
    }
  }, [showOnboarding, settings.activeBookId, settings.bookStateUpdatedAt]);

  const prevCompletedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!showOnboarding) {
      prevCompletedRef.current = session.completedCount;
      return;
    }
    if (
      prevCompletedRef.current !== null &&
      session.completedCount > prevCompletedRef.current
    ) {
      void markOnboardingCompleted();
      setShowOnboarding(false);
    }
    prevCompletedRef.current = session.completedCount;
  }, [showOnboarding, session.completedCount]);

  const applyDemoDataNow = useCallback(async () => {
    await enableDemoModeData();
    setDemoModeActive(true);
    setShowOnboarding(false);
    setShowDemoConfirm(false);
    await reloadSettings();
    session.refreshQueue({ force: true });
    toast.success('已载入视频演示数据（云同步已暂停）');
  }, [reloadSettings, session.refreshQueue]);

  const handleRefreshQueueAfterReset = useCallback(() => {
    setDemoModeActive(false);
    session.refreshQueue({ force: true });
  }, [session.refreshQueue]);

  const handleWordAdded = useCallback(() => {
    session.refreshQueue();
  }, [session.refreshQueue]);

  const handleTriggerSyncGuarded = useCallback(async (): Promise<boolean> => {
    if (demoModeActive) {
      toast.info('当前处于演示模式，已暂停云端同步');
      return false;
    }
    return sync.triggerSync();
  }, [demoModeActive, sync.triggerSync]);

  const appDataReady = ready && settingsLoaded && !session.loading;
  const appUiReady = appDataReady && bootAnimDone;
  const glassModeKey: 'glass-on' | 'glass-off' = settings.liquidGlass ? 'glass-on' : 'glass-off';

  useReminders(settings, {
    enabled: appDataReady,
    onOpenStudy: () => {
      setBookModalState({ open: false, previewBookId: null });
      setShowGlobalSearch(false);
      setPlacementModalState((prev) => ({ ...prev, open: false }));
      setDailyReviewState({ open: false });
      setShowCheckinPoster(false);
      navigateToTab('study');
    },
  });

  // 全局 Cmd/Ctrl + K 快捷唤起跨词书查词弹窗
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
        if (showDemoConfirm) return;
        e.preventDefault();
        setShowGlobalSearch((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showDemoConfirm]);

  // Android 硬件/手势返回键分层拦截：弹窗/弹层 -> 上下文跳转原位 -> 设置默认页 -> 首页 -> 2 秒内双击退出
  useEffect(() => {
    return subscribeNativeBackButton(() => {
      if (dispatchBackIntercept()) {
        return;
      }
      if (activeTab === 'settings' && settingsSection !== 'plan') {
        handleSettingsBack();
        return;
      }
      if (goBackContextual()) {
        return;
      }
      if (activeTab !== 'study') {
        navigateToTab('study');
        return;
      }

      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        void exitNativeApp();
        return;
      }
      lastBackPressRef.current = now;
      toast('再按一次返回退出应用');
    });
  }, [
    activeTab,
    settingsSection,
    goBackContextual,
    navigateToTab,
    handleSettingsBack,
  ]);

  useEffect(() => {
    if (appDataReady) {
      setBootSplashProgress(78);
    }
  }, [appDataReady]);

  useEffect(() => {
    if (activeTab !== 'study') {
      session.clearTransientTransitions();
    }
  }, [activeTab, session.clearTransientTransitions]);

  return (
    <MotionConfig reducedMotion="user">
      {appUiReady && (
        <>
          <AppReadyFrame
            frameRef={appFrameRef}
            glassModeKey={glassModeKey}
            onFirstReady={handleFirstReady}
          >
            <AppShell
              key={glassModeKey}
              activeTab={activeTab}
              onTabChange={navigateToTab}
              progressPercent={session.progressPercent}
              cloudSyncEnabled={settings.syncProvider !== 'none'}
              syncStatus={sync.status}
              providerLabel={sync.providerLabel}
              accountName={settings.syncProvider !== 'none' ? auth.displayName || undefined : undefined}
              onSyncClick={handleSyncClick}
              onAccountClick={handleOpenSyncSettings}
              onOpenGlobalSearch={openGlobalSearch}
              isDark={isDark}
              onToggleTheme={handleToggleTheme}
              mainRef={mainRef}
              restoreScrollTopRef={pendingScrollTopRef}
              scrollRestoreKey={`${activeTab}:${settingsSection}:${scrollRestoreNonce}`}
            >
              <TabReadyFrame activeTab={activeTab} skipGlassWait={isMobile && activeTab === 'vocab'}>
                {activeTab === 'study' && (
                  <StudyPage
                    settings={nonThemeSettings}
                    onUpdateSettings={handleUpdateSettings}
                    session={session}
                    activeBookName={dict.activeBook.name}
                    bookCount={Math.max(dict.catalog.length - 1, 0)}
                    placementResult={placement.result}
                    showBookHint={showOnboarding}
                    onDismissBookHint={handleDismissBookHint}
                    onOpenBookSelector={handleOpenBookSelector}
                    onOpenUnitSelector={activeSingleUnitBookId ? handleOpenUnitSelector : undefined}
                    onOpenPlacementTest={handleOpenPlacementTest}
                    onTryStarterBook={handleTryStarterBook}
                    onOpenDailyReview={handleOpenTodayReview}
                    onOpenCheckinPoster={openCheckinPoster}
                    onOpenAiSettings={handleOpenAiSettings}
                    onLookupWord={handleLookupWord}
                    isActive={
                      activeTab === 'study' &&
                      !showDemoConfirm &&
                      !showCheckinPoster &&
                      !showBookModal &&
                      !showGlobalSearch &&
                      !placementModalState.open &&
                      !lookupTarget &&
                      !appUpdate.modalOpen
                    }
                  />
                )}
                {activeTab === 'vocab' && (
                  <VocabPage
                    accent={settings.accent}
                    intervalsHours={settings.intervalsHours}
                    activeBookId={settings.activeBookId}
                    activeBookUnits={settings.activeBookUnits}
                    activeBookName={dict.activeBook.name}
                    catalog={dict.catalog}
                    installedSet={dict.installedSet}
                    lapsedPreset={vocabLapsedPreset}
                    onConsumeLapsedPreset={handleConsumeLapsedPreset}
                    restorePreset={vocabRestorePreset}
                    onConsumeRestorePreset={handleConsumeVocabRestorePreset}
                    snapshotRef={vocabSnapshotRef}
                    onOpenBookSelector={handleOpenBookSelector}
                    onOpenUnitSelector={activeSingleUnitBookId ? handleOpenUnitSelector : undefined}
                    onOpenPlacementTest={handleOpenPlacementTest}
                    onStartLapsedPractice={handleStartLapsedPractice}
                    onLookupWord={handleLookupWord}
                    onWordAdded={handleWordAdded}
                  />
                )}
                {activeTab === 'stats' && (
                  <StatsPage
                    settings={nonThemeSettings}
                    restorePreset={statsRestorePreset}
                    onConsumeRestorePreset={handleConsumeStatsRestorePreset}
                    snapshotRef={statsSnapshotRef}
                    onOpenDailyReview={openDailyReview}
                    onOpenCheckinPoster={openCheckinPoster}
                    onOpenLapsedVocab={handleOpenLapsedVocab}
                    onStartLapsedPractice={handleStartLapsedPractice}
                    onLookupWord={handleLookupWord}
                  />
                )}
                {activeTab === 'settings' && (
                  <SettingsPage
                    settings={settings}
                    auth={auth}
                    section={settingsSection}
                    depth={settingsDepth}
                    onSectionChange={navigateToSettingsSection}
                    onBack={handleSettingsBack}
                    isDark={isDark}
                    onToggleTheme={handleToggleTheme}
                    onOpenGlobalSearch={openGlobalSearch}
                    onSyncClick={handleSyncClick}
                    syncConfigured={sync.isConfigured}
                    syncStatus={sync.status}
                    syncError={sync.errorMessage}
                    pendingLiquidGlass={glassTransition ? glassTransition.target : null}
                    onUpdateSettings={handleUpdateSettings}
                    onTriggerSync={handleTriggerSyncGuarded}
                    onRefreshQueue={handleRefreshQueueAfterReset}
                  />
                )}
              </TabReadyFrame>
            </AppShell>
          </AppReadyFrame>
          <AnimatePresence>
            {showBookModal && (
              <BookSelectorModal
                catalog={dict.catalog}
                activeBookId={settings.activeBookId}
                activeBookUnits={settings.activeBookUnits}
                initialPreviewBookId={bookModalState.previewBookId}
                accent={settings.accent}
                installedSet={dict.installedSet}
                loadingBookId={dict.loadingBookId}
                batchProgress={dict.batchProgress}
                error={dict.error}
                placementResult={placement.result}
                onOpenPlacementTest={handleOpenPlacementTest}
                onSelect={handleSelectBookFromModal}
                onSelectBookUnits={handleSelectBookUnitsFromModal}
                onSelectBooks={handleSelectBooksFromModal}
                onRemove={dict.removeBook}
                onClose={handleCloseBookSelector}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {placementModalState.open && (
              <PlacementTestModal
                initialView={placementModalState.initialView}
                savedResult={placement.result}
                catalog={dict.catalog}
                activeBookId={settings.activeBookId}
                installedSet={dict.installedSet}
                loadingBookId={dict.loadingBookId}
                accent={settings.accent}
                autoSpeak={settings.autoSpeak}
                onSaveResult={placement.saveResult}
                onSelectBook={handleSelectBookFromModal}
                onBrowseAllBooks={handleBrowseAllFromPlacement}
                onClose={handleClosePlacementTest}
              />
            )}
          </AnimatePresence>
          <ConfirmDialog
            open={showDemoConfirm}
            title="载入视频演示数据？"
            description="检测到本机已有学习记录。载入演示数据会覆盖本地词条与复习日志（演示期间自动暂停云同步），建议先在「设置 → 同步数据」导出 JSON 备份。"
            confirmLabel="覆盖并进入演示"
            danger
            onCancel={() => setShowDemoConfirm(false)}
            onConfirm={() => void applyDemoDataNow()}
          />
          <AnimatePresence>
            {dailyReviewState.open && (
              <DailyReviewModal
                dateKey={dailyReviewState.dateKey}
                initialFilter={dailyReviewState.initialFilter}
                accent={settings.accent}
                onClose={closeDailyReview}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {showCheckinPoster && (
              <CheckinPosterModal
                activeBookId={settings.activeBookId}
                activeBookUnits={settings.activeBookUnits}
                activeBookName={dict.activeBook.name}
                dailyLimit={settings.dailyLimit}
                onClose={closeCheckinPoster}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {showGlobalSearch && (
              <GlobalSearchModal
                catalog={dict.catalog}
                activeBookId={settings.activeBookId}
                activeBookName={dict.activeBook.name}
                installedSet={dict.installedSet}
                accent={settings.accent}
                suspended={Boolean(lookupTarget)}
                onLookupWord={handleLookupWord}
                onWordAdded={handleWordAdded}
                onClose={closeGlobalSearch}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {lookupTarget && (
              <WordRootSheet
                target={lookupTarget}
                accent={settings.accent}
                activeBookId={settings.activeBookId}
                catalog={dict.catalog}
                installedSet={dict.installedSet}
                aiConfig={settings.aiConfig}
                shortcuts={settings.shortcuts}
                onWordAdded={handleWordAdded}
                onOpenAiSettings={handleOpenAiSettings}
                onClose={closeWordLookup}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {appUpdate.supported && appUpdate.modalOpen && appUpdate.release && (
              <AppUpdateModal
                platform={appUpdate.platform}
                electronPlatform={appUpdate.electronPlatform}
                currentVersion={appUpdate.currentVersion}
                status={appUpdate.status}
                mode={appUpdate.mode}
                release={appUpdate.release}
                progress={appUpdate.progress}
                downloadedFilePath={appUpdate.downloadedFilePath}
                errorMessage={appUpdate.errorMessage}
                needsInstallPermission={appUpdate.needsInstallPermission}
                onStartDownload={() => void appUpdate.startDownload()}
                onCancelDownload={() => void appUpdate.cancelDownload()}
                onInstallUpdate={() => void appUpdate.installUpdate()}
                onOpenDownloadedFile={() => void appUpdate.openDownloadedFile()}
                onRevealDownloadedFile={() => void appUpdate.revealDownloadedFile()}
                onOpenReleasePage={appUpdate.openReleasePage}
                onRemindLater={appUpdate.remindLater}
                onSkipVersion={appUpdate.skipVersion}
                onClose={appUpdate.closeModal}
              />
            )}
          </AnimatePresence>
          <AppToaster isMobile={isMobile} />
          <GlassModeTransitionOverlay transition={glassTransition} />
        </>
      )}
    </MotionConfig>
  );
}

export default App;
