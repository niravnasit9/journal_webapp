"use client";

import { useState, useMemo } from "react";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { RECOVERY_LADDER, resolveDeRiskTier } from "@/config/propRules";

interface DrawdownRecoveryGuideProps {
  accounts: AccountDoc[];
  trades: TradeDoc[];
  isDomestic: boolean;
  currencySymbol: string;
}

export default function DrawdownRecoveryGuide({
  accounts,
  trades,
  isDomestic,
  currencySymbol,
}: DrawdownRecoveryGuideProps) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
  const [baseRiskPct, setBaseRiskPct] = useState<number>(1.0);

  const formatMoney = (val: number) =>
    `${currencySymbol}${Math.abs(val).toLocaleString(isDomestic ? "en-IN" : "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const stats = useMemo(() => {
    const scopedAccounts =
      selectedAccountId === "ALL"
        ? accounts
        : accounts.filter((a) => a.id === selectedAccountId);

    const accIdSet = new Set(scopedAccounts.map((a) => a.id));
    const scopedTrades = trades
      .filter(
        (t) =>
          accIdSet.has(t.account_id) &&
          !(isDomestic && (t as any).domestic_segment === "IPO")
      )
      .sort(
        (a, b) =>
          new Date(a.close_time).getTime() - new Date(b.close_time).getTime()
      );

    let initialBalance = scopedAccounts.reduce(
      (sum, a) => sum + Number(a.initial_balance || 0),
      0
    );
    if (initialBalance <= 0) {
      initialBalance = scopedAccounts.reduce(
        (sum, a) => sum + Number(a.current_balance || 0),
        0
      );
    }
    if (initialBalance <= 0) initialBalance = 10000;

    let runningEquity = initialBalance;
    let peakEquity = initialBalance;
    let maxDrawdownAmt = 0;
    let maxDrawdownPct = 0;
    let lossStreak = 0;

    scopedTrades.forEach((t) => {
      const pnl = isDomestic
        ? (t as any).net_pnl ?? t.profit_loss ?? 0
        : (t.profit_loss || 0) - (t.commission || 0);

      runningEquity += pnl;
      if (runningEquity > peakEquity) {
        peakEquity = runningEquity;
      }
      const ddAmt = Math.max(0, peakEquity - runningEquity);
      const ddPct = peakEquity > 0 ? (ddAmt / peakEquity) * 100 : 0;

      if (ddAmt > maxDrawdownAmt) maxDrawdownAmt = ddAmt;
      if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

      if (pnl < 0) lossStreak++;
      else if (pnl > 0) lossStreak = 0;
    });

    const currentDdAmt = Math.max(0, peakEquity - runningEquity);
    const currentDdPct = peakEquity > 0 ? (currentDdAmt / peakEquity) * 100 : 0;
    const recoveryGainPct =
      runningEquity > 0 && currentDdAmt > 0
        ? (currentDdAmt / runningEquity) * 100
        : 0;

    // Auto-De-Risking Multiplier from centralized propRules registry
    const tier = resolveDeRiskTier(currentDdPct, lossStreak);
    const multiplier = tier.multiplier;
    const modeLabel = tier.label;
    const modeTone = tier.tone;
    const guidance =
      multiplier === 0.5
        ? `Step down to 0.5× risk until equity recovers back above ${formatMoney(peakEquity)}.`
        : tier.guidance;

    const recommendedRiskPct = baseRiskPct * multiplier;
    const recommendedRiskAmt = (Math.max(0, runningEquity) * recommendedRiskPct) / 100;
    const normalRiskAmt = (Math.max(0, runningEquity) * baseRiskPct) / 100;

    return {
      initialBalance,
      currentEquity: runningEquity,
      peakEquity,
      currentDdAmt,
      currentDdPct,
      maxDrawdownPct,
      recoveryGainPct,
      lossStreak,
      multiplier,
      modeLabel,
      modeTone,
      guidance,
      recommendedRiskPct,
      recommendedRiskAmt,
      normalRiskAmt,
      tradesCount: scopedTrades.length,
    };
  }, [accounts, trades, selectedAccountId, isDomestic, baseRiskPct]);

  const toneClasses = {
    emerald: {
      badge: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
      border: "border-t-emerald-500",
      text: "text-emerald-600 dark:text-emerald-400",
    },
    amber: {
      badge: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
      border: "border-t-amber-500",
      text: "text-amber-600 dark:text-amber-400",
    },
    orange: {
      badge: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20",
      border: "border-t-orange-500",
      text: "text-orange-600 dark:text-orange-400",
    },
    rose: {
      badge: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
      border: "border-t-rose-500",
      text: "text-rose-600 dark:text-rose-400",
    },
  }[stats.modeTone];

  return (
    <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
      <div className="p-4 sm:p-6 border-b border-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base sm:text-lg font-extrabold text-primary flex items-center gap-2">
              <i className="las la-life-ring text-blue-600 dark:text-blue-400 text-xl shrink-0" />
              Drawdown Recovery &amp; Auto-De-Risking Guide
            </h2>
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${toneClasses.badge}`}
            >
              {stats.modeLabel}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-secondary mt-1">
            Live drawdown from peak equity, exact % gain needed to recover, and dynamic position-risk sizing.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
          {accounts.length > 0 && (
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="bg-base border border-default rounded-xl px-3 h-9 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500 w-full sm:w-48"
            >
              <option value="ALL">
                All {isDomestic ? "Domestic" : "Global"} Accounts
              </option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1.5 bg-base border border-default rounded-xl p-1 w-full sm:w-auto">
            <span className="text-[10px] font-bold uppercase text-muted px-2 shrink-0">
              Base Risk:
            </span>
            <div className="grid grid-cols-4 gap-1 flex-1 sm:flex-initial">
              {[0.5, 1.0, 1.5, 2.0].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setBaseRiskPct(r)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer text-center ${
                    baseRiskPct === r
                      ? "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  {r}%
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-5">
        {/* 4 Live Drawdown KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-xl bg-base border border-subtle p-3.5 sm:p-4 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted block truncate">
              Peak Equity (HWM)
            </span>
            <p className="text-base sm:text-xl font-mono font-extrabold text-primary mt-1 truncate">
              {formatMoney(stats.peakEquity)}
            </p>
            <p className="text-[11px] font-mono text-secondary mt-0.5 truncate">
              Now: {formatMoney(stats.currentEquity)}
            </p>
          </div>

          <div className="rounded-xl bg-base border border-subtle p-3.5 sm:p-4 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted block truncate">
              Live Drawdown
            </span>
            <p
              className={`text-base sm:text-xl font-mono font-extrabold mt-1 truncate ${
                stats.currentDdPct > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              -{stats.currentDdPct.toFixed(2)}%
            </p>
            <p className="text-[11px] font-mono text-secondary mt-0.5 truncate">
              {stats.currentDdAmt > 0
                ? `-${formatMoney(stats.currentDdAmt)} from peak`
                : "At all-time peak"}
            </p>
          </div>

          <div className="rounded-xl bg-base border border-subtle p-3.5 sm:p-4 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted block truncate">
              Gain Needed to Recover
            </span>
            <p className="text-base sm:text-xl font-mono font-extrabold text-amber-600 dark:text-amber-400 mt-1 truncate">
              +{stats.recoveryGainPct.toFixed(2)}%
            </p>
            <p className="text-[11px] font-mono text-secondary mt-0.5 truncate">
              Max historical DD: -{stats.maxDrawdownPct.toFixed(1)}%
            </p>
          </div>

          <div
            className={`rounded-xl bg-base border border-subtle border-t-2 ${toneClasses.border} p-3.5 sm:p-4 min-w-0`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted block truncate">
              Recommended Risk / Trade
            </span>
            <p className={`text-base sm:text-xl font-mono font-extrabold mt-1 truncate ${toneClasses.text}`}>
              {stats.multiplier}× ({stats.recommendedRiskPct.toFixed(2)}%)
            </p>
            <p className="text-[11px] font-mono text-secondary mt-0.5 truncate">
              {formatMoney(stats.recommendedRiskAmt)} (vs {formatMoney(stats.normalRiskAmt)})
            </p>
          </div>
        </div>

        {/* Actionable Protocol Banner */}
        <div className="rounded-xl bg-base border border-default p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <i className={`las la-shield-alt text-xl shrink-0 mt-0.5 ${toneClasses.text}`} />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-primary">
                Auto-De-Risking Rule: {stats.modeLabel}
              </p>
              <p className="text-xs text-secondary mt-0.5">{stats.guidance}</p>
            </div>
          </div>
          {stats.lossStreak > 0 && (
            <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 shrink-0 self-start sm:self-center">
              {stats.lossStreak}L active streak
            </span>
          )}
        </div>

        {/* Asymmetric Recovery Reference Ladder */}
        <div className="space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
            Asymmetric Drawdown Recovery Math
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {RECOVERY_LADDER.map((step) => {
              const isNear =
                stats.currentDdPct > 0 &&
                Math.abs(stats.currentDdPct - step.dd) <= 2.5;
              return (
                <div
                  key={step.dd}
                  className={`rounded-xl p-3 border transition-colors ${
                    isNear
                      ? "bg-blue-500/10 border-blue-500/40"
                      : "bg-base border-subtle"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-mono font-bold">
                    <span className="text-rose-600 dark:text-rose-400">-{step.dd}%</span>
                    <span className="text-muted">→</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      +{step.gain.toFixed(1)}%
                    </span>
                  </div>
                  <p className="text-[10px] text-secondary mt-1 truncate">
                    {step.note}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
