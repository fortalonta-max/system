import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type AccountingEntry } from "@/lib/db";
import { money, fmtDate } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Trash2, TrendingUp, TrendingDown, Megaphone, DollarSign, Scale } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/accounting")({ component: AccountingPage });

type ExpenseCategory = "raw_materials" | "advertising" | "other";

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function AccountingPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();

  const [expCategory, setExpCategory] = useState<ExpenseCategory>("other");
  const [expDesc, setExpDesc] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expDate, setExpDate] = useState(todayIso());

  const [revDesc, setRevDesc] = useState("");
  const [revAmount, setRevAmount] = useState("");
  const [revDate, setRevDate] = useState(todayIso());

  const { data: entries = [] } = useQuery({
    queryKey: ["accounting"],
    queryFn: async () => db().accounting.orderBy("date").reverse().toArray(),
  });

  const expenses = entries.filter(e => e.type === "expense");
  const revenues = entries.filter(e => e.type === "revenue");
  const adExpenses = expenses.filter(e => e.category === "advertising");

  const totalExpenses = expenses.reduce((a, e) => a + e.amount, 0);
  const totalAdvertising = adExpenses.reduce((a, e) => a + e.amount, 0);
  const totalRevenue = revenues.reduce((a, e) => a + e.amount, 0);
  const netProfit = totalRevenue - totalExpenses;
  const balance = totalExpenses - totalRevenue; // positive = loss

  async function addExpense() {
    const amount = parseFloat(expAmount);
    if (!expDesc.trim() || isNaN(amount) || amount <= 0) {
      toast.error(t("accounting.invalid_entry")); return;
    }
    await db().accounting.add({
      type: "expense",
      category: expCategory,
      description: expDesc.trim(),
      amount,
      date: new Date(expDate + "T00:00:00").getTime(),
      created_at: Date.now(),
      created_by: user!.username,
    });
    toast.success(t("accounting.expense_saved"));
    setExpDesc(""); setExpAmount(""); setExpDate(todayIso());
    qc.invalidateQueries({ queryKey: ["accounting"] });
  }

  async function addRevenue() {
    const amount = parseFloat(revAmount);
    if (!revDesc.trim() || isNaN(amount) || amount <= 0) {
      toast.error(t("accounting.invalid_entry")); return;
    }
    await db().accounting.add({
      type: "revenue",
      category: "revenue",
      description: revDesc.trim(),
      amount,
      date: new Date(revDate + "T00:00:00").getTime(),
      created_at: Date.now(),
      created_by: user!.username,
    });
    toast.success(t("accounting.revenue_saved"));
    setRevDesc(""); setRevAmount(""); setRevDate(todayIso());
    qc.invalidateQueries({ queryKey: ["accounting"] });
  }

  async function deleteEntry(id: number) {
    await db().accounting.delete(id);
    toast.success(t("accounting.deleted"));
    qc.invalidateQueries({ queryKey: ["accounting"] });
  }

  function categoryLabel(cat: string) {
    if (cat === "raw_materials") return t("accounting.raw_materials");
    if (cat === "advertising") return t("accounting.advertising");
    if (cat === "revenue") return t("accounting.revenues");
    return t("accounting.other");
  }

  function categoryBadge(cat: string) {
    if (cat === "advertising") return "destructive" as const;
    if (cat === "raw_materials") return "secondary" as const;
    return "outline" as const;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t("accounting.title")}</h1>

      {/* ── Summary cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <SummaryCard
          icon={<TrendingUp className="size-4 text-emerald-500" />}
          label={t("accounting.total_revenue")}
          value={money(totalRevenue)}
          valueClass="text-emerald-600 dark:text-emerald-400"
        />
        <SummaryCard
          icon={<TrendingDown className="size-4 text-red-500" />}
          label={t("accounting.total_expenses")}
          value={money(totalExpenses)}
          valueClass="text-red-600 dark:text-red-400"
        />
        <SummaryCard
          icon={<Megaphone className="size-4 text-orange-500" />}
          label={t("accounting.total_advertising")}
          value={money(totalAdvertising)}
          valueClass="text-orange-600 dark:text-orange-400"
        />
        <SummaryCard
          icon={<DollarSign className={`size-4 ${netProfit >= 0 ? "text-emerald-500" : "text-red-500"}`} />}
          label={t("accounting.net_profit")}
          value={money(netProfit)}
          valueClass={netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}
          subtitle={netProfit < 0 ? t("accounting.loss") : netProfit > 0 ? t("accounting.profit") : ""}
        />
        <SummaryCard
          icon={<Scale className={`size-4 ${balance <= 0 ? "text-emerald-500" : "text-red-500"}`} />}
          label={t("accounting.balance")}
          value={money(Math.abs(balance))}
          valueClass={balance <= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}
          subtitle={balance > 0 ? t("accounting.loss") : balance < 0 ? t("accounting.profit") : ""}
        />
      </div>

      {/* ── Tabs: Expenses / Revenues ── */}
      <Tabs defaultValue="expenses">
        <TabsList>
          <TabsTrigger value="expenses">
            {t("accounting.expenses")}
            {expenses.length > 0 && (
              <span className="ms-1.5 inline-flex items-center justify-center rounded-full bg-muted text-muted-foreground text-xs font-semibold w-5 h-5">
                {expenses.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="revenues">
            {t("accounting.revenues")}
            {revenues.length > 0 && (
              <span className="ms-1.5 inline-flex items-center justify-center rounded-full bg-muted text-muted-foreground text-xs font-semibold w-5 h-5">
                {revenues.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* ── Expenses tab ── */}
        <TabsContent value="expenses" className="space-y-4 mt-4">
          <Card>
            <CardHeader><CardTitle className="text-base">{t("accounting.add_expense")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("accounting.category")}</Label>
                  <Select value={expCategory} onValueChange={(v: any) => setExpCategory(v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="raw_materials">{t("accounting.raw_materials")}</SelectItem>
                      <SelectItem value="advertising">{t("accounting.advertising")}</SelectItem>
                      <SelectItem value="other">{t("accounting.other")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("accounting.description")}</Label>
                  <Input
                    value={expDesc}
                    onChange={e => setExpDesc(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addExpense()}
                    placeholder={t("accounting.description")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("accounting.amount")}</Label>
                  <Input
                    type="number" min={0} step="0.01"
                    value={expAmount}
                    onChange={e => setExpAmount(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addExpense()}
                    placeholder="0.00"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("accounting.date")}</Label>
                  <Input type="date" value={expDate} onChange={e => setExpDate(e.target.value)} />
                </div>
              </div>
              <Button onClick={addExpense}>{t("accounting.add_expense")}</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex flex-wrap items-center gap-3">
                <span>{t("accounting.expenses")}</span>
                <span className="text-red-500">{money(totalExpenses)}</span>
                {totalAdvertising > 0 && (
                  <span className="text-sm font-normal text-orange-500">
                    {t("accounting.advertising")}: {money(totalAdvertising)}
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <EntryTable
                entries={expenses}
                emptyText={t("accounting.no_entries")}
                onDelete={deleteEntry}
                categoryLabel={categoryLabel}
                categoryBadge={categoryBadge}
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Revenues tab ── */}
        <TabsContent value="revenues" className="space-y-4 mt-4">
          <Card>
            <CardHeader><CardTitle className="text-base">{t("accounting.add_revenue")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("accounting.description")}</Label>
                  <Input
                    value={revDesc}
                    onChange={e => setRevDesc(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addRevenue()}
                    placeholder={t("accounting.description")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("accounting.amount")}</Label>
                  <Input
                    type="number" min={0} step="0.01"
                    value={revAmount}
                    onChange={e => setRevAmount(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addRevenue()}
                    placeholder="0.00"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("accounting.date")}</Label>
                  <Input type="date" value={revDate} onChange={e => setRevDate(e.target.value)} />
                </div>
              </div>
              <Button onClick={addRevenue}>{t("accounting.add_revenue")}</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-3">
                <span>{t("accounting.revenues")}</span>
                <span className="text-emerald-500">{money(totalRevenue)}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <EntryTable
                entries={revenues}
                emptyText={t("accounting.no_entries")}
                onDelete={deleteEntry}
                categoryLabel={categoryLabel}
                categoryBadge={categoryBadge}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SummaryCard({
  icon, label, value, valueClass, subtitle,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  valueClass?: string;
  subtitle?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 mb-2">
          {icon}
          <span className="text-xs text-muted-foreground leading-tight">{label}</span>
        </div>
        <div className={`text-xl font-bold tabular-nums ${valueClass ?? ""}`}>{value}</div>
        {subtitle && (
          <div className="text-xs text-muted-foreground mt-0.5">{subtitle}</div>
        )}
      </CardContent>
    </Card>
  );
}

function EntryTable({
  entries, emptyText, onDelete, categoryLabel, categoryBadge,
}: {
  entries: AccountingEntry[];
  emptyText: string;
  onDelete: (id: number) => void;
  categoryLabel: (cat: string) => string;
  categoryBadge: (cat: string) => "default" | "secondary" | "destructive" | "outline";
}) {
  const { t } = useTranslation();

  if (!entries.length) {
    return <p className="text-center text-sm text-muted-foreground py-10">{emptyText}</p>;
  }

  return (
    <div className="max-h-[50vh] overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 sticky top-0 text-xs uppercase">
          <tr>
            <th className="px-3 py-2 text-start">{t("accounting.date")}</th>
            <th className="px-3 py-2 text-start">{t("accounting.description")}</th>
            <th className="px-3 py-2 text-start">{t("accounting.category")}</th>
            <th className="px-3 py-2 text-end">{t("accounting.amount")}</th>
            <th className="px-3 py-2 text-end">{t("common.actions")}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {entries.map(e => (
            <tr key={e.id} className="hover:bg-muted/30">
              <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">
                {fmtDate(e.date)}
              </td>
              <td className="px-3 py-2">{e.description}</td>
              <td className="px-3 py-2">
                <Badge variant={categoryBadge(e.category)}>
                  {categoryLabel(e.category)}
                </Badge>
              </td>
              <td className="px-3 py-2 text-end font-semibold tabular-nums">
                {money(e.amount)}
              </td>
              <td className="px-3 py-2 text-end">
                <Button
                  variant="ghost" size="icon"
                  className="size-7 text-destructive hover:text-destructive"
                  onClick={() => onDelete(e.id!)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
