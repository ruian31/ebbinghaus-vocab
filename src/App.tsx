import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { getGlassEngine, warmGlassEngine } from '@/components/liquid-glass/engine';
import { ensureInitialized } from './lib/db';
import { dispatchBackIntercept } from './lib/backInterceptor';
import { isLiquidGlassEnabled } from './lib/liquidGlassMode';
import type {
  ReturnEntry,
  StatsViewSnapshot,
  VocabViewSnapshot,
} from './lib/navigationStack';
import {
  exitNativeApp,
  hideNativeSplash,
  setNativeHapticsEnabled,
  subscribeNativeBackButton,
} from './lib/native';
import type { TabKey, UserSettings, WordItem } from './types/vocab';
import type { DailyReviewFilter } from './lib/dailyReview';
import type { LapsedTier } from './lib/lapsedWords';
import { useGlassReady, waitForGlassReady } from './hooks/useGlassReady';
import { useSettings } from './hooks/useSettings';
import { useIsMobile } from './hooks/useIsMobile';
import { useTheme } from './hooks/useTheme';
import { useReminders } from './hooks/useReminders';
import { useSupabaseAuth } from './hooks/useSupabaseAuth';
import { useSync } from './hooks/useSync';
import { useStudySession } from './hooks/useStudySession';
import { useDictCatalog } from './hooks/useDictCatalog';
import { useRouteState } from './hooks/useRouteState';
import { AppShell } from './components/layout/AppShell';
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import {
  GlassModeTransitionOverlay,
  type GlassModeTransitionState,
} from './components/ui/GlassModeTransitionOverlay';
import { BookSelectorModal } from './components/vocab/BookSelectorModal';
import { DailyReviewModal } from './components/study/DailyReviewModal';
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

  useEffect(() => {
    if (glassReady) {
      onFirstReady();
    }
  }, [glassReady, onFirstReady]);

  return (
    <div
      ref={frameRef}
      data-glass-mode={glassModeKey}
      className="h-full w-full"
    >
      {children}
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
      className={activeTab === 'study' ? 'h-full' : 'min-h-full'}
    >
      {children}
    </motion.div>
  );
}

