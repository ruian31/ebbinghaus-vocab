import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ensureInitialized } from './lib/db';
import { useSettings } from './hooks/useSettings';
import { useTheme } from './hooks/useTheme';
import { useSupabaseAuth } from './hooks/useSupabaseAuth';
import { useSync } from './hooks/useSync';
import { useStudySession } from './hooks/useStudySession';
import { useDictCatalog } from './hooks/useDictCatalog';
import { useRouteState } from './hooks/useRouteState';
import { AppShell } from './components/layout/AppShell';
import { GlassToaster } from '@/components/liquid-glass/glass-toast';
import { BookSelectorModal } from './components/vocab/BookSelectorModal';
import { StudyPage } from './pages/StudyPage';
import { VocabPage } from './pages/VocabPage';
import { StatsPage } from './pages/StatsPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  const [ready, setReady] = useState(false);
  const {
    activeTab,
    settingsSection,
    navigateToTab,
    navigateToSettingsSection,
  } = useRouteState();
  const [showBookModal, setShowBookModal] = useState(false);
  const { settings, loaded: settingsLoaded, updateSettings } = useSettings();

  useTheme(settings.theme, settingsLoaded);

  useEffect(() => {
    ensureInitialized().then(() => setReady(true));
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

  const handleToggleTheme = () => {
    const next = settings.theme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: next });
  };

  const handleOpenSyncSettings = () => {
    navigateToSettingsSection('sync');
  };

  const handleSyncClick = () => {
    if (!sync.isConfigured) {
      handleOpenSyncSettings();
      return;
    }
    void sync.triggerSync();
  };

  if (!ready || !settingsLoaded || session.loading) {
    return <div className="h-full w-full bg-[var(--bg-canvas)]" />;
  }

  const glassModeKey = settings.liquidGlass ? 'glass-on' : 'glass-off';

  return (
    <MotionConfig reducedMotion="user">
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
        theme={settings.theme}
        onToggleTheme={handleToggleTheme}
      >
        <motion.div
          key={activeTab}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          className={activeTab === 'study' ? 'h-full' : 'min-h-full'}
        >
          {activeTab === 'study' && (
            <StudyPage
              settings={settings}
              onUpdateSettings={updateSettings}
              session={session}
              activeBookName={dict.activeBook.name}
              onOpenBookSelector={() => setShowBookModal(true)}
              isActive={activeTab === 'study' && !showBookModal}
            />
          )}
          {activeTab === 'vocab' && (
            <VocabPage
              accent={settings.accent}
              activeBookId={settings.activeBookId}
              activeBookName={dict.activeBook.name}
              onOpenBookSelector={() => setShowBookModal(true)}
            />
          )}
          {activeTab === 'stats' && <StatsPage settings={settings} />}
          {activeTab === 'settings' && (
            <SettingsPage
              settings={settings}
              auth={auth}
              section={settingsSection}
              onSectionChange={navigateToSettingsSection}
              syncStatus={sync.status}
              syncError={sync.errorMessage}
              onUpdateSettings={updateSettings}
              onTriggerSync={sync.triggerSync}
              onRefreshQueue={() => session.refreshQueue({ force: true })}
            />
          )}
        </motion.div>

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
              onClose={() => setShowBookModal(false)}
            />
          )}
        </AnimatePresence>
      </AppShell>
      {settings.liquidGlass && (
        <GlassToaster
          key={`toaster-${glassModeKey}`}
          side="bottom"
          align="end"
          labels={{ less: '收起', clear: '清空' }}
        />
      )}
    </MotionConfig>
  );
}

export default App;
