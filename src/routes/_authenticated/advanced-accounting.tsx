import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { db } from "@/lib/db";
import { money, startOfMonth } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  TrendingUp, TrendingDown, ChevronDown, ChevronUp,
  FileDown, FileSpreadsheet,
} from "lucide-react";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import jsPDF from "jspdf";
import * as XLSX from "xlsx";

export const Route = createFileRoute("/_authenticated/advanced-accounting")({
  component: AdvancedAccountingPage,
});

// ─── Types ─────────────────────────────────────────────────────────────────────

type MetricStatus = "good" | "warning" | "danger" | "neutral" | "na";
type TrendDir = "up" | "down" | "neutral";

interface MetricDef {
  id: string;
  abbr: string;
  fullName: string;
  description: string;
  formula: string;
  businessInsight: string;
  recommendedRange: string;
  tooltip: string;
  value: number | null;
  displayValue: string;
  trend: TrendDir | null;
  trendLabel: string;
  status: MetricStatus;
  statusLabel: string;
  actions: string[];
}

// ─── Format helpers ─────────────────────────────────────────────────────────────

function pct(n: number, digits = 2) { return `${n.toFixed(digits)}%`; }
function xRatio(n: number) { return `${n.toFixed(2)}x`; }
const m = money;

// ─── Date helpers ──────────────────────────────────────────────────────────────

function startOfYear() {
  const d = new Date(); d.setMonth(0, 1); d.setHours(0, 0, 0, 0); return d.getTime();
}
function startOfLastMonthTs() {
  const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0);
  d.setMonth(d.getMonth() - 1); return d.getTime();
}
function startOfLastYearTs() {
  const d = new Date(); d.setMonth(0, 1); d.setHours(0, 0, 0, 0);
  d.setFullYear(d.getFullYear() - 1); return d.getTime();
}

// ─── Data fetching + computation ───────────────────────────────────────────────

async function fetchMetricsData() {
  const d = db();
  const [sales, purchases, customers, accountingEntries] = await Promise.all([
    d.sales.toArray(),
    d.purchases.toArray(),
    d.customers.toArray(),
    d.accounting.toArray(),
  ]);

  const now = Date.now();
  const msDay = 86_400_000;
  const thisMonth = startOfMonth();
  const lastMonth = startOfLastMonthTs();
  const thisYear = startOfYear();
  const lastYear = startOfLastYearTs();

  // ── Revenue ──
  const salesRevenue = sales.reduce((a, s) => a + s.total, 0);
  const manualRevenue = accountingEntries.filter(e => e.type === "revenue").reduce((a, e) => a + e.amount, 0);
  const totalRevenue = salesRevenue + manualRevenue;

  const thisMonthRev = sales.filter(s => s.created_at >= thisMonth).reduce((a, s) => a + s.total, 0);
  const lastMonthRev = sales.filter(s => s.created_at >= lastMonth && s.created_at < thisMonth).reduce((a, s) => a + s.total, 0);
  const thisYearRev = sales.filter(s => s.created_at >= thisYear).reduce((a, s) => a + s.total, 0);
  const lastYearRev = sales.filter(s => s.created_at >= lastYear && s.created_at < thisYear).reduce((a, s) => a + s.total, 0);

  // ── COGS ──
  const cogs = sales.reduce((a, s) => a + s.items.reduce((b, it) => b + (it.cost ?? 0) * it.qty, 0), 0);
  const actualDelivery = sales.reduce((a, s) => a + (s.actual_delivery_cost ?? 0), 0);

  // ── Operating Expenses ──
  const expenseEntries = accountingEntries.filter(e => e.type === "expense");
  const totalOpEx = expenseEntries.reduce((a, e) => a + e.amount, 0) + actualDelivery;
  const advertisingEx = expenseEntries.filter(e => e.category === "advertising").reduce((a, e) => a + e.amount, 0);

  // ── Profitability ──
  const grossProfit = totalRevenue - cogs;
  const grossMarginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;
  const netProfit = grossProfit - totalOpEx;
  const netMarginPct = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

  // ── Investment & ROI ──
  const totalPurchases = purchases.reduce((a, p) => a + p.total, 0);
  const totalInvestment = totalPurchases + totalOpEx;
  const roi = totalInvestment > 0 ? (netProfit / totalInvestment) * 100 : null;
  const bep = grossMarginPct > 0 ? totalOpEx / (grossMarginPct / 100) : null;

  // ── Recurring revenue ──
  const mrr = thisMonthRev;
  const arr = mrr * 12;
  const yoyGrowth = lastYearRev > 0 ? ((thisYearRev - lastYearRev) / lastYearRev) * 100 : null;
  const momGrowth = lastMonthRev > 0 ? ((thisMonthRev - lastMonthRev) / lastMonthRev) * 100 : null;

  // ── Customer metrics ──
  const totalCustomers = customers.length;
  const buyingSet = new Set(sales.filter(s => s.customer_id).map(s => s.customer_id!));
  const recentSet = new Set(sales.filter(s => s.customer_id && s.created_at >= now - 90 * msDay).map(s => s.customer_id!));
  const churnedCount = [...buyingSet].filter(id => !recentSet.has(id)).length;
  const churnRate = buyingSet.size > 0 ? (churnedCount / buyingSet.size) * 100 : 0;
  const retentionRate = 100 - churnRate;
  const avgRevPerCustomer = buyingSet.size > 0 ? salesRevenue / buyingSet.size : 0;
  const cac = totalCustomers > 0 && advertisingEx > 0 ? advertisingEx / totalCustomers : null;
  const ltv = churnRate > 0.5
    ? avgRevPerCustomer / (churnRate / 100)
    : (avgRevPerCustomer > 0 ? avgRevPerCustomer * 24 : null);
  const ltvCacRatio = cac && cac > 0 && ltv !== null ? ltv / cac : null;

  // ── Burn Rate & Runway ──
  const threeMonthsAgo = new Date();
  threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  threeMonthsAgo.setDate(1);
  threeMonthsAgo.setHours(0, 0, 0, 0);
  const recentOpEx = expenseEntries.filter(e => e.date >= threeMonthsAgo.getTime()).reduce((a, e) => a + e.amount, 0);
  const burnRate = recentOpEx / 3;
  const runway = burnRate > 0 && netProfit > 0 ? netProfit / burnRate : null;

  // ── Valuation & Equity ──
  const equity = totalRevenue - totalInvestment;
  const companyValuation = totalRevenue > 0 ? totalRevenue * 2 : null;
  const exitValue = companyValuation ? companyValuation * 3 : null;

  return {
    totalRevenue, salesRevenue, manualRevenue, cogs, grossProfit, grossMarginPct,
    netProfit, netMarginPct, ebitda: netProfit,
    roi, bep, totalOpEx, totalInvestment, totalPurchases,
    mrr, arr, yoyGrowth, momGrowth,
    thisMonthRev, lastMonthRev, thisYearRev, lastYearRev,
    totalCustomers, cac, ltv, ltvCacRatio, churnRate, retentionRate,
    avgRevPerCustomer, advertisingEx, buyingCount: buyingSet.size,
    burnRate, runway, equity, companyValuation, exitValue,
  };
}

type MetricsData = Awaited<ReturnType<typeof fetchMetricsData>>;

// ─── Financial Health Score ────────────────────────────────────────────────────

