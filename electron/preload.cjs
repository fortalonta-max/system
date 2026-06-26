const { contextBridge, ipcRenderer } = require("electron");

// Sandboxed bridge between renderer and main. Renderer uses window.api.*
contextBridge.exposeInMainWorld("api", {
  isElectron: true,
  backup: {
    save: (json) => ipcRenderer.invoke("backup:save", json),
    open: () => ipcRenderer.invoke("backup:open"),
  },
  dbKey: () => ipcRenderer.invoke("db:key"),
});
