"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { useAccountData } from "@/hooks/useAccountData";
import { useTradeData } from "@/hooks/useTradeData";
import { useUiStore } from "@/store/useUiStore";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { PlanStatusCard } from "@/components/subscription/PlanStatusCard";
import NeedsReviewModal from "@/components/dashboard/NeedsReviewModal";
import { KpiCard } from "@/components/shared/KpiCard";
import { WorkspaceBadge } from "@/components/shared/WorkspaceBadge";
import { DrawdownGauge } from "@/components/shared/DrawdownGauge";
import { resolveDeRiskTier } from "@/config/propRules";

function getNetPnL(trade: TradeDoc, isDomestic: boolean): number {
  const t = trade as any;
  if (isDomestic) {
    return t.net_pnl ?? trade.profit_loss;
  }
  return trade.profit_loss - (trade.commission || 0);
}

function formatMoney(amount: number, symbol: string): string {
  return `${symbol}${Math.abs(amount).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function UserDashboardCommandCenter() {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();

  const { accounts, loading: accLoading } = useAccountData(user?.uid, isDemoMode, role);
  const { activeWorkspace, setWorkspace, unitMode, setUnitMode } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";
  const currencySymbol = isDomestic ? "₹" : "$";

  const activeAccounts = useMemo(() => {
    return accounts.filter(
      (a: AccountDoc) =>
        (isDomestic && a.market_type === "DOMESTIC") ||
        (!isDomestic && a.market_type !== "DOMESTIC")
    );
  }, [accounts, isDomestic]);

  const accountIds = useMemo(
    () => activeAccounts.map((a: AccountDoc) => a.id),
    [activeAccounts]
  );
  const { trades: recentTrades, loading: tradeLoading } = useTradeData(accountIds);
  const loading = accLoading || tradeLoading;

  const metrics = useMemo(() => {
    let totalInitialBalance = 0;
    activeAccounts.forEach((acc: AccountDoc) => {
      totalInitialBalance += acc.initial_balance || 0;
    });

    const totalTradesCount = recentTrades.length;
    let totalPnL = 0;
    let winningTrades = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let todaysPnL = 0;
    let todaysCount = 0;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const chronological = [...recentTrades].sort(
      (a, b) => new Date(a.close_time).getTime() - new Date(b.close_time).getTime()
    );

    const pnlPoints: number[] = [0];
    let runningPnl = 0;
    const baseEq = totalInitialBalance > 0 ? totalInitialBalance : 10000;
    let peakEq = baseEq;
    let lossStreak = 0;

    chronological.forEach((t: TradeDoc) => {
      const net = getNetPnL(t, isDomestic);
      totalPnL += net;
      runningPnl += net;
      pnlPoints.push(runningPnl);

      const curEq = baseEq + runningPnl;
      if (curEq > peakEq) peakEq = curEq;

      if (net > 0) {
        winningTrades++;
        grossProfit += net;
        lossStreak = 0;
      } else if (net < 0) {
        grossLoss += Math.abs(net);
        lossStreak++;
      }

      if (new Date(t.close_time).getTime() >= todayStart.getTime()) {
        todaysPnL += net;
        todaysCount++;
      }
    });

    const totalBalance = totalInitialBalance + totalPnL;
    const winRate = totalTradesCount > 0 ? (winningTrades / totalTradesCount) * 100 : 0;
    const profitFactor =
      grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
    const curEq = baseEq + totalPnL;
    const currentDdPct = peakEq > 0 ? Math.max(0, ((peakEq - curEq) / peakEq) * 100) : 0;
    const deRiskTier = resolveDeRiskTier(currentDdPct, lossStreak);
    const returnPct = baseEq > 0 ? (totalPnL / baseEq) * 100 : 0;
    const avgRiskUnit = baseEq * 0.01;
    const totalR = avgRiskUnit > 0 ? totalPnL / avgRiskUnit : 0;

    const slicedPts = pnlPoints.slice(-25);
    const displayPts =
      unitMode === "PERCENT"
        ? slicedPts.map((v) => (v / baseEq) * 100)
        : unitMode === "R"
        ? slicedPts.map((v) => (avgRiskUnit > 0 ? v / avgRiskUnit : 0))
        : slicedPts;

    return {
      totalBalance,
      totalPnL,
      returnPct,
      totalR,
      todaysPnL,
      todaysCount,
      winRate,
      profitFactor,
      totalTradesCount,
      currentDdPct,
      lossStreak,
      deRiskTier,
      pnlPoints: displayPts,
    };
  }, [activeAccounts, recentTrades, isDomestic, unitMode]);

  const tradesNeedingReview = useMemo(() => {
    return recentTrades.filter((t: any) => !t.is_reviewed && t.domestic_segment !== "IPO");
  }, [recentTrades]);

  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);

  const svgPath = useMemo(() => {
    const pts = metrics.pnlPoints;
    if (pts.length < 2) return null;
    const min = Math.min(...pts, 0);
    const max = Math.max(...pts, 0);
    const range = max - min || 1;
    const width = 320;
    const height = 110;
    const pad = 8;

    const coords = pts.map((val, i) => {
      const x = (i / (pts.length - 1)) * width;
      const y = height - pad - ((val - min) / range) * (height - pad * 2);
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), val };
    });

    const zeroY = Number((height - pad - ((0 - min) / range) * (height - pad * 2)).toFixed(1));
    const offsetPct = Math.max(0, Math.min(100, (zeroY / height) * 100));

    const line = `M ${coords.map((c) => `${c.x} ${c.y}`).join(" L ")}`;
    const area = `${line} L ${width} ${zeroY} L 0 ${zeroY} Z`;
    const last = coords[coords.length - 1];
    return { line, area, last, zeroY, offsetPct };
  }, [metrics.pnlPoints]);

  if (loading) {
    return (
      <div className="space-y-5 max-w-7xl mx-auto animate-pulse">
        <div className="h-12 rounded-xl bg-surface border border-default" />
        <div className="h-14 rounded-xl bg-surface border border-default" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-surface border border-default" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 h-80 rounded-2xl bg-surface border border-default" />
          <div className="h-80 rounded-2xl bg-surface border border-default" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-7xl mx-auto font-sans animate-in fade-in w-full overflow-x-hidden">
      {/* Needs Review Alert */}
      {tradesNeedingReview.length > 0 && (
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <i className="las la-bell text-blue-600 dark:text-blue-400 text-xl shrink-0" />
            <p className="text-sm text-secondary">
              <strong className="text-primary">{tradesNeedingReview.length} trades</strong> need review and tagging.
            </p>
          </div>
          <Button
            onClick={() => setIsReviewModalOpen(true)}
            size="sm"
            className="bg-blue-600 hover:bg-blue-700 text-white shrink-0"
          >
            Review Now
          </Button>
        </div>
      )}

      {/* Compact Plan Status */}
      <PlanStatusCard />

      {/* Live Risk & Prop Guardrail Bar */}
      <div className="rounded-xl bg-surface border border-default p-3.5 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-48 sm:w-56 shrink-0">
            <DrawdownGauge
              currentDrawdownPct={metrics.currentDdPct}
              maxLimitPct={10}
              label="Peak Drawdown"
            />
          </div>
          <div className="hidden sm:block text-xs text-secondary truncate">
            Risk Mode: <strong className="text-primary">{metrics.deRiskTier.label}</strong>
            {metrics.lossStreak > 0 && (
              <span className="ml-2 font-mono text-rose-600 dark:text-rose-400">
                ({metrics.lossStreak}L streak)
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <WorkspaceBadge isDomestic={isDomestic} compact />
          <span className="text-[11px] font-mono tabular-nums px-2.5 py-0.5 rounded-full bg-base border border-default text-secondary">
            Today: {metrics.todaysCount} trades
          </span>
          <Link
            href="/dashboard/risk"
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline px-2"
          >
            Risk Guide →
          </Link>
          <Link
            href="/dashboard/prop-firms"
            className="text-xs font-semibold text-secondary hover:text-primary px-1"
          >
            Prop Rules
          </Link>
        </div>
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-2">
        <div>
          <h1 className="text-2xl font-bold text-primary tracking-tight">Dashboard</h1>
          <p className="text-secondary text-sm mt-0.5">
            {isDomestic ? "Indian Domestic (INR)" : "Global (USD)"} trading overview
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center bg-surface border border-default rounded-xl p-0.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setWorkspace("GLOBAL")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer text-center ${
              !isDomestic
                ? "bg-blue-600 text-white"
                : "text-secondary hover:text-primary"
            }`}
          >
            Global (USD)
          </button>
          <button
            type="button"
            onClick={() => setWorkspace("DOMESTIC")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer text-center ${
              isDomestic
                ? "bg-emerald-600 text-white"
                : "text-secondary hover:text-primary"
            }`}
          >
            Domestic (INR)
          </button>
        </div>
      </div>

      {/* 4 Clean KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard
          label="Balance"
          value={formatMoney(metrics.totalBalance, currencySymbol)}
          subtext={`${activeAccounts.length} active ${
            activeAccounts.length === 1 ? "account" : "accounts"
          }`}
          tone="default"
        />

        <KpiCard
          label={
            unitMode === "PERCENT"
              ? "Net Return (%)"
              : unitMode === "R"
              ? "Net Return (R)"
              : "Net P&L"
          }
          value={
            unitMode === "PERCENT"
              ? `${metrics.returnPct >= 0 ? "+" : ""}${metrics.returnPct.toFixed(2)}%`
              : unitMode === "R"
              ? `${metrics.totalR >= 0 ? "+" : ""}${metrics.totalR.toFixed(2)}R`
              : `${metrics.totalPnL >= 0 ? "+" : "-"}${formatMoney(
                  metrics.totalPnL,
                  currencySymbol
                )}`
          }
          subtext="All-time net realized"
          tone={metrics.totalPnL >= 0 ? "emerald" : "rose"}
        />

        <KpiCard
          label="Today's P&L"
          value={`${metrics.todaysPnL >= 0 ? "+" : "-"}${formatMoney(
            metrics.todaysPnL,
            currencySymbol
          )}`}
          subtext={`${metrics.todaysCount} ${
            metrics.todaysCount === 1 ? "trade" : "trades"
          } today`}
          tone={metrics.todaysPnL >= 0 ? "emerald" : "rose"}
        />

        <KpiCard
          label="Win Rate"
          value={`${metrics.winRate.toFixed(1)}%`}
          subtext={`PF ${
            metrics.profitFactor === Infinity ? "∞" : metrics.profitFactor.toFixed(2)
          } · ${metrics.totalTradesCount} trades`}
          tone="blue"
        />
      </div>

      {/* Main Content: Recent Trades + Equity Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 overflow-hidden border-default shadow-sm min-w-0">
          <CardHeader className="bg-elevated/40 border-b border-subtle py-3.5 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold text-primary">Recent Trades</CardTitle>
            <Link
              href="/dashboard/trades"
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              View All →
            </Link>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead>
                <tr className="bg-elevated text-secondary text-[11px] font-bold uppercase tracking-wider border-b border-subtle">
                  <th className="px-5 py-3">Symbol</th>
                  <th className="px-4 py-3">Side</th>
                  <th className="px-4 py-3">Close Time</th>
                  <th className="px-4 py-3 text-right">Net P&amp;L</th>
                  <th className="px-4 py-3 text-right">Replay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {recentTrades.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-12 text-center">
                      <p className="text-sm font-semibold text-primary mb-1">
                        No trades recorded yet
                      </p>
                      <p className="text-xs text-secondary mb-4">
                        Connect an account or import a CSV to get started.
                      </p>
                      <Link href="/dashboard/accounts">
                        <Button variant="primary" size="sm">
                          Connect Account
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ) : (
                  recentTrades.slice(0, 6).map((trade: TradeDoc) => {
                    const net = getNetPnL(trade, isDomestic);
                    return (
                      <tr key={trade.id} className="hover:bg-elevated/60 transition-colors">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-primary">{trade.symbol}</span>
                            {trade.breakeven_c2c?.moved && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                C2C
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={trade.direction === "BUY" ? "info" : "danger"} size="sm">
                            {trade.direction}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-secondary text-xs font-mono tabular-nums">
                          {new Date(trade.close_time).toLocaleString("en-IN", {
                            month: "short",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-bold ${
                            net >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {net >= 0 ? "+" : "-"}
                          {formatMoney(net, currencySymbol)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/trade/${trade.id}`}
                            className="w-7 h-7 rounded-lg bg-base border border-subtle hover:border-blue-500/40 text-secondary hover:text-blue-600 dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors"
                            title="Replay trade"
                          >
                            <i className="las la-play-circle text-sm" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="lg:col-span-1 border-default shadow-sm min-w-0">
          <CardHeader className="bg-elevated/40 border-b border-subtle py-3 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm font-bold text-primary">Profit / Loss Curve</CardTitle>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex bg-base p-0.5 rounded-lg border border-default text-[10px] font-mono font-bold">
                {(
                  [
                    { key: "CURRENCY", label: currencySymbol },
                    { key: "PERCENT", label: "%" },
                    { key: "R", label: "R" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setUnitMode(m.key)}
                    className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                      unitMode === m.key
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <Link
                href="/dashboard/analytics"
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                Analytics →
              </Link>
            </div>
          </CardHeader>
          <CardContent className="p-5">
            {svgPath ? (
              <svg
                viewBox="0 0 320 110"
                className="w-full h-36 overflow-visible"
                role="img"
                aria-label="Profit and loss curve"
              >
                <defs>
                  <linearGradient id="dashSplitStroke" x1="0" y1="0" x2="0" y2="1">
                    <stop offset={`${svgPath.offsetPct}%`} stopColor="#10b981" />
                    <stop offset={`${svgPath.offsetPct}%`} stopColor="#f43f5e" />
                  </linearGradient>
                  <linearGradient id="dashSplitFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity="0.24" />
                    <stop offset={`${svgPath.offsetPct}%`} stopColor="#10b981" stopOpacity="0.03" />
                    <stop offset={`${svgPath.offsetPct}%`} stopColor="#f43f5e" stopOpacity="0.03" />
                    <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.24" />
                  </linearGradient>
                </defs>
                <line
                  x1="0"
                  y1={svgPath.zeroY}
                  x2="320"
                  y2={svgPath.zeroY}
                  stroke="currentColor"
                  strokeOpacity="0.2"
                  strokeDasharray="3 3"
                  className="text-muted"
                />
                <path d={svgPath.area} fill="url(#dashSplitFill)" />
                <path
                  d={svgPath.line}
                  fill="none"
                  stroke="url(#dashSplitStroke)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx={svgPath.last.x}
                  cy={svgPath.last.y}
                  r="4"
                  className={
                    svgPath.last.val >= 0 ? "fill-emerald-500" : "fill-rose-500"
                  }
                />
              </svg>
            ) : (
              <div className="h-36 flex items-center justify-center text-xs text-muted text-center">
                Add at least 2 closed trades to view your profit/loss curve.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <NeedsReviewModal
        isOpen={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        trades={tradesNeedingReview}
        onComplete={() => {}}
      />
    </div>
  );
}
