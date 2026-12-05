"use client";

import { useState } from "react";
import { useUiStore } from "@/store/useUiStore";
import { TradeDoc } from "@/lib/firebase/schema";

interface TradingOverviewProps {
  trades: TradeDoc[];
}

export default function TradingOverview({ trades }: TradingOverviewProps) {
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: isDomestic ? "INR" : "USD",
    }).format(val);

  const [includeIpo, setIncludeIpo] = useState(false);
  const filteredTrades = includeIpo
    ? trades
    : trades.filter((t) => (t as any).domestic_segment !== "IPO");

  const totalTrades = filteredTrades.length;
  let wins = 0;
  let losses = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let largestWin = 0;
  let largestLoss = 0;
  let longWins = 0,
    longLosses = 0;
  let shortWins = 0,
    shortLosses = 0;

  filteredTrades.forEach((t) => {
    const pnl = isDomestic
      ? (t as any).net_pnl ?? t.profit_loss ?? 0
      : (t.profit_loss || 0) - (t.commission || 0);

    let isShort = t.direction === "SELL";
    if (isDomestic && (t as any).option_type) {
      if ((t as any).option_type === "PE") {
        isShort = t.direction === "BUY" || !t.direction;
      } else if ((t as any).option_type === "CE") {
        isShort = t.direction === "SELL";
      }
    }

    if (pnl > 0) {
      wins++;
      grossProfit += pnl;
      if (pnl > largestWin) largestWin = pnl;
      if (isShort) shortWins++;
      else longWins++;
    } else if (pnl < 0) {
      losses++;
      grossLoss += Math.abs(pnl);
      if (Math.abs(pnl) > largestLoss) largestLoss = Math.abs(pnl);
      if (isShort) shortLosses++;
      else longLosses++;
    }
  });

  const avgWin = wins > 0 ? grossProfit / wins : 0;
  const avgLoss = losses > 0 ? grossLoss / losses : 0;
  const rewardToRisk = avgLoss > 0 ? avgWin / avgLoss : 0;
  const expectancy =
    totalTrades > 0 ? (grossProfit - grossLoss) / totalTrades : 0;

  const longTotal = longWins + longLosses;
  const shortTotal = shortWins + shortLosses;
  const longWinRate = longTotal > 0 ? (longWins / longTotal) * 100 : 0;
  const shortWinRate = shortTotal > 0 ? (shortWins / shortTotal) * 100 : 0;

  const totalVolume = filteredTrades.reduce(
    (sum, t) =>
      sum +
      (isDomestic
        ? Number((t as any).units) || Number((t as any).quantity) || 0
        : Number((t as any).lot_size) || 0),
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="text-lg font-bold text-primary tracking-tight">
            Performance Breakdown
          </h2>
          <p className="text-xs text-secondary mt-0.5">
            Win/loss sizing, reward-to-risk, and directional edge across {totalTrades} trades
          </p>
        </div>
        {isDomestic && (
          <button
            type="button"
            onClick={() => setIncludeIpo(!includeIpo)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border cursor-pointer ${
              includeIpo
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-surface border-default text-secondary hover:text-primary"
            }`}
          >
            {includeIpo ? "Combined (Trades + IPO)" : "Trading Only"}
          </button>
        )}
      </div>

      {/* Top 4 Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-emerald-500 p-5">
          <p className="text-[11px] text-muted uppercase font-bold tracking-wider">
            Average Win
          </p>
          <p className="text-xl sm:text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-1.5">
            {formatCurrency(avgWin)}
          </p>
          <p className="text-xs text-secondary mt-1">{wins} winning trades</p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-rose-500 p-5">
          <p className="text-[11px] text-muted uppercase font-bold tracking-wider">
            Average Loss
          </p>
          <p className="text-xl sm:text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400 mt-1.5">
            -{formatCurrency(avgLoss)}
          </p>
          <p className="text-xs text-secondary mt-1">{losses} losing trades</p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-emerald-500 p-5">
          <p className="text-[11px] text-muted uppercase font-bold tracking-wider">
            Largest Win
          </p>
          <p className="text-xl sm:text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-1.5">
            {formatCurrency(largestWin)}
          </p>
          <p className="text-xs text-secondary mt-1">Best single execution</p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-rose-500 p-5">
          <p className="text-[11px] text-muted uppercase font-bold tracking-wider">
            Largest Loss
          </p>
          <p className="text-xl sm:text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400 mt-1.5">
            -{formatCurrency(largestLoss)}
          </p>
          <p className="text-xs text-secondary mt-1">Max single drawdown</p>
        </div>
      </div>

      {/* Middle 3 Insight Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="rounded-2xl bg-surface border border-default p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-bold text-muted uppercase tracking-wider">
              Reward-to-Risk &amp; Expectancy
            </span>
            <span className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <i className="las la-balance-scale-right text-lg" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-extrabold font-mono text-primary">
              {rewardToRisk.toFixed(2)}R
            </p>
            <p className="text-xs text-secondary mt-1.5">
              Expectancy:{" "}
              <strong
                className={`font-mono ${
                  expectancy >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {expectancy >= 0 ? "+" : "-"}
                {formatCurrency(Math.abs(expectancy))}
              </strong>{" "}
              / trade
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-surface border border-default p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-bold text-muted uppercase tracking-wider">
              {isDomestic ? "Total Quantity" : "Total Lots Traded"}
            </span>
            <span className="w-9 h-9 rounded-xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center text-teal-600 dark:text-teal-400">
              <i className="las la-layer-group text-lg" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-extrabold font-mono text-primary">
              {totalVolume.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
            </p>
            <p className="text-xs text-secondary mt-1.5">
              Across {totalTrades} closed positions
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-surface border border-default p-6 space-y-5">
          <h3 className="text-xs font-bold text-muted uppercase tracking-wider">
            Direction Edge
          </h3>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-emerald-600 dark:text-emerald-400 uppercase">
                Longs ({longTotal})
              </span>
              <span className="font-mono font-bold text-primary">
                {longWinRate.toFixed(1)}% win
              </span>
            </div>
            <div className="h-2 w-full bg-elevated rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full"
                style={{ width: `${longWinRate}%` }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-rose-600 dark:text-rose-400 uppercase">
                Shorts ({shortTotal})
              </span>
              <span className="font-mono font-bold text-primary">
                {shortWinRate.toFixed(1)}% win
              </span>
            </div>
            <div className="h-2 w-full bg-elevated rounded-full overflow-hidden">
              <div
                className="h-full bg-rose-500 rounded-full"
                style={{ width: `${shortWinRate}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Statutory Tax Deductions (Domestic Only) */}
      {isDomestic && (
        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-amber-500 p-6">
          <h3 className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider flex items-center gap-2 mb-4">
            <i className="las la-receipt text-base" />
            Statutory Tax Deductions
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-base p-4 rounded-xl border border-subtle">
              <p className="text-[10px] text-muted uppercase font-bold tracking-wider mb-1">
                Total Brokerage
              </p>
              <p className="text-lg font-mono font-bold text-primary">
                ₹{filteredTrades.reduce((s, t) => s + (t.tax_breakdown?.brokerage || 0), 0).toLocaleString("en-IN")}
              </p>
            </div>
            <div className="bg-base p-4 rounded-xl border border-subtle">
              <p className="text-[10px] text-muted uppercase font-bold tracking-wider mb-1">
                Total STT
              </p>
              <p className="text-lg font-mono font-bold text-primary">
                ₹{filteredTrades.reduce((s, t) => s + (t.tax_breakdown?.stt || 0), 0).toLocaleString("en-IN")}
              </p>
            </div>
            <div className="bg-base p-4 rounded-xl border border-subtle">
              <p className="text-[10px] text-muted uppercase font-bold tracking-wider mb-1">
                Total GST
              </p>
              <p className="text-lg font-mono font-bold text-primary">
                ₹{filteredTrades.reduce((s, t) => s + (t.tax_breakdown?.gst || 0), 0).toLocaleString("en-IN")}
              </p>
            </div>
            <div className="bg-rose-500/10 p-4 rounded-xl border border-rose-500/20">
              <p className="text-[10px] text-rose-600 dark:text-rose-400 uppercase font-bold tracking-wider mb-1">
                Total Tax Drag
              </p>
              <p className="text-lg font-mono font-bold text-rose-600 dark:text-rose-400">
                ₹{filteredTrades.reduce((s, t) => s + (t.total_taxes || 0), 0).toLocaleString("en-IN")}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
