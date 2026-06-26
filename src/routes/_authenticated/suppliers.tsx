import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Supplier } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { CrudTable } from "@/components/CrudTable";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/suppliers")({ component: SuppliersPage });

function SuppliersPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Partial<Supplier>>({ name: "" });

  const { data: rows = [] } = useQuery({ queryKey: ["suppliers"], queryFn: async () => db().suppliers.toArray() });

  async function save() {
    if (!form.name) return toast.error("Name required");
    const d = db();
    if (form.id) await d.suppliers.update(form.id, form);
    else await d.suppliers.add({ ...form, created_at: Date.now() } as Supplier);
    toast.success(t("settings.saved"));
    setOpen(false); setForm({ name: "" });
    qc.invalidateQueries({ queryKey: ["suppliers"] });
  }
  async function remove(id: number) {
    if (!confirm(t("common.confirm"))) return;
    await db().suppliers.delete(id);
    qc.invalidateQueries({ queryKey: ["suppliers"] });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t("suppliers.title")}</h1>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button onClick={()=>setForm({ name: "" })}><Plus className="size-4 me-2"/>{t("suppliers.new")}</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{form.id ? t("common.edit") : t("suppliers.new")}</DialogTitle></DialogHeader>
            <div className="grid gap-3">
              {(["name","phone","email","address"] as const).map(k => (
                <div key={k} className="space-y-1.5">
                  <Label className="text-xs">{t(`common.${k}`)}</Label>
                  <Input value={(form as any)[k] ?? ""} onChange={(e)=>setForm({...form, [k]: e.target.value})}/>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={()=>setOpen(false)}>{t("common.cancel")}</Button>
              <Button onClick={save}>{t("common.save")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <CrudTable
        rows={rows} empty={t("common.empty")}
        columns={[
          { key: "name", header: t("common.name"), cell: (s: Supplier) => <span className="font-medium">{s.name}</span> },
          { key: "phone", header: t("common.phone"), cell: (s: Supplier) => s.phone || "—" },
          { key: "email", header: t("common.email"), cell: (s: Supplier) => s.email || "—" },
          { key: "address", header: t("common.address"), cell: (s: Supplier) => s.address || "—" },
          { key: "actions", header: t("common.actions"), align: "end",
            cell: (s: Supplier) => (
              <>
                <Button size="icon" variant="ghost" onClick={()=>{ setForm(s); setOpen(true); }}><Pencil className="size-4"/></Button>
                <Button size="icon" variant="ghost" className="text-destructive" onClick={()=>remove(s.id!)}><Trash2 className="size-4"/></Button>
              </>
            )},
        ]}
      />
    </div>
  );
}
