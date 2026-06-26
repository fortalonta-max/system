import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Customer } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Pencil, Plus, Trash2, History } from "lucide-react";
import { CrudTable } from "@/components/CrudTable";
import { money, fmtDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/customers")({ component: CustomersPage });

function CustomersPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Partial<Customer>>({ name: "", balance: 0 });
  const [historyOf, setHistoryOf] = useState<Customer | null>(null);

  const { data: customers = [] } = useQuery({
    queryKey: ["customers"], queryFn: async () => db().customers.toArray(),
  });
  const { data: history = [] } = useQuery({
    queryKey: ["customer-history", historyOf?.id],
    enabled: !!historyOf,
    queryFn: async () => db().sales.where("customer_id").equals(historyOf!.id!).reverse().sortBy("created_at"),
  });

  async function save() {
    if (!form.name) return toast.error("Name required");
    const d = db();
    if (form.id) await d.customers.update(form.id, form);
    else await d.customers.add({ ...form, balance: form.balance ?? 0, created_at: Date.now() } as Customer);
    toast.success(t("settings.saved"));
    setOpen(false); setForm({ name: "", balance: 0 });
    qc.invalidateQueries({ queryKey: ["customers"] });
  }
  async function remove(id: number) {
    if (!confirm(t("common.confirm"))) return;
    await db().customers.delete(id);
    qc.invalidateQueries({ queryKey: ["customers"] });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t("customers.title")}</h1>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => setForm({ name: "", balance: 0 })}><Plus className="size-4 me-2" />{t("customers.new")}</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{form.id ? t("common.edit") : t("customers.new")}</DialogTitle></DialogHeader>
            <div className="grid gap-3">
              <FormRow label={t("common.name")}><Input value={form.name ?? ""} onChange={(e)=>setForm({...form, name:e.target.value})}/></FormRow>
              <FormRow label={t("common.phone")}><Input value={form.phone ?? ""} onChange={(e)=>setForm({...form, phone:e.target.value})}/></FormRow>
              <FormRow label={t("common.email")}><Input value={form.email ?? ""} onChange={(e)=>setForm({...form, email:e.target.value})}/></FormRow>
              <FormRow label={t("common.address")}><Input value={form.address ?? ""} onChange={(e)=>setForm({...form, address:e.target.value})}/></FormRow>
              <FormRow label={t("common.balance")}><Input type="number" value={form.balance ?? 0} onChange={(e)=>setForm({...form, balance:Number(e.target.value)})}/></FormRow>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={()=>setOpen(false)}>{t("common.cancel")}</Button>
              <Button onClick={save}>{t("common.save")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <CrudTable
        rows={customers}
        empty={t("common.empty")}
        columns={[
          { key: "name", header: t("common.name"), cell: (c: Customer) => <span className="font-medium">{c.name}</span> },
          { key: "phone", header: t("common.phone"), cell: (c: Customer) => c.phone || "—" },
          { key: "email", header: t("common.email"), cell: (c: Customer) => c.email || "—" },
          { key: "balance", header: t("common.balance"), align: "end",
            cell: (c: Customer) => c.balance > 0 ? <Badge variant="destructive">{money(c.balance)}</Badge> : money(c.balance) },
          { key: "actions", header: t("common.actions"), align: "end",
            cell: (c: Customer) => (
              <>
                <Button size="icon" variant="ghost" onClick={()=>setHistoryOf(c)}><History className="size-4"/></Button>
                <Button size="icon" variant="ghost" onClick={()=>{ setForm(c); setOpen(true); }}><Pencil className="size-4"/></Button>
                <Button size="icon" variant="ghost" className="text-destructive" onClick={()=>remove(c.id!)}><Trash2 className="size-4"/></Button>
              </>
            )},
        ]}
      />

      <Dialog open={!!historyOf} onOpenChange={(o)=>!o && setHistoryOf(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{t("customers.history")} — {historyOf?.name}</DialogTitle></DialogHeader>
          <div className="max-h-96 overflow-y-auto divide-y">
            {history.map(s => (
              <div key={s.id} className="py-2 flex justify-between text-sm">
                <div>
                  <div className="font-medium">{s.invoice_no}</div>
                  <div className="text-xs text-muted-foreground">{fmtDateTime(s.created_at)}</div>
                </div>
                <div className="font-semibold">{money(s.total)}</div>
              </div>
            ))}
            {!history.length && <p className="text-center text-sm text-muted-foreground py-6">{t("common.empty")}</p>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FormRow({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label className="text-xs">{label}</Label>{children}</div>;
}
