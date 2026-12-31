'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ebbinghausDesktop', {
  isElectron: true,
  platform: process.platform,
  getAppVersion: () => ipcRenderer.invoke('desktop:get-version'),
  getPrefs: () => ipcRenderer.invoke('desktop:get-prefs'),
  updatePrefs: (partial) => ipcRenderer.invoke('desktop:update-prefs', partial),
  showWindow: () => ipcRenderer.invoke('desktop:show-window'),
  hideToTray: () => ipcRenderer.invoke('desktop:hide-to-tray'),
  updater: {
    getState: () => ipcRenderer.invoke('desktop:update-get-state'),
    check: (options) => ipcRenderer.invoke('desktop:update-check', options),
    download: () => ipcRenderer.invoke('desktop:update-download'),
    cancelDownload: () => ipcRenderer.invoke('desktop:update-cancel'),
    installAndRestart: () => ipcRenderer.invoke('desktop:update-install'),
    openDownloadedFile: () => ipcRenderer.invoke('desktop:update-open-file'),
    showDownloadedInFolder: () => ipcRenderer.invoke('desktop:update-show-folder'),
    onStateChange: (listener) => {
      if (typeof listener !== 'function') return () => {};
      const handler = (_event, nextState) => {
        listener(nextState);
      };
      ipcRenderer.on('desktop:update-state', handler);
      return () => {
        ipcRenderer.removeListener('desktop:update-state', handler);
      };
    },
  },
  ota: {
    getState: () => ipcRenderer.invoke('desktop:ota-get-state'),
    checkAndDownload: (options) => ipcRenderer.invoke('desktop:ota-check', options),
    applyNow: () => ipcRenderer.invoke('desktop:ota-apply'),
    confirmReady: () => ipcRenderer.invoke('desktop:ota-confirm-ready'),
    rollbackToBuiltIn: () => ipcRenderer.invoke('desktop:ota-rollback'),
  },
});
