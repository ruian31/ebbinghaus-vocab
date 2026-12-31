import { useEffect, useSyncExternalStore } from 'react';
import {
  cancelAppUpdateDownload,
  checkForAppUpdate,
  clearPendingUpdateNotice,
  closeUpdateModal,
  getAppUpdateSnapshot,
  initAppUpdateRuntime,
  installAppUpdate,
  openAndroidUnknownSourcesSettings,
  openDesktopDownloadedFile,
  openUpdateModal,
  openUpdateReleasePage,
  remindLaterUpdate,
  revealDesktopDownloadedFile,
  runStartupAppUpdateCheck,
  skipAvailableVersion,
  startAppUpdateDownload,
  subscribeAppUpdate,
} from '../../lib/platform/appUpdate';

const STARTUP_CHECK_DELAY_MS = 3200;

export function useAppUpdate(options?: { enableStartupCheck?: boolean }) {
  const enableStartupCheck = Boolean(options?.enableStartupCheck);
  const state = useSyncExternalStore(
    subscribeAppUpdate,
    getAppUpdateSnapshot,
    getAppUpdateSnapshot
  );

  useEffect(() => {
    if (!state.supported) return;
    initAppUpdateRuntime();
  }, [state.supported]);

  useEffect(() => {
    if (!enableStartupCheck || !state.supported) return;
    const timer = window.setTimeout(() => {
      void runStartupAppUpdateCheck();
    }, STARTUP_CHECK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [enableStartupCheck, state.supported]);

  return {
    ...state,
    checkForUpdate: checkForAppUpdate,
    startDownload: startAppUpdateDownload,
    cancelDownload: cancelAppUpdateDownload,
    installUpdate: installAppUpdate,
    openInstallPermissionSettings: openAndroidUnknownSourcesSettings,
    openDownloadedFile: openDesktopDownloadedFile,
    revealDownloadedFile: revealDesktopDownloadedFile,
    openReleasePage: openUpdateReleasePage,
    openModal: openUpdateModal,
    closeModal: closeUpdateModal,
    clearPendingNotice: clearPendingUpdateNotice,
    remindLater: remindLaterUpdate,
    skipVersion: skipAvailableVersion,
  };
}