function calcHealthScore(d: MetricsData): number {
  let score = 0;
  if (d.grossMarginPct >= 40) score += 20;
  else if (d.grossMarginPct >= 20) score += 10;
  if (d.netMarginPct >= 10) score += 20;
  else if (d.netMarginPct >= 0) score += 10;
  if (d.momGrowth !== null && d.momGrowth > 0) score += 15;
  if (d.ltvCacRatio !== null && d.ltvCacRatio >= 3) score += 15;
  else if (d.ltvCacRatio !== null && d.ltvCacRatio >= 1) score += 8;
  if (d.churnRate < 5) score += 15;
  else if (d.churnRate < 15) score += 8;
  if (d.roi !== null && d.roi >= 15) score += 15;
  else if (d.roi !== null && d.roi >= 5) score += 8;
  return score;
}

// ─── Metric definitions ────────────────────────────────────────────────────────

type MetricGroups = {
  financial: MetricDef[];
  growth: MetricDef[];
  customer: MetricDef[];
  investment: MetricDef[];
  management: MetricDef[];
};

function gTrend(g: number | null): TrendDir | null {
  if (g === null) return null;
  return g > 0 ? "up" : g < 0 ? "down" : "neutral";
}
function gStatus(g: number | null, hi = 10, lo = 0): MetricStatus {
  if (g === null) return "na";
  if (g >= hi) return "good";
  if (g >= lo) return "warning";
  return "danger";
}

