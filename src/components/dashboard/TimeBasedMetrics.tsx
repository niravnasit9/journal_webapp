"use client";

import { useMemo, useState } from "react";
import { TradeDoc } from "@/lib/firebase/schema";
import {
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  isWithinInterval,
} from "date-fns";

interface TimeBasedMetricsProps {
  trades: TradeDoc[];
  isDomestic: boolean;
}

export default function TimeBasedMetrics({ trades, isDomestic }: TimeBasedMetricsProps) {
  const [combineYearly, setCombineYearly] = useState(false);

  const metrics = useMemo(() => {
    const now = new Date();
    const today = { start: startOfDay(now), end: endOfDay(now) };
    const thisWeek = {
      start: startOfWeek(now, { weekStartsOn: 1 }),
      end: endOfWeek(now, { weekStartsOn: 1 }),
    };
    const thisMonth = { start: startOfMonth(now), end: endOfMonth(now) };
    const thisYear = { start: startOfYear(now), end: endOfYear(now) };

    const result = {
      daily: 0,
      weekly: 0,
      monthly: 0,
      yearly: 0,
      yearlyIpo: 0,
      ipo: 0,
    };

    trades.forEach((trade) => {
      const tradeDate = new Date(trade.close_time);
      if (isNaN(tradeDate.getTime())) return;

      const pnl = isDomestic
        ? (trade as any).net_pnl ?? trade.profit_loss ?? 0
        : (trade.profit_loss || 0) - (trade.commission || 0);
      const isIpo = (trade as any).domestic_segment === "IPO";

      if (isIpo) {
        result.ipo += pnl;
        if (isWithinInterval(tradeDate, thisYear)) result.yearlyIpo += pnl;
      } else {
        if (isWithinInterval(tradeDate, today)) result.daily += pnl;
        if (isWithinInterval(tradeDate, thisWeek)) result.weekly += pnl;
        if (isWithinInterval(tradeDate, thisMonth)) result.monthly += pnl;
        if (isWithinInterval(tradeDate, thisYear)) result.yearly += pnl;
      }
    });

    return result;
  }, [trades, isDomestic]);

  const currencySymbol = isDomestic ? "₹" : "$";
  const formatMoney = (val: number) =>
    new Intl.NumberFormat(isDomestic ? "en-IN" : "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Math.abs(val));

  const MetricCard = ({ label, value }: { label: string; value: number }) => {
    const isProfit = value >= 0;
    return (
      <div
        className={`rounded-2xl bg-surface border border-default border-t-2 p-4 sm:p-5 ${
          isProfit ? "border-t-emerald-500" : "border-t-rose-500"
        }`}
      >
        <p className="text-[11px] text-muted uppercase font-bold tracking-wider">
          {label}
        </p>
        <p
          className={`text-xl sm:text-2xl font-extrabold font-mono mt-1.5 truncate ${
            isProfit
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400"
          }`}
        >
          {isProfit ? "+" : "-"}
          {currencySymbol}
          {formatMoney(value)}
        </p>
      </div>
    );
  };

  const yearlyTotal = metrics.yearly + (combineYearly && isDomestic ? metrics.yearlyIpo : 0);

  return (
    <div
      className={`grid grid-cols-2 ${
        isDomestic ? "lg:grid-cols-5" : "lg:grid-cols-4"
      } gap-4`}
    >
      <MetricCard label="Today" value={metrics.daily} />
      <MetricCard label="This Week" value={metrics.weekly} />
      <MetricCard label="This Month" value={metrics.monthly} />

      <div
        className={`rounded-2xl bg-surface border border-default border-t-2 p-4 sm:p-5 ${
          yearlyTotal >= 0 ? "border-t-emerald-500" : "border-t-rose-500"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-muted uppercase font-bold tracking-wider">
            This Year
          </p>
          {isDomestic && (
            <button
              type="button"
              onClick={() => setCombineYearly(!combineYearly)}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors cursor-pointer ${
                combineYearly
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-elevated border-subtle text-secondary hover:text-primary"
              }`}
              title="Include IPO profit in yearly total"
            >
              {combineYearly ? "+IPO" : "Trades"}
            </button>
          )}
        </div>
        <p
          className={`text-xl sm:text-2xl font-extrabold font-mono mt-1.5 truncate ${
            yearlyTotal >= 0
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400"
          }`}
        >
          {yearlyTotal >= 0 ? "+" : "-"}
          {currencySymbol}
          {formatMoney(yearlyTotal)}
        </p>
      </div>

      {isDomestic && <MetricCard label="IPO Profit" value={metrics.ipo} />}
    </div>
  );
}
