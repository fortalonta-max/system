import { Link, Outlet, useRouterState, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  LayoutDashboard, ShoppingCart, Package, Warehouse, Users, Truck,
  ClipboardList, FileText, BarChart3, Calculator, LineChart, Settings as SettingsIcon, LogOut,
  Languages, Moon, Sun,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { setLanguage } from "@/lib/i18n";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";

const NAV = [
  { to: "/dashboard", icon: LayoutDashboard, key: "dashboard" },
  { to: "/pos", icon: ShoppingCart, key: "pos" },
  { to: "/products", icon: Package, key: "products" },
  { to: "/inventory", icon: Warehouse, key: "inventory" },
  { to: "/customers", icon: Users, key: "customers" },
  { to: "/suppliers", icon: Truck, key: "suppliers" },
  { to: "/purchases", icon: ClipboardList, key: "purchases" },
  { to: "/invoices", icon: FileText, key: "invoices" },
  { to: "/reports", icon: BarChart3, key: "reports" },
  { to: "/accounting", icon: Calculator, key: "accounting" },
  { to: "/advanced-accounting", icon: LineChart, key: "advanced_accounting" },
  { to: "/settings", icon: SettingsIcon, key: "settings" },
] as const;

export function AppShell() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [dark, setDark] = useState(true);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  async function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    await db().settings.put({ key: "theme", value: next ? "dark" : "light" });
  }
  async function toggleLang() {
    const next = i18n.language === "ar" ? "en" : "ar";
    setLanguage(next);
    await db().settings.put({ key: "language", value: next });
  }

  return (
    <div className="flex h-screen w-full bg-background text-foreground">
      <aside className="hidden md:flex w-60 shrink-0 flex-col border-e bg-sidebar text-sidebar-foreground">
        <div className="px-5 py-5 border-b border-sidebar-border">
          <div className="text-base font-semibold">{t("app.name")}</div>
          <div className="text-xs text-muted-foreground mt-0.5">{t("app.tagline")}</div>
        </div>
        <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {NAV.map(({ to, icon: Icon, key }) => {
            const active = pathname === to || pathname.startsWith(to + "/");
            return (
              <Link key={to} to={to}
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ${
                  active ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                         : "hover:bg-sidebar-accent/60"}`}>
                <Icon className="size-4" />
                <span>{t(`nav.${key}`)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="p-3 border-t border-sidebar-border text-xs">
          <div className="px-2 py-1.5 text-muted-foreground">
            {user?.username} · <span className="capitalize">{user?.role}</span>
          </div>
          <Button variant="ghost" size="sm" className="w-full justify-start gap-2"
            onClick={() => { logout(); navigate({ to: "/login" }); }}>
            <LogOut className="size-4" /> {t("nav.logout")}
          </Button>
        </div>
      </aside>

      <div className="flex flex-1 flex-col min-w-0">
        <header className="flex h-14 items-center justify-between border-b px-4 md:px-6">
          <div className="md:hidden font-semibold">{t("app.name")}</div>
          <div className="flex-1" />
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={toggleLang} title={t("common.language")}>
              <Languages className="size-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={toggleTheme} title={t("common.theme")}>
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
          </div>
        </header>
        <main className="flex-1 overflow-auto p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