function buildMetrics(d: MetricsData): MetricGroups {
  return {
    // ══════════════════════════════════════════════════════════════════════
    // FINANCIAL
    // ══════════════════════════════════════════════════════════════════════
    financial: [
      {
        id: "revenue",
        abbr: "REV",
        fullName: "Revenue",
        description: "Total income generated from all sales transactions plus manually recorded revenues. This is the top-line figure of your income statement and the starting point for all profitability calculations.",
        formula: "Σ(All Sales Totals) + Σ(Manual Revenue Entries)",
        businessInsight: "Revenue is the lifeblood of the business. Consistent growth in revenue indicates healthy demand, effective sales operations, and strong market positioning.",
        recommendedRange: "Should show a consistent upward trend. Target 5–10% month-over-month growth for a healthy business.",
        tooltip: "All-time total revenue from sales and manual entries",
        value: d.totalRevenue,
        displayValue: m(d.totalRevenue),
        trend: d.totalRevenue > 0 ? "up" : "neutral",
        trendLabel: d.salesRevenue !== d.totalRevenue ? `Sales: ${m(d.salesRevenue)} | Manual: ${m(d.manualRevenue)}` : "",
        status: d.totalRevenue > 0 ? "good" : "na",
        statusLabel: d.totalRevenue > 0 ? "Active" : "No Data",
        actions: [
          "Review top-selling products and replicate their success across the catalog.",
          "Expand into new customer segments or geographic markets.",
          "Implement upselling and cross-selling strategies at point of sale.",
        ],
      },
      {
        id: "cogs",
        abbr: "COGS",
        fullName: "Cost of Goods Sold",
        description: "The direct costs attributable to producing the goods sold. Calculated from the cost price frozen at the time of each sale, ensuring accuracy regardless of subsequent price changes.",
        formula: "Σ(Item Cost per Pack × Quantity Sold across all invoices)",
        businessInsight: "Lower COGS relative to revenue means higher gross profit. Effectively managing COGS is one of the most direct levers for improving profitability.",
        recommendedRange: "Should be less than 60% of Revenue to maintain a Gross Margin above 40%.",
        tooltip: "Total direct production costs of all goods sold",
        value: d.cogs,
        displayValue: m(d.cogs),
        trend: null,
        trendLabel: d.totalRevenue > 0 ? `${pct(d.totalRevenue > 0 ? (d.cogs / d.totalRevenue) * 100 : 0)} of revenue` : "",
        status: d.totalRevenue > 0 ? (d.cogs / d.totalRevenue < 0.6 ? "good" : "warning") : "na",
        statusLabel: d.totalRevenue > 0 ? (d.cogs / d.totalRevenue < 0.6 ? "Under Control" : "High COGS") : "No Data",
        actions: [
          "Negotiate better pricing agreements with suppliers.",
          "Optimize inventory purchasing volumes to qualify for bulk discounts.",
          "Eliminate slow-moving SKUs with high cost-to-price ratios.",
        ],
      },
      {
        id: "gm",
        abbr: "GM",
        fullName: "Gross Margin",
        description: "The percentage of revenue retained after subtracting the direct cost of goods sold. Reflects your pricing power and production efficiency before accounting for operating expenses.",
        formula: "((Revenue − COGS) / Revenue) × 100",
        businessInsight: "Gross Margin is the fundamental measure of product profitability. Higher margins provide more capacity to absorb operating costs and still generate net profit.",
        recommendedRange: "Above 40% is generally excellent. 20–40% is acceptable. Below 20% indicates serious pricing or cost pressure.",
        tooltip: "Percentage of revenue remaining after direct production costs",
        value: d.grossMarginPct,
        displayValue: pct(d.grossMarginPct),
        trend: d.grossMarginPct >= 30 ? "up" : d.grossMarginPct >= 15 ? "neutral" : "down",
        trendLabel: `Gross Profit: ${m(d.grossProfit)}`,
        status: d.grossMarginPct >= 40 ? "good" : d.grossMarginPct >= 20 ? "warning" : d.grossMarginPct > 0 ? "danger" : "na",
        statusLabel: d.grossMarginPct >= 40 ? "Excellent" : d.grossMarginPct >= 20 ? "Acceptable" : d.grossMarginPct > 0 ? "Low" : "No Data",
        actions: [
          "Increase product prices if the market allows — even a 2% increase significantly impacts margin.",
          "Renegotiate supplier costs or switch to lower-cost alternatives.",
          "Discontinue consistently low-margin product lines.",
        ],
      },
      {
        id: "nm",
        abbr: "NM",
        fullName: "Net Margin",
        description: "The percentage of revenue that remains as net profit after all expenses — including operating costs, delivery costs, and overheads — are deducted. The truest measure of overall profitability.",
        formula: "(Net Profit / Revenue) × 100",
        businessInsight: "Net Margin answers the critical question: for every dollar earned, how much is actually kept as profit? A growing net margin means the business is becoming more efficient and profitable.",
        recommendedRange: "Above 15% is excellent. Above 5% is acceptable. Below 0% means the business is losing money overall.",
        tooltip: "Percentage of total revenue that becomes final net profit",
        value: d.netMarginPct,
        displayValue: pct(d.netMarginPct),
        trend: gTrend(d.netMarginPct),
        trendLabel: `Net Profit: ${m(d.netProfit)}`,
        status: d.netMarginPct >= 15 ? "good" : d.netMarginPct >= 5 ? "warning" : d.netMarginPct >= 0 ? "danger" : "danger",
        statusLabel: d.netMarginPct >= 15 ? "Excellent" : d.netMarginPct >= 5 ? "Acceptable" : d.netMarginPct >= 0 ? "Very Low" : "Loss",
        actions: [
          "Audit all operating expense categories and eliminate or reduce non-essential spending.",
          "Improve gross margin first — every point of GM improvement flows directly to NM.",
          "Identify your highest-margin products and shift sales mix toward them.",
        ],
      },
      {
        id: "profit",
        abbr: "NET",
        fullName: "Net Profit",
        description: "The actual monetary profit earned after all costs and expenses are subtracted from total revenue. This is the bottom line — the real financial result of all business activity.",
        formula: "Revenue − COGS − Total Operating Expenses",
        businessInsight: "Positive and growing net profit is the primary sign of a financially healthy business. It funds reinvestment, debt repayment, and returns to owners.",
        recommendedRange: "Should be consistently positive. Aim to reinvest 20–30% of net profit into growth.",
        tooltip: "Bottom-line profit after all revenue and expense deductions",
        value: d.netProfit,
        displayValue: m(d.netProfit),
        trend: d.netProfit > 0 ? "up" : d.netProfit < 0 ? "down" : "neutral",
        trendLabel: d.totalOpEx > 0 ? `OpEx: ${m(d.totalOpEx)} | COGS: ${m(d.cogs)}` : "",
        status: d.netProfit > 0 ? "good" : d.netProfit === 0 ? "neutral" : "danger",
        statusLabel: d.netProfit > 0 ? "Profitable" : d.netProfit === 0 ? "Break Even" : "Net Loss",
        actions: [
          "If in loss: conduct an immediate expense audit and identify cuts totaling at least the loss amount.",
          "If profitable: set a net profit target 10–20% higher for next period.",
          "Track monthly profit trend — three consecutive declining months is an early warning signal.",
        ],
      },
      {
        id: "ebitda",
        abbr: "EBITDA",
        fullName: "Earnings Before Interest, Taxes, Depreciation & Amortization",
        description: "A measure of core operational profitability that removes the effects of financing, accounting, and tax decisions. Widely used for business valuation and cross-company comparison.",
        formula: "Net Profit + Interest + Taxes + Depreciation + Amortization\n(Note: Simplified here as ≈ Net Profit — no D&A data tracked separately in this system)",
        businessInsight: "EBITDA strips away non-cash and financing items to reveal the true operational earning power of the business. Investors and acquirers frequently value businesses as a multiple of EBITDA.",
        recommendedRange: "Positive EBITDA is essential. An EBITDA margin (EBITDA/Revenue) above 15% is strong.",
        tooltip: "Core operational profit before non-cash and financing costs",
        value: d.ebitda,
        displayValue: m(d.ebitda),
        trend: d.ebitda > 0 ? "up" : d.ebitda < 0 ? "down" : "neutral",
        trendLabel: d.totalRevenue > 0 ? `EBITDA Margin: ${pct(d.totalRevenue > 0 ? (d.ebitda / d.totalRevenue) * 100 : 0)}` : "",
        status: d.ebitda > 0 ? "good" : d.ebitda === 0 ? "neutral" : "danger",
        statusLabel: d.ebitda > 0 ? "Positive" : d.ebitda === 0 ? "Break Even" : "Negative",
        actions: [
          "Reduce operational overhead to grow EBITDA even when revenue is flat.",
          "Use EBITDA margin to compare your profitability across different time periods.",
          "A sustained EBITDA of 15–20%+ makes the business attractive for acquisition.",
        ],
      },
      {
        id: "roi",
        abbr: "ROI",
        fullName: "Return on Investment",
        description: "Measures the financial return generated relative to the total investment made — including all purchases of goods and all operating expenses. The core test of whether the business is deploying capital efficiently.",
        formula: "(Net Profit / Total Investment) × 100\nTotal Investment = Total Purchases + Total Operating Expenses",
        businessInsight: "A high ROI confirms the business is generating strong returns on every unit of capital deployed. Essential for justifying investment decisions and comparing alternatives.",
        recommendedRange: "Above 15% is considered healthy for most businesses. Below 5% suggests capital is not being deployed efficiently.",
        tooltip: "Profit generated as a percentage of total capital invested",
        value: d.roi,
        displayValue: d.roi !== null ? pct(d.roi) : "N/A",
        trend: d.roi !== null ? gTrend(d.roi) : null,
        trendLabel: d.roi !== null ? `On ${m(d.totalInvestment)} total investment` : "No investment data",
        status: d.roi === null ? "na" : d.roi >= 15 ? "good" : d.roi >= 5 ? "warning" : "danger",
        statusLabel: d.roi === null ? "No Data" : d.roi >= 15 ? "Excellent" : d.roi >= 5 ? "Acceptable" : "Poor ROI",
        actions: [
          "Identify the lowest-return investments and redirect that capital.",
          "Reduce operating expenses to improve ROI without changing revenue.",
          "Focus new investment on product categories with the highest gross margins.",
        ],
      },
      {
        id: "pnl",
        abbr: "P&L",
        fullName: "Profit & Loss Statement",
        description: "A comprehensive summary of all revenues and costs over the lifetime of recorded data. Shows the overall financial result of business operations in a single view.",
        formula: "Revenue − COGS − Operating Expenses = Net Profit (Positive) or Net Loss (Negative)",
        businessInsight: "The P&L is the most important financial statement for day-to-day management. It tells you whether the business is making money, and how efficiently it converts revenue into profit.",
        recommendedRange: "Should reflect increasing profit over time. Any prolonged loss period requires immediate structural review.",
        tooltip: "Complete income statement: all revenue vs all costs",
        value: d.netProfit,
        displayValue: `${d.netProfit >= 0 ? "Profit" : "Loss"}: ${m(Math.abs(d.netProfit))}`,
        trend: d.netProfit > 0 ? "up" : d.netProfit < 0 ? "down" : "neutral",
        trendLabel: `Revenue ${m(d.totalRevenue)}  |  Total Costs ${m(d.cogs + d.totalOpEx)}`,
        status: d.netProfit > 0 ? "good" : d.netProfit === 0 ? "neutral" : "danger",
        statusLabel: d.netProfit > 0 ? "Net Profit" : d.netProfit === 0 ? "Break Even" : "Net Loss",
        actions: [
          "Review P&L monthly — compare against the same period in prior years.",
          "Target the single largest expense line for a 10% cost reduction initiative.",
          "Work backwards from your desired net profit to set revenue and expense targets.",
        ],
      },
      {
        id: "bep",
        abbr: "BEP",
        fullName: "Break-Even Point",
        description: "The revenue level at which total costs exactly equal total revenues — the business neither profits nor loses. Below this level the business operates at a loss; above it, every additional sale generates profit.",
        formula: "Fixed / Operating Costs ÷ Gross Margin %",
        businessInsight: "Knowing your BEP is fundamental to financial planning. It defines the minimum revenue required to survive and sets the baseline for all growth targets.",
        recommendedRange: "Current all-time revenue should exceed BEP. Ideally revenue is 1.5–2× the BEP to provide a comfortable safety margin.",
        tooltip: "Minimum revenue required to cover all costs — zero profit, zero loss",
        value: d.bep,
        displayValue: d.bep !== null ? m(d.bep) : "N/A",
        trend: d.bep !== null ? (d.totalRevenue > d.bep ? "up" : "down") : null,
        trendLabel: d.bep !== null
          ? (d.totalRevenue >= d.bep
            ? `Above BEP by ${m(d.totalRevenue - d.bep)}`
            : `Below BEP by ${m(d.bep - d.totalRevenue)}`)
          : "Insufficient data",
        status: d.bep === null ? "na" : d.totalRevenue >= d.bep * 1.5 ? "good" : d.totalRevenue >= d.bep ? "warning" : "danger",
        statusLabel: d.bep === null ? "No Data" : d.totalRevenue >= d.bep * 1.5 ? "Well Above" : d.totalRevenue >= d.bep ? "Just Above" : "Below BEP",
        actions: [
          "Reduce fixed/operating costs to lower the BEP and increase safety margin.",
          "Track monthly revenue against monthly BEP to monitor risk exposure.",
          "If below BEP: launch a targeted sales campaign to reach break-even immediately.",
        ],
      },
      {
        id: "npv",
        abbr: "NPV",
        fullName: "Net Present Value",
        description: "The present value of expected future cash flows, discounted at a required rate of return, minus the initial investment. Answers whether a project or investment creates or destroys value in today's money.",
        formula: "Σ [Cash Flow_t ÷ (1 + r)^t] − Initial Investment\nWhere r = discount rate, t = time period",
        businessInsight: "NPV is the gold standard for investment decision-making. A positive NPV means the investment generates more value than it costs in present-value terms.",
        recommendedRange: "Any positive NPV justifies an investment. The higher the NPV, the more value the investment creates.",
        tooltip: "Requires future cash flow projections and a defined discount rate — not calculable from current records alone",
        value: null,
        displayValue: "Requires Configuration",
        trend: null,
        trendLabel: "Needs: discount rate + projected future cash flows",
        status: "na",
        statusLabel: "Manual Input Required",
        actions: [
          "Define a discount rate — typically your cost of capital or minimum required return (e.g., 10–15%).",
          "Project monthly revenues and expenses for the next 12–36 months.",
          "Use a financial spreadsheet to calculate NPV from those projections.",
        ],
      },
    ],

    // ══════════════════════════════════════════════════════════════════════
    // GROWTH
    // ══════════════════════════════════════════════════════════════════════
    growth: [
      {
        id: "mrr",
        abbr: "MRR",
        fullName: "Monthly Recurring Revenue",
        description: "The total revenue generated during the current calendar month from sales. Provides a real-time snapshot of current business momentum.",
        formula: "Σ(Sales totals recorded in the current calendar month)",
        businessInsight: "MRR is the pulse of the business. A consistently growing MRR indicates healthy momentum. Use it to set monthly targets and forecast annual performance.",
        recommendedRange: "Should grow 5–10% month-over-month for a healthy trajectory.",
        tooltip: "This calendar month's total sales revenue",
        value: d.mrr,
        displayValue: m(d.mrr),
        trend: d.momGrowth !== null ? gTrend(d.momGrowth) : (d.mrr > 0 ? "up" : "neutral"),
        trendLabel: d.lastMonthRev > 0 ? `vs ${m(d.lastMonthRev)} last month` : "No prior month data",
        status: d.mrr > 0 ? "good" : "na",
        statusLabel: d.mrr > 0 ? "Active" : "No Sales This Month",
        actions: [
          "Run a promotion in the final week of the month to boost MRR.",
          "Identify your top 5 customers and ensure they receive excellent service.",
          "Set a MRR target 10% higher than this month for the next period.",
        ],
      },
      {
        id: "arr",
        abbr: "ARR",
        fullName: "Annual Recurring Revenue",
        description: "An annualized projection of revenue based on the current month's performance. Calculated as MRR × 12 to represent the expected annual run rate.",
        formula: "MRR × 12",
        businessInsight: "ARR provides a forward-looking view of annual revenue potential. It is a primary metric used by investors, boards, and management for planning and valuation.",
        recommendedRange: "Should meet or exceed your annual revenue target. Compare ARR trend to identify acceleration or deceleration.",
        tooltip: "Annualized revenue projection based on this month's performance",
        value: d.arr,
        displayValue: m(d.arr),
        trend: d.momGrowth !== null ? gTrend(d.momGrowth) : null,
        trendLabel: "",
        status: d.arr > 0 ? "good" : "na",
        statusLabel: d.arr > 0 ? "Projected" : "No Data",
        actions: [
          "Use ARR as the baseline for annual revenue planning.",
          "If ARR is lower than last year's actual revenue, investigate declining months.",
          "Present ARR to investors and partners as a key business health indicator.",
        ],
      },
      {
        id: "yoy",
        abbr: "YoY",
        fullName: "Year-over-Year Growth",
        description: "The percentage change in revenue comparing this year-to-date performance against the equivalent period last year. Eliminates seasonal variation to reveal true underlying growth.",
        formula: "((This Year Revenue − Last Year Revenue) / Last Year Revenue) × 100",
        businessInsight: "YoY growth is the definitive measure of business progress. Strong YoY growth demonstrates that the business is expanding, improving, and building momentum over time.",
        recommendedRange: "Above 20% is excellent. Above 10% is healthy. 0–10% is modest. Negative YoY growth is a serious warning sign.",
        tooltip: "Revenue growth versus the same period last year",
        value: d.yoyGrowth,
        displayValue: d.yoyGrowth !== null ? pct(d.yoyGrowth) : "N/A",
        trend: gTrend(d.yoyGrowth),
        trendLabel: d.yoyGrowth !== null
          ? `This year: ${m(d.thisYearRev)} | Last year: ${m(d.lastYearRev)}`
          : "Insufficient historical data (need 1+ year of records)",
        status: gStatus(d.yoyGrowth, 20, 0),
        statusLabel: d.yoyGrowth === null ? "Insufficient Data" : d.yoyGrowth >= 20 ? "Excellent" : d.yoyGrowth >= 10 ? "Healthy" : d.yoyGrowth >= 0 ? "Slow" : "Declining",
        actions: [
          "Identify which months last year had the highest revenue and plan promotions to match or exceed them.",
          "If declining YoY: investigate product, pricing, and market changes since last year.",
          "Set a formal YoY growth target and review progress quarterly.",
        ],
      },
      {
        id: "mom",
        abbr: "MoM",
        fullName: "Month-over-Month Growth",
        description: "The percentage change in revenue comparing the current month to the immediately prior month. Provides the most real-time feedback on business trajectory.",
        formula: "((This Month Revenue − Last Month Revenue) / Last Month Revenue) × 100",
        businessInsight: "MoM growth is the earliest indicator of business direction changes. Consistent positive MoM growth compounds rapidly — 5% MoM equals approximately 80% annual growth.",
        recommendedRange: "Above 5% is strong. Flat (0%) is acceptable short-term. Negative MoM for 2+ consecutive months requires investigation.",
        tooltip: "Revenue change compared to the previous month",
        value: d.momGrowth,
        displayValue: d.momGrowth !== null ? pct(d.momGrowth) : "N/A",
        trend: gTrend(d.momGrowth),
        trendLabel: d.momGrowth !== null
          ? `This month: ${m(d.thisMonthRev)} | Last month: ${m(d.lastMonthRev)}`
          : "Insufficient data (need 2+ months of sales)",
        status: d.momGrowth === null ? "na" : d.momGrowth >= 5 ? "good" : d.momGrowth >= 0 ? "warning" : "danger",
        statusLabel: d.momGrowth === null ? "No Data" : d.momGrowth >= 5 ? "Strong Growth" : d.momGrowth >= 0 ? "Flat" : "Declining",
        actions: [
          "If negative: review what changed (fewer customers, lower prices, seasonality).",
          "Double down on the top 3 revenue-generating activities from the best recent month.",
          "Launch a limited-time promotion to recover negative MoM months quickly.",
        ],
      },
    ],

    // ══════════════════════════════════════════════════════════════════════
    // CUSTOMER
    // ══════════════════════════════════════════════════════════════════════
    customer: [
      {
        id: "cac",
        abbr: "CAC",
        fullName: "Customer Acquisition Cost",
        description: "The total advertising and marketing spend divided by the total number of customers. Represents the average cost of bringing one customer into the business.",
        formula: "Total Advertising Expenses / Total Number of Customers",
        businessInsight: "CAC must always be measured against LTV. The business model is only healthy if LTV is significantly higher than CAC — typically 3× or more.",
        recommendedRange: "LTV should be at least 3× the CAC. Optimal CAC depends on your industry, average order value, and customer frequency.",
        tooltip: "Average cost per customer based on advertising spend",
        value: d.cac,
        displayValue: d.cac !== null ? m(d.cac) : "N/A",
        trend: null,
        trendLabel: d.cac !== null
          ? `${m(d.advertisingEx)} ad spend ÷ ${d.totalCustomers} customers`
          : "Record advertising expenses in the Accounting module to calculate",
        status: d.cac === null ? "na" : "neutral",
        statusLabel: d.cac === null ? "No Ad Data" : "Calculated",
        actions: [
          "Track CAC separately for each marketing channel to identify the most efficient.",
          "Add all advertising expenses in the Accounting module for accurate CAC.",
          "Compare CAC against LTV monthly — the ratio should improve over time.",
        ],
      },
      {
        id: "ltv",
        abbr: "LTV",
        fullName: "Customer Lifetime Value",
        description: "The estimated total revenue a business expects to earn from a single customer throughout the entire duration of their relationship. A key indicator of customer quality and business sustainability.",
        formula: "Average Revenue per Customer ÷ Churn Rate\n(or Avg Revenue × 24 months when churn rate < 0.5%)",
        businessInsight: "High LTV means customers are loyal, purchase frequently, and spend more over time. Increasing LTV is typically more cost-effective than acquiring new customers.",
        recommendedRange: "LTV should be at least 3× CAC. Higher LTV means each customer relationship is more valuable.",
        tooltip: "Estimated total revenue from a single customer relationship",
        value: d.ltv,
        displayValue: d.ltv !== null ? m(d.ltv) : "N/A",
        trend: null,
        trendLabel: d.ltv !== null
          ? `Based on ${m(d.avgRevPerCustomer)} avg revenue per customer`
          : "Requires customer purchase history",
        status: d.ltv === null ? "na" : "neutral",
        statusLabel: d.ltv === null ? "No Data" : "Estimated",
        actions: [
          "Implement a customer loyalty program to increase purchase frequency.",
          "Offer repeat-order incentives and bundle deals to increase average order value.",
          "Personalize follow-up communications to bring customers back.",
        ],
      },
      {
        id: "ltvcac",
        abbr: "LTV:CAC",
        fullName: "LTV to CAC Ratio",
        description: "The relationship between Customer Lifetime Value and Customer Acquisition Cost. One of the most powerful indicators of business model health and scalability.",
        formula: "Customer Lifetime Value / Customer Acquisition Cost",
        businessInsight: "This ratio determines whether the business model is fundamentally viable. A ratio above 3 means every dollar spent on acquisition returns 3 or more over the customer's lifetime.",
        recommendedRange: "≥ 3:1 is the standard benchmark for a healthy business. ≥ 5:1 is excellent. < 1:1 means you are losing money on every customer acquired.",
        tooltip: "How many times LTV exceeds the cost of acquiring a customer",
        value: d.ltvCacRatio,
        displayValue: d.ltvCacRatio !== null ? xRatio(d.ltvCacRatio) : "N/A",
        trend: d.ltvCacRatio !== null ? (d.ltvCacRatio >= 3 ? "up" : d.ltvCacRatio >= 1 ? "neutral" : "down") : null,
        trendLabel: "",
        status: d.ltvCacRatio === null ? "na" : d.ltvCacRatio >= 3 ? "good" : d.ltvCacRatio >= 1 ? "warning" : "danger",
        statusLabel: d.ltvCacRatio === null ? "No Data" : d.ltvCacRatio >= 3 ? "Excellent" : d.ltvCacRatio >= 1 ? "Acceptable" : "Negative ROI",
        actions: [
          "If ratio < 1: pause paid advertising immediately until LTV improves.",
          "Increase LTV through loyalty programs, subscriptions, or premium tiers.",
          "Reduce CAC by identifying and scaling the most efficient acquisition channels.",
        ],
      },
      {
        id: "churn",
        abbr: "CHURN",
        fullName: "Churn Rate",
        description: "The percentage of buying customers who have not made a purchase in the last 90 days. Measures customer loss and indicates how well the business retains its customer base.",
        formula: "(Customers with no purchase in last 90 days / Total Buying Customers) × 100",
        businessInsight: "High churn forces constant expensive new customer acquisition just to maintain revenue. Reducing churn is almost always more cost-effective than acquiring replacement customers.",
        recommendedRange: "Below 5% is excellent. Below 15% is manageable. Above 25% is a critical retention failure.",
        tooltip: "Percentage of buying customers inactive for 90+ days",
        value: d.churnRate,
        displayValue: pct(d.churnRate),
        trend: d.churnRate < 5 ? "up" : d.churnRate < 15 ? "neutral" : "down",
        trendLabel: `Based on ${d.buyingCount} total customers with purchase history`,
        status: d.churnRate < 5 ? "good" : d.churnRate < 15 ? "warning" : "danger",
        statusLabel: d.churnRate < 5 ? "Excellent" : d.churnRate < 15 ? "Moderate" : "High Churn",
        actions: [
          "Launch a win-back campaign targeting customers inactive for 60–90 days.",
          "Implement automated follow-up messages 30 days after each purchase.",
          "Survey churned customers to understand the root cause of inactivity.",
        ],
      },
      {
        id: "retention",
        abbr: "RR",
        fullName: "Customer Retention Rate",
        description: "The percentage of buying customers who made at least one purchase in the last 90 days. Directly measures how effectively the business keeps its existing customer base engaged.",
        formula: "100% − Churn Rate",
        businessInsight: "High retention is one of the strongest signals of customer satisfaction, product quality, and brand loyalty. Retained customers generate revenue without additional acquisition cost.",
        recommendedRange: "Above 95% is excellent. 85–95% is healthy. Below 75% indicates a serious satisfaction or competitive problem.",
        tooltip: "Percentage of buying customers who remain actively purchasing",
        value: d.retentionRate,
        displayValue: pct(d.retentionRate),
        trend: d.retentionRate > 90 ? "up" : d.retentionRate > 80 ? "neutral" : "down",
        trendLabel: "",
        status: d.retentionRate > 95 ? "good" : d.retentionRate > 85 ? "warning" : "danger",
        statusLabel: d.retentionRate > 95 ? "Excellent" : d.retentionRate > 85 ? "Good" : "Needs Improvement",
        actions: [
          "Create a tiered loyalty rewards program to incentivize repeat purchases.",
          "Send personalized product recommendations based on purchase history.",
          "Introduce a subscription or standing-order option for regular customers.",
        ],
      },
    ],

    // ══════════════════════════════════════════════════════════════════════
    // INVESTMENT
    // ══════════════════════════════════════════════════════════════════════
    investment: [
      {
        id: "equity",
        abbr: "EQ",
        fullName: "Equity",
        description: "A simplified estimate of owner's equity, calculated as the difference between all revenue earned and all capital invested in the business (purchases + operating expenses).",
        formula: "Total Revenue − (Total Purchases + Total Operating Expenses)",
        businessInsight: "Positive and growing equity indicates the business is creating value over time. It represents the net worth of the business attributable to its owners.",
        recommendedRange: "Should be positive and growing. Negative equity requires restructuring of costs or revenue strategy.",
        tooltip: "Estimated owner's equity: all revenue minus all investment",
        value: d.equity,
        displayValue: m(d.equity),
        trend: d.equity > 0 ? "up" : d.equity < 0 ? "down" : "neutral",
        trendLabel: `Revenue ${m(d.totalRevenue)} − Investment ${m(d.totalInvestment)}`,
        status: d.equity > 0 ? "good" : d.equity === 0 ? "neutral" : "danger",
        statusLabel: d.equity > 0 ? "Positive Equity" : d.equity === 0 ? "Break Even" : "Negative Equity",
        actions: [
          "Reinvest a defined percentage of profits to grow equity consistently.",
          "Reduce unnecessary operating expenses to protect equity.",
          "Monitor equity monthly — sustained negative equity is a solvency risk.",
        ],
      },
      {
        id: "valuation",
        abbr: "VAL",
        fullName: "Company Valuation",
        description: "A simplified estimate of the company's market value using a 2× revenue multiple. This is a reference estimate only — actual valuations involve detailed financial modeling and market comparisons.",
        formula: "Total Revenue × 2 (Revenue Multiple Estimate)\nNote: Actual multiples range from 1–10× depending on growth rate and profitability",
        businessInsight: "Understanding company valuation helps with exit planning, fundraising conversations, and measuring long-term value creation. Improving revenue and margins directly increases valuation.",
        recommendedRange: "1–3× revenue for stable businesses. 3–10× for high-growth businesses. Higher EBITDA margins command higher multiples.",
        tooltip: "Rough company value estimate based on 2× revenue multiple",
        value: d.companyValuation,
        displayValue: d.companyValuation !== null ? m(d.companyValuation) : "N/A",
        trend: d.companyValuation !== null ? "up" : null,
        trendLabel: "Conservative 2× revenue multiple (reference only)",
        status: d.companyValuation !== null ? "neutral" : "na",
        statusLabel: d.companyValuation !== null ? "Estimated" : "No Revenue",
        actions: [
          "Grow revenue — every additional unit of revenue adds 2× to this estimate.",
          "Improve net margins — higher profitability increases valuation multiples.",
          "Consult a professional business valuator for an accurate assessment.",
        ],
      },
      {
        id: "burnrate",
        abbr: "BURN",
        fullName: "Burn Rate",
        description: "The average monthly operating expenses over the last 3 months. Shows how quickly the business is consuming capital through its operations.",
        formula: "Total Operating Expenses (last 3 months) ÷ 3",
        businessInsight: "Burn rate is the key input into runway calculations. If monthly revenue consistently exceeds burn rate, the business is self-sustaining. If not, additional capital or cost cuts are required.",
        recommendedRange: "Monthly revenue should comfortably cover burn rate with surplus. MRR:Burn ratio should ideally exceed 1.5×.",
        tooltip: "Average monthly spending rate based on last 3 months of expenses",
        value: d.burnRate > 0 ? d.burnRate : null,
        displayValue: d.burnRate > 0 ? m(d.burnRate) : "N/A",
        trend: d.burnRate > 0 ? (d.mrr > d.burnRate ? "up" : "down") : null,
        trendLabel: d.burnRate > 0
          ? (d.mrr >= d.burnRate
            ? `MRR ${m(d.mrr)} covers burn rate ✓`
            : `MRR ${m(d.mrr)} does not cover burn ${m(d.burnRate)}`)
          : "No expense entries in last 3 months",
        status: d.burnRate === 0 ? "na" : d.mrr > d.burnRate * 1.5 ? "good" : d.mrr > d.burnRate ? "warning" : "danger",
        statusLabel: d.burnRate === 0 ? "No Data" : d.mrr > d.burnRate * 1.5 ? "Well Covered" : d.mrr > d.burnRate ? "Tight" : "Uncovered",
        actions: [
          "Conduct a line-by-line expense audit and eliminate the bottom 20% of spending.",
          "Ensure MRR consistently exceeds burn rate before expanding operations.",
          "Build a cash reserve equal to at least 3 months of burn rate.",
        ],
      },
      {
        id: "runway",
        abbr: "RWY",
        fullName: "Runway",
        description: "An estimate of how long the business can sustain its current operating expenses using net profit generated. Measures financial endurance without requiring additional capital.",
        formula: "Net Profit ÷ Monthly Burn Rate\n(Simplified estimate based on available data)",
        businessInsight: "Runway is a critical survival metric. Every business should know exactly how long it can operate under current conditions. Runway below 6 months requires immediate action.",
        recommendedRange: "At least 12 months of runway is the recommended minimum. Less than 6 months is a financial emergency.",
        tooltip: "Estimated months of operations covered by net profit vs burn rate",
        value: d.runway,
        displayValue: d.runway !== null ? `${d.runway.toFixed(1)} months` : "N/A",
        trend: d.runway !== null ? (d.runway >= 12 ? "up" : d.runway >= 6 ? "neutral" : "down") : null,
        trendLabel: d.burnRate > 0 ? `Burn rate: ${m(d.burnRate)}/month` : "Add expense records to calculate",
        status: d.runway === null ? "na" : d.runway >= 12 ? "good" : d.runway >= 6 ? "warning" : "danger",
        statusLabel: d.runway === null ? "Cannot Estimate" : d.runway >= 12 ? "Strong" : d.runway >= 6 ? "Moderate" : "Critical",
        actions: [
          "If runway < 6 months: reduce burn rate immediately and accelerate revenue generation.",
          "Maintain a minimum 12-month runway policy at all times.",
          "Explore revenue-based financing options if runway is consistently low.",
        ],
      },
      {
        id: "seed",
        abbr: "SEED",
        fullName: "Seed Funding",
        description: "The initial capital raised from early investors — typically founders, friends, family, or angel investors — to launch and validate the business concept.",
        formula: "Manually recorded investment amount\n(Record in Accounting → Revenue as 'Seed Funding')",
        businessInsight: "Seed funding provides the runway to reach initial milestones. It should be used to achieve product-market fit and generate enough traction to justify further investment rounds.",
        recommendedRange: "Use seed capital to reach key milestones: first revenue, first 100 customers, profitability.",
        tooltip: "Track seed investment by adding it as Revenue in the Accounting module",
        value: null,
        displayValue: "Record in Accounting",
        trend: null,
        trendLabel: "Add via: Accounting → Revenues → Description: 'Seed Funding'",
        status: "na",
        statusLabel: "Not Tracked",
        actions: [
          "Record all seed investment as revenue entries in the Accounting module.",
          "Track how seed capital is being deployed across your expense categories.",
          "Define clear milestones that seed funding is expected to achieve.",
        ],
      },
      {
        id: "angel",
        abbr: "ANGEL",
        fullName: "Angel Investment",
        description: "Capital provided by high-net-worth individual investors in exchange for equity ownership or convertible debt. Angel investors often follow seed rounds and precede institutional VC.",
        formula: "Manually recorded investment amount\n(Record in Accounting → Revenue as 'Angel Investment')",
        businessInsight: "Angel investors bring both capital and expertise. They typically invest at early stages when revenue is modest but the business shows strong promise.",
        recommendedRange: "Angel rounds typically range from $25K to $500K. Use angel capital for product development and early market expansion.",
        tooltip: "Track angel investments in the Accounting module as Revenue",
        value: null,
        displayValue: "Record in Accounting",
        trend: null,
        trendLabel: "Add via: Accounting → Revenues → Description: 'Angel Investment'",
        status: "na",
        statusLabel: "Not Tracked",
        actions: [
          "Build relationships with angel investors through networking and pitch events.",
          "Demonstrate strong unit economics (GM, LTV:CAC) to attract angel interest.",
          "Document all angel investment terms including equity percentage and rights.",
        ],
      },
      {
        id: "vc",
        abbr: "VC",
        fullName: "Venture Capital",
        description: "Institutional investment from professional venture capital firms in exchange for significant equity. VC funding enables rapid scaling for businesses with proven models and high growth potential.",
        formula: "Manually recorded investment amount\n(Record in Accounting → Revenue as 'VC Investment')",
        businessInsight: "VC funding accelerates growth but requires significant equity dilution and performance expectations. Most appropriate for businesses targeting large markets with scalable models.",
        recommendedRange: "Pursue VC funding after demonstrating product-market fit, consistent MoM growth, and strong unit economics.",
        tooltip: "Track VC investments in the Accounting module as Revenue",
        value: null,
        displayValue: "Record in Accounting",
        trend: null,
        trendLabel: "Add via: Accounting → Revenues → Description: 'VC Investment'",
        status: "na",
        statusLabel: "Not Tracked",
        actions: [
          "Build a compelling data room using the metrics on this dashboard.",
          "Demonstrate consistent MoM and YoY growth before approaching VCs.",
          "Ensure LTV:CAC ratio is above 3× as a minimum threshold for VC pitches.",
        ],
      },
      {
        id: "exit",
        abbr: "EXIT",
        fullName: "Exit Value",
        description: "The estimated value that the business could command in an acquisition or public offering. Calculated as a 3× multiple on the estimated company valuation.",
        formula: "Company Valuation × Exit Multiple (3× estimated)\n= Revenue × 2 × 3 = Revenue × 6",
        businessInsight: "Exit value defines the potential long-term reward for building the business. Strategic acquirers typically pay higher multiples than financial buyers due to synergies.",
        recommendedRange: "Strategic exits: 4–8× revenue. Financial exits: 2–4× revenue. High-growth tech: 10–20× revenue.",
        tooltip: "Estimated exit value based on conservative 3× company valuation multiple",
        value: d.exitValue,
        displayValue: d.exitValue !== null ? m(d.exitValue) : "N/A",
        trend: null,
        trendLabel: "Conservative estimate: Company Valuation × 3×",
        status: d.exitValue !== null ? "neutral" : "na",
        statusLabel: d.exitValue !== null ? "Estimated" : "No Revenue Data",
        actions: [
          "Define your exit strategy early: trade sale, private equity, or IPO.",
          "Focus on the metrics acquirers value most: recurring revenue, growth rate, margins.",
          "Engage a professional M&A advisor for an accurate valuation and exit timeline.",
        ],
      },
    ],

    // ══════════════════════════════════════════════════════════════════════
    // MANAGEMENT
    // ══════════════════════════════════════════════════════════════════════
    management: [
      {
        id: "kpi",
        abbr: "KPI",
        fullName: "Key Performance Indicators",
        description: "A composite summary of the most critical performance metrics across financial, growth, and customer dimensions. Provides a single-view health check of overall business performance.",
        formula: "Composite: Gross Margin % + Net Margin % + MoM Growth % + Customer Retention % + ROI %",
        businessInsight: "KPIs translate complex business data into clear signals. When all KPIs are trending positively simultaneously, the business is firing on all cylinders.",
        recommendedRange: "GM > 40%, NM > 10%, MoM Growth > 5%, Retention > 90%, ROI > 15% simultaneously indicates peak performance.",
        tooltip: "Composite indicator of business performance across all key dimensions",
        value: null,
        displayValue: "See breakdown →",
        trend: null,
        trendLabel: `GM: ${pct(d.grossMarginPct)} | NM: ${pct(d.netMarginPct)} | Retention: ${pct(d.retentionRate)} | ROI: ${d.roi !== null ? pct(d.roi) : "N/A"}`,
        status: d.grossMarginPct >= 30 && d.netMarginPct >= 5 && d.retentionRate >= 80 ? "good"
          : d.totalRevenue > 0 ? "warning" : "na",
        statusLabel: d.grossMarginPct >= 30 && d.netMarginPct >= 5 ? "Strong KPIs" : d.totalRevenue > 0 ? "Review Needed" : "No Data",
        actions: [
          "Set specific monthly targets for each KPI and review them in a weekly management meeting.",
          "Share the KPI dashboard with key team members to align focus.",
          "Tie a portion of employee compensation or bonuses to KPI achievement.",
        ],
      },
      {
        id: "marketshare",
        abbr: "MKT%",
        fullName: "Market Share",
        description: "The percentage of total industry or market revenue that your business captures. A measure of competitive strength and positioning within your market.",
        formula: "(Your Total Revenue / Total Market Revenue) × 100\nNote: Requires external market size data",
        businessInsight: "Growing market share confirms you are winning against competitors or expanding the total market. Declining share despite growing revenue signals competitors are growing faster.",
        recommendedRange: "Entirely industry-dependent. More important than absolute share is the trend — is your share growing, stable, or declining?",
        tooltip: "Requires total market size from industry reports — not available from internal data",
        value: null,
        displayValue: "External Data Required",
        trend: null,
        trendLabel: "Requires total market revenue from industry research reports",
        status: "na",
        statusLabel: "Manual Input Required",
        actions: [
          "Research your industry's total annual revenue from government or trade association reports.",
          "Divide your ARR by the total market size to estimate your current share.",
          "Track this annually — growing share means you are outpacing the market.",
        ],
      },
    ],
  };
}

