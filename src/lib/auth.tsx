import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { db, DEFAULT_SETTINGS, type UserRole } from "./db";
import { hashPassword, verifyPassword } from "./crypto";
import { setCurrencySymbol } from "./format";
import { setLanguage } from "./i18n";

export interface SessionUser { id: number; username: string; role: UserRole; }

interface AuthCtx {
  user: SessionUser | null;
  ready: boolean;
  login: (u: string, p: string) => Promise<boolean>;
  logout: () => void;
}

const Ctx = createContext<AuthCtx>({
  user: null, ready: false,
  login: async () => false, logout: () => {},
});

const SESSION_KEY = "sims_session";

async function ensureSeed() {
  const d = db();
  const userCount = await d.users.count();
  if (userCount === 0) {
    const { hash, salt } = await hashPassword("admin");
    await d.users.add({
      username: "admin",
      password_hash: hash,
      salt,
      role: "admin",
      created_at: Date.now(),
    });
  }
  const settingsCount = await d.settings.count();
  if (settingsCount === 0) {
    await d.settings.bulkAdd(
      Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value }))
    );
  }
  // seed a few demo products if empty
  const productCount = await d.products.count();
  if (productCount === 0) {
    const now = Date.now();
    await d.categories.bulkAdd([
      { name: "Beverages", name_ar: "مشروبات" },
      { name: "Snacks", name_ar: "وجبات خفيفة" },
      { name: "Groceries", name_ar: "بقالة" },
    ]);
    await d.products.bulkAdd([
      { sku: "BEV-001", barcode: "1000000001", name: "Bottled Water 500ml", name_ar: "ماء معدني ٥٠٠مل", category_id: 1, cost_price: 0.20, sell_price: 0.50, tax_rate: 0, stock_qty: 120, min_stock: 24, is_active: 1, created_at: now, updated_at: now },
      { sku: "BEV-002", barcode: "1000000002", name: "Cola Can 330ml", name_ar: "كولا ٣٣٠مل", category_id: 1, cost_price: 0.40, sell_price: 1.00, tax_rate: 5, stock_qty: 80, min_stock: 24, is_active: 1, created_at: now, updated_at: now },
      { sku: "SNK-001", barcode: "1000000003", name: "Potato Chips", name_ar: "بطاطس مقرمشة", category_id: 2, cost_price: 0.60, sell_price: 1.50, tax_rate: 5, stock_qty: 14, min_stock: 20, is_active: 1, created_at: now, updated_at: now },
      { sku: "SNK-002", barcode: "1000000004", name: "Chocolate Bar", name_ar: "لوح شوكولاتة", category_id: 2, cost_price: 0.80, sell_price: 2.00, tax_rate: 5, stock_qty: 60, min_stock: 15, is_active: 1, created_at: now, updated_at: now },
      { sku: "GRC-001", barcode: "1000000005", name: "Rice 1kg", name_ar: "أرز ١ كجم", category_id: 3, cost_price: 1.20, sell_price: 2.50, tax_rate: 0, stock_qty: 40, min_stock: 10, is_active: 1, created_at: now, updated_at: now },
      { sku: "GRC-002", barcode: "1000000006", name: "Sugar 1kg", name_ar: "سكر ١ كجم", category_id: 3, cost_price: 0.90, sell_price: 1.80, tax_rate: 0, stock_qty: 5, min_stock: 10, is_active: 1, created_at: now, updated_at: now },
    ]);
  }
}

async function loadSettings() {
  const d = db();
  const sym = await d.settings.get("currency_symbol");
  if (sym) setCurrencySymbol(sym.value);
  const lang = (await d.settings.get("language"))?.value as "en" | "ar" | undefined;
  if (lang) setLanguage(lang);
  const theme = (await d.settings.get("theme"))?.value;
  if (theme === "dark") document.documentElement.classList.add("dark");
  else document.documentElement.classList.remove("dark");
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        await ensureSeed();
        await loadSettings();
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw) setUser(JSON.parse(raw));
      } catch (e) { console.error(e); }
      setReady(true);
    })();
  }, []);

  async function login(username: string, password: string) {
    const u = await db().users.where("username").equals(username).first();
    if (!u) return false;
    const ok = await verifyPassword(password, u.password_hash, u.salt);
    if (!ok) return false;
    await db().users.update(u.id!, { last_login: Date.now() });
    const session: SessionUser = { id: u.id!, username: u.username, role: u.role };
    setUser(session);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return true;
  }
  function logout() {
    setUser(null);
    sessionStorage.removeItem(SESSION_KEY);
  }

  return <Ctx.Provider value={{ user, ready, login, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
