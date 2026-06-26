import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "@/lib/db";
import { setCurrencySymbol } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FileDown, FileUp, Save, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";

export const Route = createFileRoute("/_authenticated/settings")({ component: SettingsPage });

function SettingsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { user } = useAuth();

  const { data: settings = [] } = useQuery({ queryKey: ["settings"], queryFn: async () => db().settings.toArray() });
  const get = (k: string) => settings.find(s => s.key === k)?.value ?? "";

  const [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => { setForm(Object.fromEntries(settings.map(s => [s.key, s.value]))); }, [settings]);

  async function save() {
    const d = db();
    await Promise.all(Object.entries(form).map(([key, value]) => d.settings.put({ key, value })));
    setCurrencySymbol(form.currency_symbol || "$");
    toast.success(t("settings.saved"));
    qc.invalidateQueries({ queryKey: ["settings"] });
  }

  const [pw, setPw] = useState("");
  async function changePassword() {
    if (pw.length < 4) return toast.error("Min 4 chars");
    const u = await db().users.get(user!.id);
    if (!u) return;
    const { hash, salt } = await hashPassword(pw);
    await db().users.update(u.id!, { password_hash: hash, salt });
    setPw("");
    toast.success(t("settings.saved"));
  }

  async function exportBackup() {
    const d = db();
    const dump = {
      version: 1, exported_at: new Date().toISOString(),
      users: await d.users.toArray(),
      categories: await d.categories.toArray(),
      products: await d.products.toArray(),
      customers: await d.customers.toArray(),
      suppliers: await d.suppliers.toArray(),
      sales: await d.sales.toArray(),
      purchases: await d.purchases.toArray(),
      stock_movements: await d.stock_movements.toArray(),
      settings: await d.settings.toArray(),
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `sims-backup-${new Date().toISOString().slice(0,10)}.json`;
    a.click(); URL.revokeObjectURL(url);
    await d.settings.put({ key: "last_backup", value: String(Date.now()) });
    toast.success(t("settings.backup_done"));
    qc.invalidateQueries({ queryKey: ["settings"] });
  }

  async function importBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    if (!confirm(t("common.confirm"))) return;
    const text = await f.text();
    const data = JSON.parse(text);
    const d = db();
    await d.transaction("rw", d.tables, async () => {
      for (const tbl of ["users","categories","products","customers","suppliers","sales","purchases","stock_movements","settings"] as const) {
        if (data[tbl]) { await (d as any)[tbl].clear(); await (d as any)[tbl].bulkAdd(data[tbl]); }
      }
    });
    toast.success(t("settings.restore_done"));
    qc.invalidateQueries();
  }

  const lastBackup = get("last_backup");
  const lastBackupTxt = lastBackup ? new Date(Number(lastBackup)).toLocaleString() : t("settings.never");

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-2xl font-semibold">{t("settings.title")}</h1>

      <Card>
        <CardHeader><CardTitle>{t("settings.store_info")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <Row label={t("settings.store_name")}><Input value={form.store_name ?? ""} onChange={(e)=>setForm({...form, store_name:e.target.value})}/></Row>
          <Row label={t("common.phone")}><Input value={form.store_phone ?? ""} onChange={(e)=>setForm({...form, store_phone:e.target.value})}/></Row>
          <Row label={t("common.address")}><Input value={form.store_address ?? ""} onChange={(e)=>setForm({...form, store_address:e.target.value})}/></Row>
          <Row label={t("settings.currency")}><Input value={form.currency ?? ""} onChange={(e)=>setForm({...form, currency:e.target.value})}/></Row>
          <Row label={t("settings.currency_symbol")}><Input value={form.currency_symbol ?? ""} onChange={(e)=>setForm({...form, currency_symbol:e.target.value})}/></Row>
          <Row label={t("settings.tax_default")}><Input type="number" value={form.tax_default ?? ""} onChange={(e)=>setForm({...form, tax_default:e.target.value})}/></Row>
          <div className="sm:col-span-2"><Button onClick={save}><Save className="size-4 me-2"/>{t("common.save")}</Button></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("settings.change_password")}</CardTitle></CardHeader>
        <CardContent className="flex gap-3 items-end">
          <Row label={t("settings.new_password")}><Input type="password" value={pw} onChange={(e)=>setPw(e.target.value)}/></Row>
          <Button onClick={changePassword}><KeyRound className="size-4 me-2"/>{t("common.save")}</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("settings.backup")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("settings.last_backup")}: <span className="text-foreground font-medium">{lastBackupTxt}</span></p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={exportBackup}><FileDown className="size-4 me-2"/>{t("settings.export_backup")}</Button>
            <Button variant="outline" asChild>
              <label className="cursor-pointer"><FileUp className="size-4 me-2"/>{t("settings.import_backup")}<input type="file" accept="application/json" className="hidden" onChange={importBackup}/></label>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5 flex-1"><Label className="text-xs">{label}</Label>{children}</div>;
}
