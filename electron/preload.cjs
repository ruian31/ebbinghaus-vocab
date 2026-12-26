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
});
