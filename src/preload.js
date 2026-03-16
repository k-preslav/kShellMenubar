const { contextBridge, ipcRenderer } = require('electron');
const os = require('os');

contextBridge.exposeInMainWorld('electronAPI', {
  username: os.userInfo().username,
  openFlyout: (type, layout) => ipcRenderer.send('open-flyout', { type, layout }),
  onFlyoutType: (cb) => ipcRenderer.on('flyout-type', (_, type) => cb(type)),
  onFlyoutContentVisible: (cb) => ipcRenderer.on('flyout-content-visible', (_, v) => cb(v)),
  rendererReady: () => ipcRenderer.send('flyout-renderer-ready'),
  getAudioSessions: () => ipcRenderer.invoke('get-audio-sessions'),
  setAppVolume: (appName, volume) => ipcRenderer.send('set-app-volume', { appName, volume }),
  toggleAppMute: (appName) => ipcRenderer.send('toggle-app-mute', { appName }),
  setMasterVolume: (volume) => ipcRenderer.send('set-master-volume', { volume }),
  toggleMasterMute: () => ipcRenderer.send('toggle-master-mute'),
  onBatteryUpdate: (cb) => {
    const subscription = (_, info) => cb(info);
    ipcRenderer.on('battery-update', subscription);
    return () => ipcRenderer.removeListener('battery-update', subscription);
  },
  getBatteryInfo: () => ipcRenderer.invoke('get-battery-info'),
});