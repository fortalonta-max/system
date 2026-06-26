# Electron desktop packaging

The app currently runs in the browser preview with **Dexie (IndexedDB)** as its
local store. The same UI is ready to be packaged as a desktop Electron app for
Windows / macOS / Linux. The Electron shell loads `dist/index.html` and provides
native file dialogs (backup/restore) and an OS-keychain-protected DB key via
`window.api`.

## Build a desktop binary

```bash
# 1. Install Electron tooling
bun add -d electron @electron/packager

# 2. Add to package.json:
#    "main": "electron/main.cjs"
#    and set "base": "./" in vite.config.ts

# 3. Build the SPA
bun run build

# 4. Package
npx @electron/packager . "SalesInventory" \
  --platform=linux --arch=x64 \
  --out=electron-release --overwrite \
  --ignore='^/src' --ignore='^/public' \
  --ignore='^/electron-release'
```

For full encrypted SQLite (recommended for production), add `better-sqlite3`
with SQLCipher and swap `src/lib/db.ts` for an IPC wrapper. The Dexie schema
and the SQL schema are 1:1, so the renderer code does not change.

## Why this architecture

- **Renderer is sandboxed** (`contextIsolation: true`, `nodeIntegration: false`).
- **All native power** (filesystem, keychain, printing) is in `main.cjs`.
- **One UI** runs both in the Lovable browser preview and the desktop build.
- **Audit log + monotonic `updated_at`** on every record makes it easy to bolt
  on multi-device / cloud sync later (ElectricSQL, PowerSync, or a custom delta sync)
  without rewriting the UI.
