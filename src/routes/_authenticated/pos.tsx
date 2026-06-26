import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Product, type SaleItem } from "@/lib/db";
import { useAuth } from "@/lib/auth";
import { money } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Plus, Minus, Trash2, ShoppingCart } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/pos")({ component: POS });

// size  = pack tier size (for display label only, e.g. 12 → "×12 box")
// price = per-unit price at this tier  (pk.price / pk.size)
// cost  = per-unit cost  at this tier  (pk.cost  / pk.size)
// isTier = true for pack-tier options; false for the plain unit option
type PackOption = { size: number; price: number; cost: number; isTier: boolean };

function packOptions(p: Product): PackOption[] {
  const opts: PackOption[] = [{ size: 1, price: p.sell_price, cost: p.cost_price, isTier: false }];
  for (const pk of p.packs ?? []) {
    if (pk.enabled && pk.price > 0) {
      opts.push({
        size: pk.size,
        price: pk.price, // already the per-unit price for this tier — do NOT divide
        cost: pk.cost,   // already the per-unit cost  for this tier — do NOT divide
        isTier: true,
      });
    }
  }
  return opts;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function POS() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();
  const isAr = i18n.language === "ar";

  const { data: products = [] } = useQuery({
    queryKey: ["products", "active"],
    queryFn: async () => (await db().products.where("is_active").equals(1).toArray()),
  });
  const { data: customers = [] } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => db().customers.toArray(),
  });

  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [discount, setDiscount] = useState(0);
  const [deliveryCost, setDeliveryCost] = useState(0);
  const [actualDeliveryCost, setActualDeliveryCost] = useState(0);
  const [taxRate, setTaxRate] = useState(0);
  const [paid, setPaid] = useState(0);
  const [payment, setPayment] = useState<"cash" | "card" | "credit">("cash");
  const [customerId, setCustomerId] = useState<string>("walk");
  const [invoiceDate, setInvoiceDate] = useState(todayIso());
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { searchRef.current?.focus(); }, []);

  const filtered = useMemo(() => {
    if (!query.trim()) return products.slice(0, 24);
    const q = query.toLowerCase();
    return products.filter(p =>
      p.name.toLowerCase().includes(q) ||
      (p.name_ar ?? "").includes(query) ||
      p.sku.toLowerCase().includes(q) ||
      (p.barcode ?? "").includes(query)
    ).slice(0, 24);
  }, [products, query]);

  function currentBaseInCart(productId: number, excludeIdx = -1) {
    return cart.reduce((a, it, i) => i === excludeIdx ? a : (it.product_id === productId ? a + it.base_units : a), 0);
  }

  function addToCart(p: Product, opt: PackOption) {
    const already = currentBaseInCart(p.id!);
    // Each selection always adds exactly 1 unit regardless of tier size
    if (already + 1 > p.stock_qty) { toast.error(t("pos.out_of_stock")); return; }
    // Name includes the tier label so items from different tiers stay separate in cart
    const baseName = isAr && p.name_ar ? p.name_ar : p.name;
    const name = opt.isTier ? `${baseName} · ×${opt.size}` : baseName;
    setCart(prev => {
      // Deduplicate by name (product + tier combination)
      const i = prev.findIndex(x => x.product_id === p.id && x.name === name);
      if (i >= 0) {
        const next = [...prev];
        const nq = next[i].qty + 1;
        // pack_size is always 1 → base_units = qty
        next[i] = { ...next[i], qty: nq, subtotal: nq * next[i].price, base_units: nq };
        return next;
      }
      return [...prev, {
        product_id: p.id!, name,
        qty: 1,
        pack_size: 1,       // always 1 unit; tier info is only in the name
        price: opt.price,   // per-unit price for this tier
        cost: opt.cost,     // per-unit cost  for this tier
        discount: 0,
        subtotal: opt.price,
        base_units: 1,      // deduct exactly 1 unit from stock
      }];
    });
  }
  function setQty(idx: number, qty: number) {
    const q = Math.max(1, qty);
    setCart(prev => {
      const it = prev[idx];
      const p = products.find(x => x.id === it.product_id);
      if (p) {
        const others = currentBaseInCart(it.product_id, idx);
        // pack_size is always 1 — each qty unit deducts exactly 1 from stock
        if (others + q > p.stock_qty) { toast.error(t("pos.out_of_stock")); return prev; }
      }
      return prev.map((x, i) => i === idx ? { ...x, qty: q, subtotal: q * x.price, base_units: q } : x);
    });
  }
  function removeAt(idx: number) { setCart(prev => prev.filter((_, i) => i !== idx)); }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && query.trim()) {
      const q = query.trim();
      for (const p of products) {
        if (p.barcode === q || p.sku === q) {
          addToCart(p, { size: 1, price: p.sell_price, cost: p.cost_price, isTier: false });
          setQuery(""); return;
        }
        const pk = p.packs?.find(x => x.enabled && x.barcode === q);
        if (pk) {
          // Barcode scan for a tier → add 1 unit at the price already stored for this tier
          addToCart(p, { size: pk.size, price: pk.price, cost: pk.cost, isTier: true });
          setQuery(""); return;
        }
      }
    }
  }

  const subtotal = cart.reduce((a, it) => a + it.subtotal, 0);
  const afterDiscount = Math.max(0, subtotal - discount);
  // Tax is applied as a flat percentage entered by the user on (subtotal - discount)
  const taxAmount = afterDiscount * (taxRate / 100);
  // delivery_cost is charged to the customer → added to total (invoice amount)
  const total = Math.max(0, afterDiscount + taxAmount + deliveryCost);
  const change = Math.max(0, paid - total);

  // Profit = revenue - cost of goods - merchant's actual delivery expense
  const itemCost = cart.reduce((a, it) => a + (it.cost ?? 0) * it.base_units, 0);
  const profit = total - itemCost - actualDeliveryCost;

  async function checkout() {
    if (cart.length === 0) return;
    const d = db();
    try {
      // Parse invoice date as local midnight timestamp
      const invoiceTs = new Date(invoiceDate + "T00:00:00").getTime();
      await d.transaction("rw", [d.sales, d.products, d.stock_movements, d.customers, d.audit], async () => {
        const last = await d.sales.orderBy("id").last();
        const seq = (last?.id ?? 0) + 1;
        const invoiceYear = new Date(invoiceTs).getFullYear();
        const invoice_no = `INV-${invoiceYear}-${String(seq).padStart(5, "0")}`;
        const cust = customerId !== "walk" ? customers.find(c => c.id === Number(customerId)) : undefined;
        const sale = {
          invoice_no,
          customer_id: cust?.id, customer_name: cust?.name,
          items: cart, subtotal, discount, tax: taxAmount, total,
          delivery_cost: deliveryCost,
          actual_delivery_cost: actualDeliveryCost,
          paid: payment === "credit" ? paid : Math.min(paid || total, total),
          payment_method: payment,
          created_at: invoiceTs,
          created_by: user!.username,
        };
        const id = await d.sales.add(sale as any);
        const perProduct = new Map<number, number>();
        for (const it of cart) {
          perProduct.set(it.product_id, (perProduct.get(it.product_id) ?? 0) + it.base_units);
        }
        for (const [productId, base] of perProduct) {
          const p = await d.products.get(productId);
          if (p) {
            await d.products.update(productId, { stock_qty: p.stock_qty - base, updated_at: Date.now() });
          }
        }
        for (const it of cart) {
          await d.stock_movements.add({
            product_id: it.product_id, type: "sale",
            qty: -it.base_units,
            ref: `${invoice_no} · ${it.qty}× pack of ${it.pack_size}`,
            created_at: invoiceTs,
          });
        }
        if (cust && payment === "credit") {
          await d.customers.update(cust.id!, { balance: cust.balance + (total - (paid || 0)) });
        }
        await d.audit.add({ user: user!.username, action: "sale.create", entity: "sale", entity_id: id, created_at: Date.now() });
      });
      toast.success(t("pos.invoice_saved"));
      setCart([]); setDiscount(0); setDeliveryCost(0); setActualDeliveryCost(0); setTaxRate(0); setPaid(0);
      setPayment("cash"); setCustomerId("walk"); setInvoiceDate(todayIso());
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["sales"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      searchRef.current?.focus();
    } catch (e: any) {
      toast.error(String(e?.message ?? e));
    }
  }

  return (
    <div className="flex flex-col lg:grid lg:grid-cols-[1fr_440px] gap-4 h-[calc(100vh-7rem)]">

      {/* ── Left: product catalogue ── */}
      <div className="flex flex-col gap-3 min-h-0">
        <Input
          ref={searchRef}
          placeholder={t("pos.scan_or_search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onSearchKey}
          className="h-12 text-base shrink-0"
        />
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 overflow-y-auto pe-1 flex-1">
          {filtered.map(p => {
            const opts = packOptions(p);
            return (
              <div key={p.id} className="rounded-lg border bg-card p-3 hover:border-primary hover:shadow-sm transition cursor-pointer">
                <div className="font-medium text-sm line-clamp-2">{isAr && p.name_ar ? p.name_ar : p.name}</div>
                <div className="text-xs text-muted-foreground mt-0.5 flex justify-between">
                  <span>{p.sku}</span>
                  <span className={p.stock_qty <= p.min_stock ? "text-destructive font-semibold" : ""}>
                    ×{p.stock_qty}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {opts.map(o => (
                    <button
                      key={o.size}
                      onClick={() => addToCart(p, o)}
                      disabled={p.stock_qty < 1}
                      className="px-2 py-1 rounded-md border text-xs font-medium hover:border-primary hover:bg-primary/10 transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <span className="font-mono">{o.isTier ? `×${o.size}` : "1"}</span>
                      <span className="ms-1 text-primary">{money(o.price)}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {!filtered.length && (
            <p className="col-span-full text-center text-sm text-muted-foreground py-10">{t("common.empty")}</p>
          )}
        </div>
      </div>

      {/* ── Right: cart + checkout ── */}
      <Card className="flex flex-col min-h-0 overflow-hidden">
        <CardContent className="flex flex-col h-full p-0 overflow-hidden">

          {/* Cart header */}
          <div className="flex items-center gap-2 px-4 py-3 border-b shrink-0">
            <ShoppingCart className="size-4 text-primary" />
            <span className="font-semibold">{t("pos.title")}</span>
            {cart.length > 0 && (
              <span className="ms-1 inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold w-5 h-5">
                {cart.length}
              </span>
            )}
          </div>

          {/* Cart items — fixed height section, always visible */}
          <div className="shrink-0 border-b" style={{ minHeight: "180px", maxHeight: "40vh", overflowY: "auto" }}>
            {cart.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-10 px-4">{t("pos.cart_empty")}</p>
            ) : (
              <div className="px-4">
                {/* Column headers */}
                <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-1 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b sticky top-0 bg-card">
                  <span>{t("common.name")}</span>
                  <span className="text-center w-24">{t("common.qty")}</span>
                  <span className="text-end w-16">{t("common.price")}</span>
                  <span className="w-6" />
                </div>
                <div className="divide-y">
                  {cart.map((it, i) => (
                    <div key={i} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-1 py-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{it.name}</div>
                        <div className="text-xs text-muted-foreground">{money(it.price)} / {t("products.units")}</div>
                      </div>
                      <div className="flex items-center gap-0.5 w-24 justify-center">
                        <Button variant="outline" size="icon" className="size-6 shrink-0" onClick={() => setQty(i, it.qty - 1)}>
                          <Minus className="size-2.5" />
                        </Button>
                        <Input
                          className="h-6 w-10 text-center text-sm px-0"
                          value={it.qty}
                          onChange={(e) => setQty(i, Number(e.target.value) || 1)}
                        />
                        <Button variant="outline" size="icon" className="size-6 shrink-0" onClick={() => setQty(i, it.qty + 1)}>
                          <Plus className="size-2.5" />
                        </Button>
                      </div>
                      <div className="w-16 text-end text-sm font-semibold tabular-nums">{money(it.subtotal)}</div>
                      <Button variant="ghost" size="icon" className="size-6 text-destructive shrink-0" onClick={() => removeAt(i)}>
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Checkout form — scrollable */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            <div>
              <Label className="text-xs">{t("pos.customer")}</Label>
              <Select value={customerId} onValueChange={setCustomerId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="walk">{t("pos.walk_in")}</SelectItem>
                  {customers.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {/* Invoice date — allows back-dating for older invoices */}
            <div>
              <Label className="text-xs">{t("pos.invoice_date")}</Label>
              <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">{t("common.discount")}</Label>
                <Input type="number" min={0} value={discount} onChange={(e)=>setDiscount(Number(e.target.value)||0)} />
              </div>
              <div>
                <Label className="text-xs">{t("pos.delivery_cost")}</Label>
                <Input type="number" min={0} value={deliveryCost} onChange={(e)=>setDeliveryCost(Number(e.target.value)||0)} />
              </div>
            </div>
            <div>
              <Label className="text-xs">{t("pos.actual_delivery_cost")}</Label>
              <Input type="number" min={0} value={actualDeliveryCost} onChange={(e)=>setActualDeliveryCost(Number(e.target.value)||0)} />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">{t("common.tax")} %</Label>
                <Input
                  type="number" min={0} max={100} step={0.1}
                  placeholder="0"
                  value={taxRate === 0 ? "" : taxRate}
                  onChange={(e) => setTaxRate(Number(e.target.value) || 0)}
                />
              </div>
              <div>
                <Label className="text-xs">{t("pos.payment")}</Label>
                <Select value={payment} onValueChange={(v: any) => setPayment(v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">{t("pos.cash")}</SelectItem>
                    <SelectItem value="card">{t("pos.card")}</SelectItem>
                    <SelectItem value="credit">{t("pos.credit")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label className="text-xs">{t("pos.paid")}</Label>
              <Input type="number" min={0} value={paid} onChange={(e)=>setPaid(Number(e.target.value)||0)} />
            </div>

            <div className="space-y-1 text-sm pt-1">
              <Row label={t("common.subtotal")} value={money(subtotal)} />
              {discount > 0 && <Row label={t("common.discount")} value={`- ${money(discount)}`} />}
              {taxRate > 0 && (
                <Row label={`${t("common.tax")} (${taxRate}%)`} value={`+ ${money(taxAmount)}`} />
              )}
              {deliveryCost > 0 && (
                <Row label={t("pos.delivery_cost")} value={`+ ${money(deliveryCost)}`} />
              )}
              <Row label={t("common.total")} value={money(total)} bold />
              {paid > 0 && <Row label={t("pos.change")} value={money(change)} />}
              {cart.length > 0 && (
                <div className="border-t mt-1 pt-1 space-y-0.5">
                  {actualDeliveryCost > 0 && (
                    <Row label={t("pos.actual_delivery_cost")} value={`- ${money(actualDeliveryCost)}`} muted />
                  )}
                  <Row label={t("reports.net_profit")} value={money(profit)} profit />
                </div>
              )}
            </div>

            <Button className="w-full h-11 text-base" onClick={checkout} disabled={cart.length === 0}>
              {t("pos.checkout")} · {money(total)}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value, bold, muted, profit }: { label: string; value: string; bold?: boolean; muted?: boolean; profit?: boolean }) {
  const rowClass = bold
    ? "text-base font-semibold"
    : profit
    ? "text-sm font-semibold text-emerald-600 dark:text-emerald-400"
    : muted
    ? "text-xs text-muted-foreground italic"
    : "text-muted-foreground";
  return (
    <div className={`flex justify-between ${rowClass}`}>
      <span>{label}</span>
      <span className={bold ? "text-foreground" : profit ? "" : ""}>{value}</span>
    </div>
  );
}
