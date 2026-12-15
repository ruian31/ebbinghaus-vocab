import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import type { TabKey } from './types/vocab';
import { ensureInitialized } from './lib/db';
import { useSettings } from './hooks/useSettings';
import { useTheme } from './hooks/useTheme';
import { useSupabaseAuth } from './hooks/useSupabaseAuth';
import { useSync } from './hooks/useSync';
import { useStudySession } from './hooks/useStudySession';
import { useDictCatalog } from './hooks/useDictCatalog';
import { AppShell } from './components/layout/AppShell';
import { BookSelectorModal } from './components/vocab/BookSelectorModal';
import { StudyPage } from './pages/StudyPage';
import { VocabPage } from './pages/VocabPage';
import { StatsPage } from './pages/StatsPage';
import { SettingsPage, type SettingsSection } from './pages/SettingsPage';

export function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('study');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('plan');
  const [showBookModal, setShowBookModal] = useState(false);
  const { settings, loaded: settingsLoaded, updateSettings } = useSettings();

  useTheme(settings.theme);

  useEffect(() => {
    ensureInitialized().then(() => setReady(true));
  }, []);

  const session = useStudySession(settings);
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
    setSettingsSection('sync');
    setActiveTab('settings');
  };

  const handleSyncClick = () => {
    if (!sync.isConfigured) {
      handleOpenSyncSettings();
      return;
    }
    void sync.triggerSync();
  };

  if (!ready) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--bg-canvas)] text-[14px] text-[var(--text-muted)]">
        正在加载词库...
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <AppShell
        activeTab={activeTab}
        onTabChange={setActiveTab}
        progressPercent={session.progressPercent}
        syncStatus={sync.status}
        providerLabel={sync.providerLabel}
        accountName={auth.displayName || undefined}
        onSyncClick={handleSyncClick}
        onAccountClick={handleOpenSyncSettings}
        theme={settings.theme}
        onToggleTheme={handleToggleTheme}
      >
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          className="min-h-full"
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
              onSectionChange={setSettingsSection}
              syncStatus={sync.status}
              syncError={sync.errorMessage}
              onUpdateSettings={updateSettings}
              onTriggerSync={sync.triggerSync}
              onPostponeOverdue={session.handlePostponeOverdue}
              onRefreshQueue={session.refreshQueue}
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
    </MotionConfig>
  );
}

export default App;
