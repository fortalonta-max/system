import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "@/lib/db";
import { money, fmtDate } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FileDown, FileSpreadsheet } from "lucide-react";
import jsPDF from "jspdf";
import * as XLSX from "xlsx";

export const Route = createFileRoute("/_authenticated/reports")({ component: ReportsPage });

// Format a Date object to YYYY-MM-DD in LOCAL time (not UTC)
function localIsoDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Parse a YYYY-MM-DD string as local midnight timestamp (avoids UTC offset issues)
function localDayStart(iso: string) {
  return new Date(iso + "T00:00:00").getTime();
}
function localDayEnd(iso: string) {
  return new Date(iso + "T23:59:59.999").getTime();
}

function firstDayOfMonth() {
  const d = new Date();
  return localIsoDay(new Date(d.getFullYear(), d.getMonth(), 1));
}

function ReportsPage() {
  const { t } = useTranslation();
  const [from, setFrom] = useState(firstDayOfMonth());
  const [to, setTo] = useState(localIsoDay(new Date()));

  const fromTs = localDayStart(from);
  const toTs = localDayEnd(to);

  const { data: sales = [], isLoading: salesLoading } = useQuery({
    queryKey: ["sales"],
    queryFn: async () => db().sales.toArray(),
  });
  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    queryFn: async () => db().products.toArray(),
  });

  const inRange = useMemo(
    () => sales.filter(s => s.created_at >= fromTs && s.created_at <= toTs),
    [sales, fromTs, toTs],
  );
  const productMap = useMemo(() => new Map(products.map(p => [p.id!, p])), [products]);

  const salesRows = inRange.map(s => {
    const itemCost = s.items.reduce((acc, it) => {
      const lineCost = (it as any).cost != null
        ? (it as any).cost * it.qty
        : (productMap.get(it.product_id)?.cost_price ?? 0) * ((it as any).base_units ?? it.qty);
      return acc + lineCost;
    }, 0);
    const actualDelivery = (s as any).actual_delivery_cost ?? 0;
    const netProfit = s.total - itemCost - actualDelivery;
    return {
      invoice: s.invoice_no,
      date: fmtDate(s.created_at),
      customer: s.customer_name || "Walk-in",
      items: s.items.length,
      subtotal: s.subtotal,
      discount: s.discount,
      tax: s.tax,
      delivery: (s as any).delivery_cost ?? 0,
      total: s.total,
      net_profit: netProfit,
    };
  });
  const totalRevenue = inRange.reduce((a, s) => a + s.total, 0);
  const totalSalesNetProfit = salesRows.reduce((a, r) => a + r.net_profit, 0);

  // Profit = total revenue - cost of goods sold - actual delivery cost (merchant's expense).
  // delivery_cost is charged to the customer and is part of total revenue.
  // actual_delivery_cost is the merchant's real shipping expense, deducted from profit.
  const profitRows = inRange.map(s => {
    const itemCost = s.items.reduce((acc, it) => {
      const lineCost = (it as any).cost != null
        ? (it as any).cost * it.qty
        : (productMap.get(it.product_id)?.cost_price ?? 0) * ((it as any).base_units ?? it.qty);
      return acc + lineCost;
    }, 0);
    const grossProfit = s.subtotal - s.discount - itemCost;
    const deliveryRevenue = (s as any).delivery_cost ?? 0;
    const actualDelivery = (s as any).actual_delivery_cost ?? 0;
    const netProfit = s.total - itemCost - actualDelivery;
    return {
      invoice: s.invoice_no,
      date: fmtDate(s.created_at),
      customer: s.customer_name || "Walk-in",
      revenue: s.total,
      cost_of_goods: itemCost,
      gross_profit: grossProfit,
      delivery_charged: deliveryRevenue,
      actual_delivery: actualDelivery,
      net_profit: netProfit,
    };
  });

  const totalCOGS = profitRows.reduce((a, r) => a + r.cost_of_goods, 0);
  const totalActualDelivery = profitRows.reduce((a, r) => a + r.actual_delivery, 0);
  const totalNetProfit = profitRows.reduce((a, r) => a + r.net_profit, 0);

  const inventoryRows = products.map(p => ({
    sku: p.sku,
    name: p.name,
    stock: p.stock_qty,
    min_stock: p.min_stock,
    cost_price: p.cost_price,
    sell_price: p.sell_price,
    stock_value: p.stock_qty * p.cost_price,
  }));
  const inventoryValue = inventoryRows.reduce((a, r) => a + r.stock_value, 0);

  function exportExcel(name: string, rows: any[]) {
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
    XLSX.writeFile(wb, `${name}-${Date.now()}.xlsx`);
  }
  function exportPDF(title: string, rows: any[]) {
    const doc = new jsPDF();
    doc.setFontSize(14); doc.text(title, 14, 16);
    doc.setFontSize(9);
    const keys = rows[0] ? Object.keys(rows[0]) : [];
    let y = 26;
    doc.text(keys.join(" | "), 14, y); y += 6;
    rows.slice(0, 60).forEach(r => {
      const line = keys.map(k => String(r[k])).join(" | ");
      doc.text(line.slice(0, 110), 14, y); y += 5;
      if (y > 280) { doc.addPage(); y = 16; }
    });
    doc.save(`${title}-${Date.now()}.pdf`);
  }

  const loading = salesLoading;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t("reports.title")}</h1>

      <Card>
        <CardContent className="p-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">{t("reports.from")}</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("reports.to")}</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground self-end pb-1">
            {inRange.length} {t("invoices.title").toLowerCase()}
          </p>
        </CardContent>
      </Card>

      <Tabs defaultValue="sales">
        <TabsList>
          <TabsTrigger value="sales">{t("reports.sales_report")}</TabsTrigger>
          <TabsTrigger value="profit">{t("reports.profit_report")}</TabsTrigger>
          <TabsTrigger value="inventory">{t("reports.inventory_report")}</TabsTrigger>
        </TabsList>

        <TabsContent value="sales">
          <ReportPanel
            title={
              <span className="flex flex-wrap gap-4 items-center">
                <span>
                  {t("common.total")}: <strong>{money(totalRevenue)}</strong>
                </span>
                <span className="text-emerald-500">
                  {t("reports.net_profit")}: <strong>{money(totalSalesNetProfit)}</strong>
                </span>
              </span>
            }
            onPdf={() => exportPDF("sales", salesRows)}
            onXls={() => exportExcel("sales", salesRows)}
          >
            <SimpleTable rows={salesRows} loading={loading} />
          </ReportPanel>
        </TabsContent>

        <TabsContent value="profit">
          <ReportPanel
            title={
              <span className="flex flex-wrap gap-4 items-center">
                <span>
                  {t("reports.total_cost")}: <strong>{money(totalCOGS)}</strong>
                </span>
                {totalActualDelivery > 0 && (
                  <span className="text-muted-foreground">
                    {t("pos.actual_delivery_cost")}: <strong>{money(totalActualDelivery)}</strong>
                  </span>
                )}
                <span className="text-emerald-500">
                  {t("reports.net_profit")}: <strong>{money(totalNetProfit)}</strong>
                </span>
              </span>
            }
            onPdf={() => exportPDF("profit", profitRows)}
            onXls={() => exportExcel("profit", profitRows)}
          >
            <SimpleTable rows={profitRows} loading={loading} />
          </ReportPanel>
        </TabsContent>

        <TabsContent value="inventory">
          <ReportPanel
            title={`${t("reports.inventory_value")}: ${money(inventoryValue)}`}
            onPdf={() => exportPDF("inventory", inventoryRows)}
            onXls={() => exportExcel("inventory", inventoryRows)}
          >
            <SimpleTable rows={inventoryRows} loading={false} />
          </ReportPanel>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ReportPanel({ title, children, onPdf, onXls }: any) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onPdf}>
            <FileDown className="size-4 me-2" />{t("reports.export_pdf")}
          </Button>
          <Button variant="outline" size="sm" onClick={onXls}>
            <FileSpreadsheet className="size-4 me-2" />{t("reports.export_excel")}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-0 max-h-[60vh] overflow-auto">{children}</CardContent>
    </Card>
  );
}

function SimpleTable({ rows, loading }: { rows: any[]; loading: boolean }) {
  if (loading) return <p className="text-center text-sm text-muted-foreground py-10">Loading...</p>;
  if (!rows.length) return <p className="text-center text-sm text-muted-foreground py-10">No data in selected date range</p>;
  const keys = Object.keys(rows[0]);
  return (
    <table className="w-full text-sm">
      <thead className="bg-muted/50 sticky top-0 text-xs uppercase">
        <tr>{keys.map(k => <th key={k} className="px-3 py-2 text-start">{k.replace(/_/g, " ")}</th>)}</tr>
      </thead>
      <tbody className="divide-y">
        {rows.map((r, i) => (
          <tr key={i} className="hover:bg-muted/30">
            {keys.map(k => (
              <td key={k} className="px-3 py-1.5">
                {typeof r[k] === "number" ? r[k].toFixed(2) : String(r[k])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
