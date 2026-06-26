import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Sale } from "@/lib/db";
import { money, fmtDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { CrudTable } from "@/components/CrudTable";
import { Eye, Printer, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/invoices")({ component: InvoicesPage });

function InvoicesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [view, setView] = useState<Sale | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Sale | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data: rows = [] } = useQuery({
    queryKey: ["sales"],
    queryFn: async () => (await db().sales.toArray()).sort((a, b) => b.created_at - a.created_at),
  });
  const filtered = rows.filter(s => !search ||
    s.invoice_no.toLowerCase().includes(search.toLowerCase()) ||
    (s.customer_name ?? "").toLowerCase().includes(search.toLowerCase()));

  async function deleteInvoice(s: Sale) {
    setDeleting(true);
    const d = db();
    try {
      await d.transaction("rw", [d.sales, d.products, d.stock_movements, d.customers, d.audit], async () => {
        // Restore stock: aggregate base_units per product from sold items
        const perProduct = new Map<number, number>();
        for (const it of s.items) {
          const units = (it as any).base_units ?? it.qty;
          perProduct.set(it.product_id, (perProduct.get(it.product_id) ?? 0) + units);
        }
        for (const [productId, base] of perProduct) {
          const p = await d.products.get(productId);
          if (p) {
            await d.products.update(productId, {
              stock_qty: p.stock_qty + base,
              updated_at: Date.now(),
            });
          }
        }

        // Reverse customer credit balance if applicable
        if (s.payment_method === "credit" && s.customer_id) {
          const cust = await d.customers.get(s.customer_id);
          if (cust) {
            const credited = s.total - s.paid;
            if (credited > 0) {
              await d.customers.update(s.customer_id, {
                balance: Math.max(0, cust.balance - credited),
              });
            }
          }
        }

        // Remove stock movement records for this invoice
        const movements = await d.stock_movements.toArray();
        const toRemove = movements
          .filter(m => m.ref?.startsWith(s.invoice_no))
          .map(m => m.id!);
        for (const id of toRemove) await d.stock_movements.delete(id);

        // Audit log
        await d.audit.add({
          user: "system",
          action: "sale.delete",
          entity: "sale",
          entity_id: s.id!,
          created_at: Date.now(),
        });

        // Delete the sale
        await d.sales.delete(s.id!);
      });

      toast.success(`Invoice ${s.invoice_no} deleted`);
      qc.invalidateQueries({ queryKey: ["sales"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      if (view?.id === s.id) setView(null);
    } catch (e: any) {
      toast.error(String(e?.message ?? e));
    } finally {
      setDeleting(false);
      setConfirmDelete(null);
    }
  }

  function printInvoice(s: Sale) {
    const deliveryCost = (s as any).delivery_cost ?? 0;
    const w = window.open("", "_blank", "width=400,height=640");
    if (!w) return;
    w.document.write(`
      <html><head><title>${s.invoice_no}</title>
      <style>
        body{font-family:sans-serif;padding:16px;font-size:13px;color:#111}
        h2{margin:0 0 2px;font-size:16px}
        .meta{font-size:11px;color:#666;margin-bottom:12px}
        .section-title{font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#888;margin:12px 0 4px;border-bottom:1px solid #eee;padding-bottom:2px}
        table{width:100%;border-collapse:collapse}
        thead tr{background:#f5f5f5}
        th{padding:5px 6px;text-align:left;font-size:11px;font-weight:600;border-bottom:2px solid #ddd}
        td{padding:5px 6px;border-bottom:1px solid #eee}
        .r{text-align:right}
        .summary{margin-top:10px}
        .summary div{display:flex;justify-content:space-between;padding:2px 0;font-size:12px;color:#555}
        .summary .total-row{font-weight:700;font-size:13px;color:#111;border-top:1px solid #ddd;margin-top:4px;padding-top:4px}
        .summary .paid-row{border-top:1px dashed #ccc;margin-top:3px;padding-top:3px}
        .footer{margin-top:20px;text-align:center;font-size:11px;color:#888}
      </style></head><body>
      <h2>${s.invoice_no}</h2>
      <div class="meta">
        ${new Date(s.created_at).toLocaleString()}
        ${s.customer_name ? ` &nbsp;·&nbsp; ${s.customer_name}` : ""}
        &nbsp;·&nbsp; ${s.payment_method.charAt(0).toUpperCase() + s.payment_method.slice(1)}
      </div>
      <div class="section-title">Order Details</div>
      <table>
        <thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Unit Price</th><th class="r">Total</th></tr></thead>
        <tbody>
          ${s.items.map(it => `<tr>
            <td>${it.name}</td>
            <td class="r">${it.qty}</td>
            <td class="r">${it.price.toFixed(2)}</td>
            <td class="r">${it.subtotal.toFixed(2)}</td>
          </tr>`).join("")}
        </tbody>
      </table>
      <div class="section-title">Payment Summary</div>
      <div class="summary">
        <div><span>Subtotal</span><span>${s.subtotal.toFixed(2)}</span></div>
        ${s.discount > 0 ? `<div><span>Discount</span><span>-${s.discount.toFixed(2)}</span></div>` : ""}
        ${s.tax > 0 ? `<div><span>Tax</span><span>+${s.tax.toFixed(2)}</span></div>` : ""}
        ${deliveryCost > 0 ? `<div><span>Delivery Cost</span><span>+${deliveryCost.toFixed(2)}</span></div>` : ""}
        <div class="total-row"><span>Total</span><span>${s.total.toFixed(2)}</span></div>
        ${((s as any).actual_delivery_cost ?? 0) > 0 ? `<div style="font-size:11px;color:#888"><span>Actual Delivery Cost</span><span>-${((s as any).actual_delivery_cost as number).toFixed(2)}</span></div>` : ""}
        <div class="paid-row"><span>Paid</span><span>${s.paid.toFixed(2)}</span></div>
        ${s.total - s.paid > 0 ? `<div><span>Balance Due</span><span>${(s.total - s.paid).toFixed(2)}</span></div>` : ""}
      </div>
      <div class="footer">Thank you for your business!</div>
      </body></html>`);
    w.document.close(); w.focus(); w.print();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("invoices.title")}</h1>
        <Input className="w-64" placeholder={t("common.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <CrudTable rows={filtered} empty={t("common.empty")} columns={[
        { key: "no", header: t("invoices.invoice_no"), cell: (s: Sale) => <span className="font-mono text-xs">{s.invoice_no}</span> },
        { key: "cust", header: t("pos.customer"), cell: (s: Sale) => s.customer_name || t("pos.walk_in") },
        { key: "pay", header: t("pos.payment"), cell: (s: Sale) => <Badge variant="outline" className="capitalize">{s.payment_method}</Badge> },
        { key: "items", header: t("invoices.items"), align: "end", cell: (s: Sale) => s.items.length },
        { key: "total", header: t("common.total"), align: "end", cell: (s: Sale) => <span className="font-semibold">{money(s.total)}</span> },
        { key: "date", header: t("common.date"), align: "end", cell: (s: Sale) => fmtDateTime(s.created_at) },
        { key: "act", header: t("common.actions"), align: "end", cell: (s: Sale) => (
          <>
            <Button size="icon" variant="ghost" onClick={() => setView(s)}><Eye className="size-4" /></Button>
            <Button size="icon" variant="ghost" onClick={() => printInvoice(s)}><Printer className="size-4" /></Button>
            <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(s)}>
              <Trash2 className="size-4" />
            </Button>
          </>
        )},
      ]} />

      {/* Invoice detail dialog */}
      <Dialog open={!!view} onOpenChange={(o) => !o && setView(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              <span>{view?.invoice_no}</span>
              <Badge variant="outline" className="capitalize font-normal">{view?.payment_method}</Badge>
            </DialogTitle>
            <div className="text-xs text-muted-foreground pt-0.5">
              {view && fmtDateTime(view.created_at)} · {view?.customer_name || t("pos.walk_in")}
            </div>
          </DialogHeader>
          {view && (
            <div className="space-y-4 text-sm">

              {/* Order items table */}
              <div>
                <p className="text-xs font-semibold uppercase text-muted-foreground mb-1.5 tracking-wide">
                  {t("invoices.order_details")}
                </p>
                <div className="rounded-md border overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/60 text-xs uppercase">
                      <tr>
                        <th className="px-3 py-2 text-start">{t("common.name")}</th>
                        <th className="px-3 py-2 text-end">{t("common.qty")}</th>
                        <th className="px-3 py-2 text-end">{t("invoices.unit_price")}</th>
                        <th className="px-3 py-2 text-end">{t("invoices.line_total")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {view.items.map((it, i) => (
                        <tr key={i} className="hover:bg-muted/20">
                          <td className="px-3 py-2">{it.name}</td>
                          <td className="px-3 py-2 text-end tabular-nums">{it.qty}</td>
                          <td className="px-3 py-2 text-end tabular-nums">{money(it.price)}</td>
                          <td className="px-3 py-2 text-end font-medium tabular-nums">{money(it.subtotal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Payment summary */}
              <div>
                <p className="text-xs font-semibold uppercase text-muted-foreground mb-1.5 tracking-wide">
                  {t("invoices.payment_info")}
                </p>
                <div className="rounded-md border p-3 space-y-1">
                  <Row l={t("common.subtotal")} v={money(view.subtotal)} />
                  {view.discount > 0 && <Row l={t("common.discount")} v={`- ${money(view.discount)}`} />}
                  {view.tax > 0 && <Row l={t("common.tax")} v={`+ ${money(view.tax)}`} />}
                  {((view as any).delivery_cost ?? 0) > 0 && (
                    <Row l={t("pos.delivery_cost")} v={`+ ${money((view as any).delivery_cost)}`} />
                  )}
                  <Row l={t("common.total")} v={money(view.total)} bold />
                  {((view as any).actual_delivery_cost ?? 0) > 0 && (
                    <Row l={t("pos.actual_delivery_cost")} v={`- ${money((view as any).actual_delivery_cost)}`} />
                  )}
                  <div className="border-t pt-1 mt-1">
                    <Row l={t("pos.paid")} v={`${money(view.paid)} (${view.payment_method})`} />
                    {view.total - view.paid > 0 && (
                      <Row l={t("pos.change")} v={money(view.total - view.paid)} />
                    )}
                  </div>
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <Button className="flex-1" onClick={() => printInvoice(view)}>
                  <Printer className="size-4 me-2" />{t("common.print")}
                </Button>
                <Button variant="destructive" onClick={() => { setView(null); setConfirmDelete(view); }}>
                  <Trash2 className="size-4 me-2" />{t("common.delete")}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog open={!!confirmDelete} onOpenChange={(o) => { if (!o && !deleting) setConfirmDelete(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("invoices.delete_title")}</DialogTitle>
            <DialogDescription>
              {t("invoices.delete_confirm", { invoice: confirmDelete?.invoice_no ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t("invoices.delete_note")}
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmDelete(null)} disabled={deleting}>
              {t("common.cancel")}
            </Button>
            <Button variant="destructive" onClick={() => confirmDelete && deleteInvoice(confirmDelete)} disabled={deleting}>
              <Trash2 className="size-4 me-2" />
              {deleting ? t("common.loading") : t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Row({ l, v, bold }: { l: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold text-base" : "text-muted-foreground"}`}>
      <span>{l}</span><span className={bold ? "text-foreground" : ""}>{v}</span>
    </div>
  );
}
