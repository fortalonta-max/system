import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/inventory")({ component: InventoryPage });

function InventoryPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState(0);

  const { data: movements = [] } = useQuery({
    queryKey: ["movements"],
    queryFn: async () => (await db().stock_movements.toArray()).sort((a,b)=>b.created_at-a.created_at).slice(0, 200),
  });
  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: async () => db().products.toArray() });
  const map = new Map(products.map(p => [p.id!, p]));

  async function adjust() {
    const pid = Number(productId);
    if (!pid || !qty) return toast.error("Pick product + qty");
    const p = await db().products.get(pid); if (!p) return;
    await db().products.update(pid, { stock_qty: p.stock_qty + qty, updated_at: Date.now() });
    await db().stock_movements.add({ product_id: pid, type: "adjustment", qty, ref: "manual", created_at: Date.now() });
    toast.success(t("settings.saved"));
    setQty(0);
    qc.invalidateQueries({ queryKey: ["movements"] });
    qc.invalidateQueries({ queryKey: ["products"] });
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t("inventory.title")}</h1>

      <Card>
        <CardHeader><CardTitle>{t("inventory.adjustment")}</CardTitle></CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto]">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("nav.products")}</Label>
              <Select value={productId} onValueChange={setProductId}>
                <SelectTrigger><SelectValue placeholder="—"/></SelectTrigger>
                <SelectContent>{products.map(p => <SelectItem key={p.id} value={String(p.id)}>{p.name} (×{p.stock_qty})</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("common.qty")} (±)</Label>
              <Input type="number" value={qty} onChange={(e)=>setQty(Number(e.target.value)||0)} />
            </div>
            <div className="flex items-end"><Button onClick={adjust}>{t("common.save")}</Button></div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("inventory.movements")}</CardTitle></CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase">
                <tr><th className="px-4 py-2 text-start">{t("common.date")}</th>
                  <th className="px-4 py-2 text-start">{t("nav.products")}</th>
                  <th className="px-4 py-2 text-start">{t("inventory.type")}</th>
                  <th className="px-4 py-2 text-end">{t("common.qty")}</th>
                  <th className="px-4 py-2 text-start">Ref</th></tr>
              </thead>
              <tbody className="divide-y">
                {movements.map(m => (
                  <tr key={m.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2 text-xs">{fmtDateTime(m.created_at)}</td>
                    <td className="px-4 py-2 font-medium">{map.get(m.product_id)?.name ?? "—"}</td>
                    <td className="px-4 py-2"><Badge variant="outline" className="capitalize">{m.type}</Badge></td>
                    <td className={`px-4 py-2 text-end font-semibold ${m.qty < 0 ? "text-destructive" : "text-success"}`}>{m.qty > 0 ? "+" : ""}{m.qty}</td>
                    <td className="px-4 py-2 text-xs text-muted-foreground">{m.ref || "—"}</td>
                  </tr>
                ))}
                {!movements.length && <tr><td colSpan={5} className="text-center text-muted-foreground py-10">{t("common.empty")}</td></tr>}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
