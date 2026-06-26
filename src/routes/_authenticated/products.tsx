import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Product, type PackTier, PACK_SIZES } from "@/lib/db";
import { money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/products")({ component: ProductsPage });

const emptyPacks: PackTier[] = PACK_SIZES.map(size => ({ size, cost: 0, price: 0, barcode: "", enabled: false }));

const emptyForm: Partial<Product> = {
  sku: "", barcode: "", name: "", name_ar: "",
  cost_price: 0, sell_price: 0, tax_rate: 0,
  stock_qty: 0, min_stock: 0, is_active: 1,
  packs: emptyPacks,
};

function ProductsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Partial<Product>>(emptyForm);

  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    queryFn: async () => db().products.toArray(),
  });

  const filtered = products.filter(p =>
    !search || p.name.toLowerCase().includes(search.toLowerCase()) ||
    p.sku.toLowerCase().includes(search.toLowerCase()) ||
    (p.barcode ?? "").includes(search)
  );

  function openNew() { setForm({ ...emptyForm, packs: emptyPacks.map(p => ({ ...p })) }); setOpen(true); }
  function openEdit(p: Product) {
    const packs = PACK_SIZES.map(size => p.packs?.find(x => x.size === size) ?? { size, cost: 0, price: 0, barcode: "", enabled: false });
    setForm({ ...p, packs });
    setOpen(true);
  }

  function updatePack(size: number, patch: Partial<PackTier>) {
    setForm(f => ({
      ...f,
      packs: (f.packs ?? emptyPacks).map(p => p.size === size ? { ...p, ...patch } : p),
    }));
  }

  async function save() {
    if (!form.sku || !form.name) { toast.error("SKU + name required"); return; }
    const cleanPacks = (form.packs ?? []).filter(p => p.enabled && p.price > 0);
    const payload: Partial<Product> = { ...form, packs: cleanPacks.length ? cleanPacks : undefined };
    const now = Date.now();
    const d = db();
    try {
      if (form.id) {
        await d.products.update(form.id, { ...payload, updated_at: now } as any);
      } else {
        await d.products.add({ ...emptyForm, ...payload, created_at: now, updated_at: now } as Product);
      }
      toast.success(t("settings.saved"));
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["products"] });
    } catch (e: any) { toast.error(e.message); }
  }

  async function remove(id: number) {
    if (!confirm(t("common.confirm"))) return;
    await db().products.delete(id);
    qc.invalidateQueries({ queryKey: ["products"] });
  }

  async function onImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setForm(f => ({ ...f, image: reader.result as string }));
    reader.readAsDataURL(file);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-semibold">{t("products.title")}</h1>
        <div className="flex items-center gap-2">
          <Input className="w-64" placeholder={t("common.search")} value={search} onChange={(e)=>setSearch(e.target.value)} />
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button onClick={openNew}><Plus className="size-4 me-2" />{t("products.new")}</Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader><DialogTitle>{form.id ? t("common.edit") : t("products.new")}</DialogTitle></DialogHeader>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("products.sku")}><Input value={form.sku ?? ""} onChange={(e)=>setForm({...form, sku: e.target.value})}/></Field>
                <Field label={t("products.barcode")}><Input value={form.barcode ?? ""} onChange={(e)=>setForm({...form, barcode: e.target.value})}/></Field>
                <Field label={t("common.name") + " (EN)"}><Input value={form.name ?? ""} onChange={(e)=>setForm({...form, name: e.target.value})}/></Field>
                <Field label={t("common.name") + " (AR)"}><Input value={form.name_ar ?? ""} onChange={(e)=>setForm({...form, name_ar: e.target.value})}/></Field>
                <Field label={t("products.cost") + " (1)"}><Input type="number" value={form.cost_price ?? 0} onChange={(e)=>setForm({...form, cost_price: Number(e.target.value)})}/></Field>
                <Field label={t("products.sell") + " (1)"}><Input type="number" value={form.sell_price ?? 0} onChange={(e)=>setForm({...form, sell_price: Number(e.target.value)})}/></Field>
                <Field label={t("products.tax_rate")}><Input type="number" value={form.tax_rate ?? 0} onChange={(e)=>setForm({...form, tax_rate: Number(e.target.value)})}/></Field>
                <Field label={t("products.stock")}><Input type="number" value={form.stock_qty ?? 0} onChange={(e)=>setForm({...form, stock_qty: Number(e.target.value)})}/></Field>
                <Field label={t("products.min_stock")}><Input type="number" value={form.min_stock ?? 0} onChange={(e)=>setForm({...form, min_stock: Number(e.target.value)})}/></Field>
                <Field label={t("products.image")}>
                  <Input type="file" accept="image/*" onChange={onImage} />
                </Field>
              </div>

              <div className="mt-2 rounded-lg border p-3">
                <div className="flex items-center justify-between mb-2">
                  <Label className="text-sm font-semibold">{t("products.pack_pricing")}</Label>
                  <span className="text-xs text-muted-foreground">{t("products.pack_hint")}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs text-muted-foreground">
                      <tr>
                        <th className="text-start font-medium px-2 py-1 w-16">{t("products.pack")}</th>
                        <th className="text-start font-medium px-2 py-1 w-20">{t("common.enabled")}</th>
                        <th className="text-start font-medium px-2 py-1">{t("products.cost")}</th>
                        <th className="text-start font-medium px-2 py-1">{t("products.sell")}</th>
                        <th className="text-start font-medium px-2 py-1">{t("products.barcode")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(form.packs ?? emptyPacks).map(p => (
                        <tr key={p.size}>
                          <td className="px-2 py-1 font-mono">×{p.size}</td>
                          <td className="px-2 py-1">
                            <Checkbox checked={p.enabled} onCheckedChange={(v)=>updatePack(p.size, { enabled: !!v })}/>
                          </td>
                          <td className="px-2 py-1"><Input type="number" className="h-8" value={p.cost} disabled={!p.enabled} onChange={(e)=>updatePack(p.size, { cost: Number(e.target.value) })}/></td>
                          <td className="px-2 py-1"><Input type="number" className="h-8" value={p.price} disabled={!p.enabled} onChange={(e)=>updatePack(p.size, { price: Number(e.target.value) })}/></td>
                          <td className="px-2 py-1"><Input className="h-8 font-mono text-xs" value={p.barcode ?? ""} disabled={!p.enabled} onChange={(e)=>updatePack(p.size, { barcode: e.target.value })}/></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
                <Button onClick={save}>{t("common.save")}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase">
                <tr className="text-start">
                  <Th>{t("products.sku")}</Th>
                  <Th>{t("common.name")}</Th>
                  <Th>{t("products.barcode")}</Th>
                  <Th className="text-end">{t("products.cost")}</Th>
                  <Th className="text-end">{t("products.sell")}</Th>
                  <Th className="text-end">{t("products.stock")}</Th>
                  <Th className="text-end">{t("common.actions")}</Th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map(p => (
                  <tr key={p.id} className="hover:bg-muted/30">
                    <Td className="font-mono text-xs">{p.sku}</Td>
                    <Td className="font-medium">
                      <div>{p.name}</div>
                      {p.packs && p.packs.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {p.packs.map(pk => (
                            <Badge key={pk.size} variant="secondary" className="text-[10px] font-mono">×{pk.size}·{money(pk.price)}</Badge>
                          ))}
                        </div>
                      )}
                    </Td>
                    <Td className="font-mono text-xs text-muted-foreground">{p.barcode || "—"}</Td>
                    <Td className="text-end">{money(p.cost_price)}</Td>
                    <Td className="text-end">{money(p.sell_price)}</Td>
                    <Td className="text-end">
                      {p.stock_qty <= p.min_stock
                        ? <Badge variant="destructive">{p.stock_qty}</Badge>
                        : p.stock_qty}
                    </Td>
                    <Td className="text-end">
                      <Button size="icon" variant="ghost" onClick={()=>openEdit(p)}><Pencil className="size-4"/></Button>
                      <Button size="icon" variant="ghost" className="text-destructive" onClick={()=>remove(p.id!)}><Trash2 className="size-4"/></Button>
                    </Td>
                  </tr>
                ))}
                {!filtered.length && (
                  <tr><td colSpan={7} className="text-center py-10 text-sm text-muted-foreground">{t("common.empty")}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label className="text-xs">{label}</Label>{children}</div>;
}
function Th({ children, className = "" }: any) { return <th className={`px-4 py-2.5 font-medium ${className}`}>{children}</th>; }
function Td({ children, className = "" }: any) { return <td className={`px-4 py-2.5 ${className}`}>{children}</td>; }