// ─── Status styling maps ────────────────────────────────────────────────────────

const statusBadgeClass: Record<MetricStatus, string> = {
  good: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30",
  warning: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30",
  danger: "bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30",
  neutral: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30",
  na: "bg-muted text-muted-foreground border border-border",
};

const statusDotClass: Record<MetricStatus, string> = {
  good: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  neutral: "bg-blue-500",
  na: "bg-muted-foreground/50",
};

const valueColorClass: Record<MetricStatus, string> = {
  good: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-600 dark:text-amber-400",
  danger: "text-red-600 dark:text-red-400",
  neutral: "text-foreground",
  na: "text-muted-foreground",
};

// ─── Sub-components ────────────────────────────────────────────────────────────

function TrendBadge({ trend, label }: { trend: TrendDir | null; label: string }) {
  if (!trend || trend === "neutral") {
    return label ? <span className="text-xs text-muted-foreground leading-snug">{label}</span> : null;
  }
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${trend === "up" ? "text-emerald-500" : "text-red-500"}`}>
      {trend === "up" ? <TrendingUp className="size-3 shrink-0" /> : <TrendingDown className="size-3 shrink-0" />}
      <span className="leading-snug">{label}</span>
    </span>
  );
}

function DetailRow({ label, text, mono }: { label: string; text: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">{label}</div>
      {mono
        ? <pre className="text-xs font-mono bg-background/70 rounded px-2.5 py-1.5 whitespace-pre-wrap leading-relaxed">{text}</pre>
        : <p className="text-sm leading-relaxed">{text}</p>}
    </div>
  );
}

function MetricCard({ metric }: { metric: MetricDef }) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="overflow-hidden">
      {/* ── Collapsed header ── */}
      <div className="p-4">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className={`shrink-0 inline-flex items-center rounded px-1.5 py-0.5 text-xs font-black tracking-tight cursor-default ${statusBadgeClass[metric.status]}`}>
                  {metric.abbr}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-56 text-xs">
                {metric.tooltip}
              </TooltipContent>
            </Tooltip>
            <span className="text-sm font-medium leading-tight truncate">{metric.fullName}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`size-2 rounded-full shrink-0 ${statusDotClass[metric.status]}`} />
            <span className="text-xs text-muted-foreground whitespace-nowrap">{metric.statusLabel}</span>
            <button
              onClick={() => setOpen(v => !v)}
              className="ms-1 text-muted-foreground hover:text-foreground transition-colors"
              aria-label={open ? "Collapse" : "Expand"}
            >
              {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </button>
          </div>
        </div>

        {/* Main value */}
        <div className={`text-2xl font-bold tabular-nums mb-1.5 ${valueColorClass[metric.status]}`}>
          {metric.displayValue}
        </div>

        {/* Trend / context line */}
        {metric.trendLabel && (
          <TrendBadge trend={metric.trend} label={metric.trendLabel} />
        )}
      </div>

      {/* ── Expanded detail panel ── */}
      {open && (
        <div className="border-t bg-muted/30 px-4 py-4 space-y-4 text-sm">
          <DetailRow label="Description" text={metric.description} />
          <DetailRow label="Formula" text={metric.formula} mono />
          <DetailRow label="Business Insight" text={metric.businessInsight} />
          <DetailRow label="Recommended Range" text={metric.recommendedRange} />
          {metric.actions.length > 0 && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                Recommended Actions
              </div>
              <ol className="space-y-1.5 list-none">
                {metric.actions.map((action, i) => (
                  <li key={i} className="flex gap-2 text-xs">
                    <span className="shrink-0 font-bold text-primary">{i + 1}.</span>
                    <span className="leading-relaxed">{action}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function HealthScoreCard({ score }: { score: number }) {
  const { t } = useTranslation();
  type Color = "emerald" | "blue" | "amber" | "red";
  const color: Color = score >= 80 ? "emerald" : score >= 60 ? "blue" : score >= 40 ? "amber" : "red";
  const label = score >= 80 ? "Excellent" : score >= 60 ? "Good" : score >= 40 ? "Fair" : "Needs Attention";

  const colorText: Record<Color, string> = {
    emerald: "text-emerald-600 dark:text-emerald-400",
    blue: "text-blue-600 dark:text-blue-400",
    amber: "text-amber-600 dark:text-amber-400",
    red: "text-red-600 dark:text-red-400",
  };
  const colorBar: Record<Color, string> = {
    emerald: "bg-emerald-500",
    blue: "bg-blue-500",
    amber: "bg-amber-500",
    red: "bg-red-500",
  };

  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-4">
            <div className={`text-6xl font-black tabular-nums leading-none ${colorText[color]}`}>
              {score}
            </div>
            <div>
              <div className="text-sm font-semibold">{t("adv_accounting.health_score")}</div>
              <div className={`text-sm font-medium ${colorText[color]}`}>{label}</div>
              <div className="text-xs text-muted-foreground">/ 100 points</div>
            </div>
          </div>

          <div className="flex-1 min-w-48">
            <div className="flex justify-between text-xs text-muted-foreground mb-1.5">
              <span>0 — Poor</span><span>50 — Fair</span><span>100 — Excellent</span>
            </div>
            <div className="h-3 bg-muted rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-700 ${colorBar[color]}`}
                style={{ width: `${score}%` }}
              />
            </div>
            <div className="mt-2 text-xs text-muted-foreground">
              Scored across: Gross Margin · Net Margin · MoM Growth · LTV:CAC · Churn Rate · ROI
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Export helpers ─────────────────────────────────────────────────────────────

