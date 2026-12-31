import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdminLayout } from './components/AdminLayout';
import { AdminLoginView } from './components/AdminLoginView';
import { AuditLogsPanel } from './components/AuditLogsPanel';
import { OverviewPanel } from './components/OverviewPanel';
import { UserDetailDrawer } from './components/UserDetailDrawer';
import { UsersPanel } from './components/UsersPanel';
import { useAdminAuth } from './hooks/useAdminAuth';
import { useAdminTheme } from './hooks/useAdminTheme';
import { loadAdminBookMap, type AdminBookInfo } from './lib/bookCatalog';
import type { AdminTabKey } from './types';

function parseAdminTabFromPath(pathname: string): AdminTabKey {
  const normalized = pathname.replace(/\/+$/, '');
  if (normalized === '/admin/users') return 'users';
  if (normalized === '/admin/audit') return 'audit';
  return 'overview';
}

function getPathForAdminTab(tab: AdminTabKey): string {
  switch (tab) {
    case 'users':
      return '/admin/users';
    case 'audit':
      return '/admin/audit';
    default:
      return '/admin';
  }
}

export function AdminApp() {
  const auth = useAdminAuth();
  const { theme, resolvedDark, cycleTheme } = useAdminTheme();

  const [activeTab, setActiveTab] = useState<AdminTabKey>(() =>
    parseAdminTabFromPath(window.location.pathname)
  );
  const [bookMap, setBookMap] = useState<Record<string, AdminBookInfo>>({});
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [usersInitialSyncFilter, setUsersInitialSyncFilter] = useState<
    'all' | 'synced' | 'unsynced' | 'warning'
  >('all');
  const [usersRefreshSignal, setUsersRefreshSignal] = useState(0);

  useEffect(() => {
    void loadAdminBookMap().then(setBookMap);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(parseAdminTabFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleSelectTab = useCallback((tab: AdminTabKey) => {
    setActiveTab(tab);
    if (tab !== 'users') {
      setUsersInitialSyncFilter('all');
    }
    const targetPath = getPathForAdminTab(tab);
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  }, []);

  const handleJumpToWarningUsers = useCallback(() => {
    setUsersInitialSyncFilter('warning');
    setActiveTab('users');
    if (window.location.pathname !== '/admin/users') {
      window.history.pushState(null, '', '/admin/users');
    }
  }, []);

  if (auth.status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500 dark:bg-slate-950 dark:text-slate-400">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="h-4.5 w-4.5 animate-spin text-indigo-600" />
          <span>正在校验管理员会话...</span>
        </div>
      </div>
    );
  }

  if (auth.status !== 'authenticated' || !auth.actor || !auth.accessToken) {
    return (
      <AdminLoginView
        status={auth.status === 'authenticated' ? 'unauthenticated' : auth.status}
        errorMessage={auth.errorMessage}
        signedInEmail={auth.signedInEmail}
        submitting={auth.submitting}
        onSignIn={auth.signIn}
        onSignOut={auth.signOut}
        onRetry={auth.refreshAuth}
      />
    );
  }

  return (
    <AdminLayout
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      actor={auth.actor}
      theme={theme}
      onCycleTheme={cycleTheme}
      onSignOut={auth.signOut}
    >
      {activeTab === 'overview' && (
        <OverviewPanel
          accessToken={auth.accessToken}
          resolvedDark={resolvedDark}
          bookMap={bookMap}
          onOpenUser={setSelectedUserId}
          onJumpToWarningUsers={handleJumpToWarningUsers}
        />
      )}

      {activeTab === 'users' && (
        <UsersPanel
          accessToken={auth.accessToken}
          bookMap={bookMap}
          initialSyncFilter={usersInitialSyncFilter}
          refreshSignal={usersRefreshSignal}
          onSelectUser={setSelectedUserId}
        />
      )}

      {activeTab === 'audit' && (
        <AuditLogsPanel
          accessToken={auth.accessToken}
          onSelectUser={setSelectedUserId}
        />
      )}

      <UserDetailDrawer
        userId={selectedUserId}
        accessToken={auth.accessToken}
        actor={auth.actor}
        resolvedDark={resolvedDark}
        bookMap={bookMap}
        onClose={() => setSelectedUserId(null)}
        onUserMutated={() => setUsersRefreshSignal((n) => n + 1)}
      />
    </AdminLayout>
  );
}
