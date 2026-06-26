import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { db } from "@/lib/db";
import { money, fmtDateTime, startOfDay, startOfMonth } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DollarSign, Receipt, TrendingUp, AlertTriangle, BadgeDollarSign } from "lucide-react";

export const Route = createFileRoute("/_authenticated/dashboard")({ component: Dashboard });

// Profit = total revenue - cost of goods sold - actual delivery cost (merchant's expense).
// delivery_cost is charged to the customer and included in total revenue.
// actual_delivery_cost is the merchant's real shipping expense, deducted from profit.
function calcSaleProfit(
  s: { total: number; actual_delivery_cost?: number; items: Array<{ subtotal: number; cost?: number; qty: number; base_units?: number; product_id: number }> },
  productMap: Map<number, { cost_price: number }>,
): number {
  const itemCost = s.items.reduce((acc, it) => {
    const lineCost = (it as any).cost != null
      ? (it as any).cost * it.qty
      : (productMap.get(it.product_id)?.cost_price ?? 0) * ((it as any).base_units ?? it.qty);
    return acc + lineCost;
  }, 0);
  return s.total - itemCost - (s.actual_delivery_cost ?? 0);
}

function Dashboard() {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ["dashboard"],
    queryFn: async () => {
      const d = db();
      const today = startOfDay();
      const month = startOfMonth();
      const sales = await d.sales.toArray();
      const products = await d.products.toArray();
      const productMap = new Map(products.map(p => [p.id!, p]));

      const todaySales = sales.filter(s => s.created_at >= today);
      const monthSales = sales.filter(s => s.created_at >= month);
      const lowStock = products.filter(p => p.stock_qty <= p.min_stock && p.is_active);
      const recent = [...sales].sort((a, b) => b.created_at - a.created_at).slice(0, 8);

      const productSales = new Map<number, { name: string; qty: number; revenue: number }>();
      for (const s of sales) for (const it of s.items) {
        const e = productSales.get(it.product_id) ?? { name: it.name, qty: 0, revenue: 0 };
        e.qty += it.qty; e.revenue += it.subtotal;
        productSales.set(it.product_id, e);
      }
      const top = [...productSales.values()].sort((a, b) => b.qty - a.qty).slice(0, 6);

      const todayProfit = todaySales.reduce((a, s) => a + calcSaleProfit(s as any, productMap), 0);
      const monthProfit = monthSales.reduce((a, s) => a + calcSaleProfit(s as any, productMap), 0);

      return {
        todayCount: todaySales.length,
        todayRevenue: todaySales.reduce((a, s) => a + s.total, 0),
        monthRevenue: monthSales.reduce((a, s) => a + s.total, 0),
        monthCount: monthSales.length,
        todayProfit,
        monthProfit,
        lowStock, recent, top,
      };
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("dashboard.title")}</h1>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard icon={Receipt} label={t("dashboard.sales_today")} value={String(data?.todayCount ?? 0)} hint={t("dashboard.invoices_count")} />
        <StatCard icon={DollarSign} label={t("dashboard.revenue_today")} value={money(data?.todayRevenue ?? 0)} />
        <StatCard icon={BadgeDollarSign} label={t("dashboard.profit_today")} value={money(data?.todayProfit ?? 0)} tone={data && data.todayProfit < 0 ? "warn" : "profit"} />
        <StatCard icon={TrendingUp} label={t("dashboard.sales_month")} value={money(data?.monthRevenue ?? 0)} hint={`${data?.monthCount ?? 0} ${t("dashboard.invoices_count")}`} />
        <StatCard icon={BadgeDollarSign} label={t("dashboard.profit_month")} value={money(data?.monthProfit ?? 0)} tone={data && data.monthProfit < 0 ? "warn" : "profit"} />
        <StatCard icon={AlertTriangle} label={t("dashboard.low_stock")} value={String(data?.lowStock.length ?? 0)} tone={data && data.lowStock.length > 0 ? "warn" : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t("dashboard.recent_invoices")}</CardTitle></CardHeader>
          <CardContent>
            {data?.recent.length ? (
              <div className="divide-y">
                {data.recent.map(s => (
                  <div key={s.id} className="flex items-center justify-between py-2 text-sm">
                    <div>
                      <div className="font-medium">{s.invoice_no}</div>
                      <div className="text-xs text-muted-foreground">{fmtDateTime(s.created_at)}</div>
                    </div>
                    <div className="font-semibold">{money(s.total)}</div>
                  </div>
                ))}
              </div>
            ) : <Empty />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{t("dashboard.top_products")}</CardTitle></CardHeader>
          <CardContent>
            {data?.top.length ? (
              <div className="divide-y">
                {data.top.map((p, i) => (
                  <div key={i} className="flex items-center justify-between py-2 text-sm">
                    <div className="font-medium">{p.name}</div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-muted-foreground">×{p.qty}</span>
                      <span className="font-semibold">{money(p.revenue)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : <Empty />}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>{t("dashboard.low_stock")}</CardTitle></CardHeader>
        <CardContent>
          {data?.lowStock.length ? (
            <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
              {data.lowStock.map(p => (
                <div key={p.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
                  <div>
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">{p.sku}</div>
                  </div>
                  <Badge variant="destructive">{p.stock_qty} / {p.min_stock}</Badge>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-muted-foreground">{t("dashboard.no_low_stock")}</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, hint, tone }: { icon: any; label: string; value: string; hint?: string; tone?: "warn" | "profit" }) {
  const colorClass =
    tone === "warn"
      ? "bg-destructive/10 text-destructive"
      : tone === "profit"
      ? "bg-emerald-500/10 text-emerald-500"
      : "bg-primary/10 text-primary";
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
          <div className={`grid size-9 place-items-center rounded-md ${colorClass}`}>
            <Icon className="size-4" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-semibold">{value}</div>
        {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}
function Empty() { const { t } = useTranslation(); return <p className="text-sm text-muted-foreground py-4 text-center">{t("common.empty")}</p>; }
