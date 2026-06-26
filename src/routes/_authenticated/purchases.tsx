import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Product, type PurchaseItem } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Plus, Trash2 } from "lucide-react";
import { CrudTable } from "@/components/CrudTable";
import { money, fmtDateTime } from "@/lib/format";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_authenticated/purchases")({ component: PurchasesPage });

function PurchasesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [notes, setNotes] = useState("");
  const [paid, setPaid] = useState(0);

  const { data: rows = [] } = useQuery({ queryKey: ["purchases"], queryFn: async () => (await db().purchases.toArray()).reverse() });
  const { data: suppliers = [] } = useQuery({ queryKey: ["suppliers"], queryFn: async () => db().suppliers.toArray() });
  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: async () => db().products.toArray() });

  function addLine() { setItems(prev => [...prev, { product_id: 0, name: "", qty: 1, cost: 0, subtotal: 0 }]); }
  function setLine(i: number, patch: Partial<PurchaseItem>) {
    setItems(prev => prev.map((it, idx) => {
      if (idx !== i) return it;
      const merged = { ...it, ...patch };
      merged.subtotal = merged.qty * merged.cost;
      return merged;
    }));
  }
  function selectProduct(i: number, pid: number) {
    const p = products.find(x => x.id === pid);
    if (!p) return;
    setLine(i, { product_id: p.id!, name: p.name, cost: p.cost_price });
  }

  const total = items.reduce((a, it) => a + it.subtotal, 0);

  async function save() {
    if (!items.length) return toast.error("Add at least one line");
    const d = db();
    try {
      await d.transaction("rw", [d.purchases, d.products, d.stock_movements], async () => {
        const last = await d.purchases.orderBy("id").last();
        const seq = (last?.id ?? 0) + 1;
        const ref_no = `PUR-${new Date().getFullYear()}-${String(seq).padStart(5,"0")}`;
        const sup = suppliers.find(s => s.id === Number(supplierId));
        const id = await d.purchases.add({
          ref_no, supplier_id: sup?.id, supplier_name: sup?.name,
          items, total, paid, notes,
          created_at: Date.now(), created_by: user!.username,
        } as any);
        for (const it of items) {
          const p = await d.products.get(it.product_id);
          if (p) {
            await d.products.update(it.product_id, { stock_qty: p.stock_qty + it.qty, cost_price: it.cost, updated_at: Date.now() });
            await d.stock_movements.add({ product_id: it.product_id, type: "purchase", qty: it.qty, ref: ref_no, created_at: Date.now() });
          }
        }
      });
      toast.success(t("settings.saved"));
      setOpen(false); setItems([]); setSupplierId(""); setNotes(""); setPaid(0);
      qc.invalidateQueries({ queryKey: ["purchases"] });
      qc.invalidateQueries({ queryKey: ["products"] });
    } catch (e: any) { toast.error(e.message); }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t("purchases.title")}</h1>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button><Plus className="size-4 me-2"/>{t("purchases.new")}</Button></DialogTrigger>
          <DialogContent className="max-w-3xl">
            <DialogHeader><DialogTitle>{t("purchases.new")}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("purchases.supplier")}</Label>
                  <Select value={supplierId} onValueChange={setSupplierId}>
                    <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>{suppliers.map(s => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("pos.paid")}</Label>
                  <Input type="number" value={paid} onChange={(e)=>setPaid(Number(e.target.value)||0)} />
                </div>
              </div>
              <div className="rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs">
                    <tr><th className="p-2 text-start">{t("common.name")}</th><th className="p-2 text-end">{t("common.qty")}</th><th className="p-2 text-end">{t("products.cost")}</th><th className="p-2 text-end">{t("common.subtotal")}</th><th></th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {items.map((it, i) => (
                      <tr key={i}>
                        <td className="p-1.5">
                          <Select value={it.product_id ? String(it.product_id) : ""} onValueChange={(v)=>selectProduct(i, Number(v))}>
                            <SelectTrigger className="h-8"><SelectValue placeholder="—"/></SelectTrigger>
                            <SelectContent>{products.map(p => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}</SelectContent>
                          </Select>
                        </td>
                        <td className="p-1.5"><Input type="number" className="h-8 w-20 ms-auto" value={it.qty} onChange={(e)=>setLine(i, { qty: Number(e.target.value)||0 })}/></td>
                        <td className="p-1.5"><Input type="number" className="h-8 w-24 ms-auto" value={it.cost} onChange={(e)=>setLine(i, { cost: Number(e.target.value)||0 })}/></td>
                        <td className="p-1.5 text-end font-medium">{money(it.subtotal)}</td>
                        <td className="p-1.5"><Button size="icon" variant="ghost" onClick={()=>setItems(p=>p.filter((_,x)=>x!==i))}><Trash2 className="size-4"/></Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="p-2"><Button variant="outline" size="sm" onClick={addLine}><Plus className="size-3 me-1"/>{t("common.add")}</Button></div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Notes</Label>
                <Input value={notes} onChange={(e)=>setNotes(e.target.value)} />
              </div>
              <div className="text-end font-semibold">{t("common.total")}: {money(total)}</div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={()=>setOpen(false)}>{t("common.cancel")}</Button>
              <Button onClick={save}>{t("common.save")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <CrudTable rows={rows} empty={t("common.empty")} columns={[
        { key: "ref", header: t("purchases.ref_no"), cell: (p: any) => <span className="font-mono text-xs">{p.ref_no}</span> },
        { key: "sup", header: t("purchases.supplier"), cell: (p: any) => p.supplier_name || "—" },
        { key: "items", header: t("invoices.items"), align: "end", cell: (p: any) => p.items.length },
        { key: "total", header: t("common.total"), align: "end", cell: (p: any) => <span className="font-semibold">{money(p.total)}</span> },
        { key: "date", header: t("common.date"), align: "end", cell: (p: any) => fmtDateTime(p.created_at) },
      ]} />
    </div>
  );
}
