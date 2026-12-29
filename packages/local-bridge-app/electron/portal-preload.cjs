const { contextBridge, ipcRenderer } = require('electron');
const origin = process.argv.find(value => value.startsWith('--portal-origin='))?.slice('--portal-origin='.length);
// Sign-in pages load in the same window and must not see the native actions. The main process
// checks the sender again for every call.
if (origin && location.origin === origin && process.isMainFrame) {
  const invoke = channel => (...args) => ipcRenderer.invoke(channel, ...args);
  contextBridge.exposeInMainWorld('baileyDesktop', {
    getState: invoke('portal:state'),
    connect: invoke('portal:connect'),
    rememberAccount: invoke('portal:remember-account'),
    chooseFolder: invoke('portal:choose-folder'),
    resume: invoke('portal:resume'),
    forget: invoke('portal:forget'),
    openConnectionSettings: invoke('portal:connection-settings')
  });
}
