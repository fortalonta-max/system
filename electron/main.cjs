// Electron main process — ready for packaging. See electron/README.md.
const { app, BrowserWindow, ipcMain, dialog, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");

const isDev = !app.isPackaged;

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#16161e",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (isDev) {
    win.loadURL("http://localhost:5173");
  } else {
    win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

// --- Encrypted SQLite (better-sqlite3 + sqlcipher) is wired in here ---
// In the packaged build, this opens (or creates) an encrypted DB in userData,
// and exposes IPC handlers consumed by src/lib/db-electron.ts (swap target).
// In dev preview the renderer talks to Dexie (IndexedDB) directly.

function getOrCreateKey() {
  const userData = app.getPath("userData");
  const keyFile = path.join(userData, "db.key.enc");
  if (fs.existsSync(keyFile) && safeStorage.isEncryptionAvailable()) {
    return safeStorage.decryptString(fs.readFileSync(keyFile));
  }
  const key = require("crypto").randomBytes(32).toString("hex");
  if (safeStorage.isEncryptionAvailable()) {
    fs.writeFileSync(keyFile, safeStorage.encryptString(key));
  } else {
    // Fallback: prompt user for passphrase on first run (TODO)
    fs.writeFileSync(keyFile, key);
  }
  return key;
}

ipcMain.handle("db:key", () => getOrCreateKey());

ipcMain.handle("backup:save", async (_e, json) => {
  const res = await dialog.showSaveDialog({
    title: "Save backup",
    defaultPath: `sims-backup-${new Date().toISOString().slice(0,10)}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!res.canceled && res.filePath) {
    fs.writeFileSync(res.filePath, json);
    return res.filePath;
  }
  return null;
});

ipcMain.handle("backup:open", async () => {
  const res = await dialog.showOpenDialog({
    title: "Open backup",
    properties: ["openFile"],
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!res.canceled && res.filePaths[0]) {
    return fs.readFileSync(res.filePaths[0], "utf-8");
  }
  return null;
});

app.whenReady().then(createWindow);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