function flattenMetrics(groups: MetricGroups) {
  return [
    ...groups.financial.map(m => ({ ...m, category: "Financial" })),
    ...groups.growth.map(m => ({ ...m, category: "Growth" })),
    ...groups.customer.map(m => ({ ...m, category: "Customer" })),
    ...groups.investment.map(m => ({ ...m, category: "Investment" })),
    ...groups.management.map(m => ({ ...m, category: "Management" })),
  ];
}

function exportToExcel(groups: MetricGroups) {
  const rows = flattenMetrics(groups).map(m => ({
    Category: m.category,
    Abbreviation: m.abbr,
    "Full Name": m.fullName,
    Value: m.displayValue,
    Status: m.statusLabel,
    "Trend / Context": m.trendLabel || "—",
    Formula: m.formula.replace(/\n/g, " | "),
    "Business Insight": m.businessInsight,
    "Recommended Range": m.recommendedRange,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [10, 15, 30, 20, 15, 30, 40, 50, 40].map(w => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Advanced Accounting");
  XLSX.writeFile(wb, `advanced-accounting-${Date.now()}.xlsx`);
}

function exportToPDF(groups: MetricGroups, healthScore: number) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pw = 210;
  let y = 15;

  const addPage = () => { doc.addPage(); y = 15; };
  const checkY = (need = 20) => { if (y + need > 275) addPage(); };

  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text("Advanced Accounting Report", pw / 2, y, { align: "center" });
  y += 8;

  doc.setFontSize(11);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100, 100, 100);
  doc.text(`Financial Health Score: ${healthScore}/100  |  Generated: ${new Date().toLocaleDateString()}`, pw / 2, y, { align: "center" });
  y += 12;

  const categoryLabels: [keyof MetricGroups, string][] = [
    ["financial", "FINANCIAL METRICS"],
    ["growth", "GROWTH METRICS"],
    ["customer", "CUSTOMER METRICS"],
    ["investment", "INVESTMENT METRICS"],
    ["management", "MANAGEMENT METRICS"],
  ];

  for (const [key, label] of categoryLabels) {
    checkY(12);
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(120, 120, 120);
    doc.text(`── ${label} ──`, 15, y);
    y += 7;

    for (const met of groups[key]) {
      checkY(24);
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(0, 0, 0);
      doc.text(`${met.abbr}  ${met.fullName}`, 15, y);
      doc.setFont("helvetica", "bold");
      doc.text(met.displayValue, pw - 15, y, { align: "right" });
      y += 5;

      doc.setFontSize(7.5);
      doc.setFont("helvetica", "italic");
      doc.setTextColor(80, 80, 80);
      const formulaLines = doc.splitTextToSize(`Formula: ${met.formula.replace(/\n/g, " | ")}`, pw - 30);
      checkY(formulaLines.length * 3.5 + 4);
      doc.text(formulaLines, 20, y);
      y += formulaLines.length * 3.5;

      doc.setFont("helvetica", "normal");
      const insightLines = doc.splitTextToSize(met.businessInsight, pw - 30);
      checkY(insightLines.length * 3.5 + 4);
      doc.text(insightLines, 20, y);
      y += insightLines.length * 3.5 + 5;

      doc.setTextColor(0, 0, 0);
    }
    y += 3;
  }

  doc.save(`advanced-accounting-${Date.now()}.pdf`);
}

// ─── Main page component ────────────────────────────────────────────────────────

function AdvancedAccountingPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const { data, isLoading } = useQuery({
    queryKey: ["advanced-accounting"],
    queryFn: fetchMetricsData,
    refetchOnWindowFocus: true,
  });

  const metrics = data ? buildMetrics(data) : null;
  const healthScore = data ? calcHealthScore(data) : 0;

  const tabs = [
    { key: "financial" as const, label: t("adv_accounting.tab_financial"), count: 10 },
    { key: "growth" as const, label: t("adv_accounting.tab_growth"), count: 4 },
    { key: "customer" as const, label: t("adv_accounting.tab_customer"), count: 5 },
    { key: "investment" as const, label: t("adv_accounting.tab_investment"), count: 8 },
    { key: "management" as const, label: t("adv_accounting.tab_management"), count: 2 },
  ];

  return (
    <TooltipProvider>
      <div className="space-y-6">
        {/* Page header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{t("adv_accounting.title")}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">{t("adv_accounting.subtitle")}</p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => metrics && exportToExcel(metrics)} disabled={!metrics}>
              <FileSpreadsheet className="size-4 me-1.5" />
              {t("reports.export_excel")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => metrics && exportToPDF(metrics, healthScore)} disabled={!metrics}>
              <FileDown className="size-4 me-1.5" />
              {t("reports.export_pdf")}
            </Button>
          </div>
        </div>

        {/* Health score */}
        {isLoading
          ? <Card><CardContent className="p-5 text-sm text-muted-foreground">Calculating financial metrics…</CardContent></Card>
          : <HealthScoreCard score={healthScore} />}

        {/* Metric tabs */}
        {metrics && (
          <Tabs defaultValue="financial">
            <TabsList className="flex-wrap h-auto gap-1">
              {tabs.map(tab => (
                <TabsTrigger key={tab.key} value={tab.key} className="gap-1.5">
                  {tab.label}
                  <span className="inline-flex items-center justify-center rounded-full bg-muted text-muted-foreground text-[10px] font-semibold w-4 h-4 shrink-0">
                    {tab.count}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>

            {tabs.map(tab => (
              <TabsContent key={tab.key} value={tab.key} className="mt-4">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {metrics[tab.key].map(metric => (
                    <MetricCard key={metric.id} metric={metric} />
                  ))}
                </div>
              </TabsContent>
            ))}
          </Tabs>
        )}
      </div>
    </TooltipProvider>
  );
}