export function App() {
  const [ready, setReady] = useState(false);
  const [exitToastVisible, setExitToastVisible] = useState(false);
  const lastBackPressRef = useRef(0);
  const exitToastTimerRef = useRef<number | null>(null);
  const handleFirstReady = useCallback(() => {
    dismissBootSplash();
    void hideNativeSplash();
  }, []);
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
    navigateToTab,
    navigateToSettingsSection,
    goBackContextual,
  } = useRouteState({
    captureSnapshot: handleCaptureSnapshot,
    onRestoreSnapshot: handleRestoreSnapshot,
  });

  const handleManualTabChange = useCallback(
    (tab: TabKey) => {
      navigateToTab(tab);
    },
    [navigateToTab]
  );

  const handleConsumeStatsRestorePreset = useCallback(() => {
    setStatsRestorePreset(null);
  }, []);

  const handleConsumeVocabRestorePreset = useCallback(() => {
    setVocabRestorePreset(null);
  }, []);
  const [showBookModal, setShowBookModal] = useState(false);
  const handleOpenBookSelector = useCallback(() => {
    setShowBookModal(true);
  }, []);
  const handleCloseBookSelector = useCallback(() => {
    setShowBookModal(false);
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
  const { settings, loaded: settingsLoaded, updateSettings } = useSettings();
  const isMobile = useIsMobile();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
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

  useTheme(settings.theme, settingsLoaded);

  useEffect(() => {
    setNativeHapticsEnabled(settings.hapticsEnabled ?? true);
  }, [settings.hapticsEnabled]);

  useEffect(() => {
    ensureInitialized().then(() => setReady(true));
    if (!isLiquidGlassEnabled()) return;
    // Wait 1 rAF so the compositor promotes #app-boot-splash before WebGL2 shader compilation
    const rafId = window.requestAnimationFrame(() => {
      getGlassEngine();
      void import('@/components/liquid-glass/controls/glass/runtime')
        .then(({ getGlassRuntime }) => getGlassRuntime())
        .catch(() => {});
    });
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const session = useStudySession(settings, ready && settingsLoaded);
  const dict = useDictCatalog(settings, updateSettings);
  const auth = useSupabaseAuth(
    settings.supabaseUrl,
    settings.supabaseAnonKey,
    settings.syncProvider === 'supabase'
  );
  const sync = useSync(settings, updateSettings, {
    autoSyncReady: ready && settingsLoaded && !auth.loading,
    authSession: auth.session,
    onSynced: session.refreshQueue,
  });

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
    (targetWords: WordItem[]) => {
      const loaded = session.loadLapsedReviews(targetWords, 20);
      if (loaded <= 0) return;
      navigateToTab('study', { contextual: true });
      if (settingsRef.current.liquidGlass) {
        toast.success(`已载入 ${loaded} 个易忘词，开始专项巩固`);
      }
    },
    [session.loadLapsedReviews, navigateToTab]
  );

  const handleToggleTheme = () => {
    const next = settings.theme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: next });
  };

  const handleOpenSyncSettings = useCallback(() => {
    navigateToSettingsSection('sync', { contextual: true });
  }, [navigateToSettingsSection]);

  const handleOpenAiSettings = useCallback(() => {
    navigateToSettingsSection('ai', { contextual: true });
  }, [navigateToSettingsSection]);

  const handleSyncClick = () => {
    if (!sync.isConfigured) {
      handleOpenSyncSettings();
      return;
    }
    void sync.triggerSync();
  };

  const appDataReady = ready && settingsLoaded && !session.loading;
  const glassModeKey: 'glass-on' | 'glass-off' = settings.liquidGlass ? 'glass-on' : 'glass-off';

  useReminders(settings, {
    enabled: appDataReady,
    onOpenStudy: () => {
      setShowBookModal(false);
      setDailyReviewState({ open: false });
      navigateToTab('study');
    },
  });

  // Android 硬件/手势返回键分层拦截：弹窗/弹层 -> 上下文跳转原位 -> 设置默认页 -> 首页 -> 2 秒内双击退出
  useEffect(() => {
    return subscribeNativeBackButton(() => {
      if (dispatchBackIntercept()) {
        return;
      }
      if (goBackContextual()) {
        return;
      }
      if (activeTab === 'settings' && settingsSection !== 'plan') {
        navigateToSettingsSection('plan');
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
      if (settings.liquidGlass) {
        toast('再按一次返回退出应用');
      } else {
        setExitToastVisible(true);
        if (exitToastTimerRef.current !== null) {
          window.clearTimeout(exitToastTimerRef.current);
        }
        exitToastTimerRef.current = window.setTimeout(() => {
          setExitToastVisible(false);
          exitToastTimerRef.current = null;
        }, 2000);
      }
    });
  }, [
    activeTab,
    settingsSection,
    settings.liquidGlass,
    goBackContextual,
    navigateToTab,
    navigateToSettingsSection,
  ]);

  useEffect(() => {
    return () => {
      if (exitToastTimerRef.current !== null) {
        window.clearTimeout(exitToastTimerRef.current);
      }
    };
  }, []);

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
      {appDataReady && (
        <>
          <AppReadyFrame
            frameRef={appFrameRef}
            glassModeKey={glassModeKey}
            onFirstReady={handleFirstReady}
          >
            <AppShell
              key={glassModeKey}
              activeTab={activeTab}
              onTabChange={handleManualTabChange}
              progressPercent={session.progressPercent}
              cloudSyncEnabled={settings.syncProvider !== 'none'}
              syncStatus={sync.status}
              providerLabel={sync.providerLabel}
              accountName={settings.syncProvider !== 'none' ? auth.displayName || undefined : undefined}
              onSyncClick={handleSyncClick}
              onAccountClick={handleOpenSyncSettings}
              theme={settings.theme}
              onToggleTheme={handleToggleTheme}
              mainRef={mainRef}
              restoreScrollTopRef={pendingScrollTopRef}
              scrollRestoreKey={`${activeTab}:${settingsSection}:${scrollRestoreNonce}`}
            >
              <TabReadyFrame activeTab={activeTab} skipGlassWait={isMobile && activeTab === 'vocab'}>
                {activeTab === 'study' && (
                  <StudyPage
                    settings={settings}
                    onUpdateSettings={handleUpdateSettings}
                    session={session}
                    activeBookName={dict.activeBook.name}
                    onOpenBookSelector={handleOpenBookSelector}
                    onOpenDailyReview={handleOpenTodayReview}
                    onOpenAiSettings={handleOpenAiSettings}
                    isActive={activeTab === 'study'}
                  />
                )}
                {activeTab === 'vocab' && (
                  <VocabPage
                    accent={settings.accent}
                    activeBookId={settings.activeBookId}
                    activeBookName={dict.activeBook.name}
                    lapsedPreset={vocabLapsedPreset}
                    onConsumeLapsedPreset={handleConsumeLapsedPreset}
                    restorePreset={vocabRestorePreset}
                    onConsumeRestorePreset={handleConsumeVocabRestorePreset}
                    snapshotRef={vocabSnapshotRef}
                    onOpenBookSelector={handleOpenBookSelector}
                    onStartLapsedPractice={handleStartLapsedPractice}
                  />
                )}
                {activeTab === 'stats' && (
                  <StatsPage
                    settings={settings}
                    restorePreset={statsRestorePreset}
                    onConsumeRestorePreset={handleConsumeStatsRestorePreset}
                    snapshotRef={statsSnapshotRef}
                    onOpenDailyReview={openDailyReview}
                    onOpenLapsedVocab={handleOpenLapsedVocab}
                    onStartLapsedPractice={handleStartLapsedPractice}
                  />
                )}
                {activeTab === 'settings' && (
                  <SettingsPage
                    settings={settings}
                    auth={auth}
                    section={settingsSection}
                    onSectionChange={navigateToSettingsSection}
                    syncStatus={sync.status}
                    syncError={sync.errorMessage}
                    pendingLiquidGlass={glassTransition ? glassTransition.target : null}
                    onUpdateSettings={handleUpdateSettings}
                    onTriggerSync={sync.triggerSync}
                    onRefreshQueue={() => session.refreshQueue({ force: true })}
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
                accent={settings.accent}
                installedSet={dict.installedSet}
                loadingBookId={dict.loadingBookId}
                error={dict.error}
                onSelect={dict.selectBook}
                onRemove={dict.removeBook}
                onClose={handleCloseBookSelector}
              />
            )}
          </AnimatePresence>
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
          {settings.liquidGlass && (
            <GlassToaster
              key={`toaster-${glassModeKey}-${isMobile ? 'mobile' : 'desktop'}`}
              side={isMobile ? 'top' : 'bottom'}
              align={isMobile ? 'center' : 'end'}
              offset={isMobile ? 54 : 16}
              tint={isMobile ? 0.84 : 0.72}
              optics={{ borderAlpha: 0.16, borderWidth: 0.9 }}
              gather={false}
              labels={{ less: '收起', clear: '清空' }}
            />
          )}
          {!settings.liquidGlass && exitToastVisible && (
            <div
              role="status"
              aria-live="polite"
              className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-2 text-[12.5px] font-medium text-white shadow-lg dark:bg-slate-100/95 dark:text-slate-900"
            >
              再按一次返回退出应用
            </div>
          )}
          <GlassModeTransitionOverlay transition={glassTransition} />
        </>
      )}
    </MotionConfig>
  );
}

export default App;
