"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { useAuth } from "@/lib/firebase/authContext";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { useDemo } from "@/lib/demoContext";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { useUiStore } from "@/store/useUiStore";
import { FIB_ZONE_OPTIONS, LIQUIDITY_SWEEP_OPTIONS } from "@/config/strategies";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  ReferenceLine,
} from "recharts";

type DateRangeKey = "7D" | "30D" | "90D" | "ALL";
type AnalyticsTab = "performance" | "symbols" | "sessions" | "risk";

function getIstDateKey(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function getIstParts(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);

  const weekday = parts.find((p) => p.type === "weekday")?.value || "Mon";
  const hour = parseInt(parts.find((p) => p.type === "hour")?.value || "0", 10);
  const minute = parseInt(parts.find((p) => p.type === "minute")?.value || "0", 10);
  return { weekday, hour, minute, totalMins: hour * 60 + minute };
}

function formatDuration(mins: number): string {
  if (mins <= 0) return "< 1m";
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export default function AnalyticsOverview() {
  const { user } = useAuth();
  const { isDemoMode } = useDemo();
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  const [accounts, setAccounts] = useState<AccountDoc[]>([]);
  const [allTrades, setAllTrades] = useState<TradeDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
  const [dateRange, setDateRange] = useState<DateRangeKey>("ALL");
  const [selectedSymbol, setSelectedSymbol] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("performance");
  const [chartMode, setChartMode] = useState<"equity" | "daily">("equity");

  useEffect(() => {
    if (!user) {
      window.location.href = "/login";
      return;
    }

    const fetchData = async () => {
      try {
        setLoading(true);
        if (isDemoMode) {
          setAccounts(DEMO_ACCOUNTS);
          const demoTrades: TradeDoc[] = [];
          for (const acc of DEMO_ACCOUNTS) {
            demoTrades.push(...generateTradesForAccount(acc.id, 0, 30, 0.55, 1.0));
          }
          setAllTrades(demoTrades);
          return;
        }

        const accQ = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
        const accSnap = await getDocs(accQ);
        const fetchedAccounts = accSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AccountDoc));
        setAccounts(fetchedAccounts);

        const fetchedTrades: TradeDoc[] = [];
        for (const acc of fetchedAccounts) {
          const tQ = query(collection(db, "trades"), where("account_id", "==", acc.id));
          const tSnap = await getDocs(tQ);
          fetchedTrades.push(...tSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TradeDoc)));
        }
        setAllTrades(fetchedTrades);
      } catch (error) {
        console.error("Error fetching analytics data:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [user, isDemoMode]);

  const workspaceAccounts = useMemo(() => {
    return accounts.filter(
      (a) =>
        (isDomestic && a.market_type === "DOMESTIC") ||
        (!isDomestic && a.market_type !== "DOMESTIC")
    );
  }, [accounts, isDomestic]);

  const workspaceTrades = useMemo(() => {
    const accIds = new Set(workspaceAccounts.map((a) => a.id));
    return allTrades.filter((t) => accIds.has(t.account_id));
  }, [allTrades, workspaceAccounts]);

  const availableSymbols = useMemo(() => {
    const set = new Set<string>();
    workspaceTrades.forEach((t) => {
      if (t.symbol) set.add(t.symbol.toUpperCase());
    });
    return Array.from(set).sort();
  }, [workspaceTrades]);

  const getNetPnl = (t: TradeDoc) => {
    if (isDomestic) {
      return Number((t as any).net_pnl ?? t.profit_loss ?? 0);
    }
    return Number(t.profit_loss || 0) + Number(t.swap || 0) - Number(t.commission || 0);
  };

  const filteredTrades = useMemo(() => {
    const now = Date.now();
    const daysMap: Record<DateRangeKey, number> = { "7D": 7, "30D": 30, "90D": 90, ALL: 0 };
    const cutoff = daysMap[dateRange] > 0 ? now - daysMap[dateRange] * 24 * 60 * 60 * 1000 : 0;

    return workspaceTrades
      .filter((t) => {
        if (selectedAccountId !== "ALL" && t.account_id !== selectedAccountId) return false;
        if (selectedSymbol !== "ALL" && (t.symbol || "").toUpperCase() !== selectedSymbol) return false;
        if (cutoff > 0) {
          const ts = new Date(t.close_time || t.open_time).getTime();
          if (isNaN(ts) || ts < cutoff) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          new Date(a.close_time || a.open_time).getTime() -
          new Date(b.close_time || b.open_time).getTime()
      );
  }, [workspaceTrades, selectedAccountId, selectedSymbol, dateRange]);

  const startingBalance = useMemo(() => {
    if (selectedAccountId !== "ALL") {
      const acc = workspaceAccounts.find((a) => a.id === selectedAccountId);
      return Number(acc?.initial_balance || 0);
    }
    return workspaceAccounts.reduce((sum, a) => sum + Number(a.initial_balance || 0), 0);
  }, [workspaceAccounts, selectedAccountId]);

  // Core Analytics Engine (100% real trade calculations)
  const analytics = useMemo(() => {
    let totalPnl = 0;
    let wins = 0;
    let losses = 0;
    let breakeven = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let bestTrade = 0;
    let worstTrade = 0;

    let buyCount = 0;
    let buyWins = 0;
    let buyPnl = 0;
    let buyGrossWin = 0;
    let buyGrossLoss = 0;

    let sellCount = 0;
    let sellWins = 0;
    let sellPnl = 0;
    let sellGrossWin = 0;
    let sellGrossLoss = 0;

    let curWinStreak = 0;
    let curLossStreak = 0;
    let maxWinStreak = 0;
    let maxLossStreak = 0;

    let winHoldSum = 0;
    let winHoldCount = 0;
    let lossHoldSum = 0;
    let lossHoldCount = 0;

    const dailyMap = new Map<string, { date: string; pnl: number; trades: number; wins: number }>();
    const equityPoints: Array<{
      idx: number;
      label: string;
      symbol: string;
      direction: string;
      tradePnl: number;
      istTime: string;
      equity: number;
      pnl: number;
      drawdown: number;
      drawdownPct: number;
    }> = [];
    const symbolMap = new Map<
      string,
      { symbol: string; trades: number; wins: number; losses: number; pnl: number; grossWin: number; grossLoss: number; best: number; worst: number; holdMins: number; holdCount: number }
    >();

    const durationBuckets = [
      { key: "< 5m", min: 0, max: 5, trades: 0, wins: 0, pnl: 0 },
      { key: "5m - 15m", min: 5, max: 15, trades: 0, wins: 0, pnl: 0 },
      { key: "15m - 1h", min: 15, max: 60, trades: 0, wins: 0, pnl: 0 },
      { key: "1h - 4h", min: 60, max: 240, trades: 0, wins: 0, pnl: 0 },
      { key: "4h+", min: 240, max: Infinity, trades: 0, wins: 0, pnl: 0 },
    ];

    const sessionDefs = isDomestic
      ? [
          { key: "Morning (09:15 - 11:30 IST)", min: 555, max: 690, trades: 0, wins: 0, pnl: 0 },
          { key: "Midday (11:30 - 14:00 IST)", min: 690, max: 840, trades: 0, wins: 0, pnl: 0 },
          { key: "Closing (14:00 - 15:30 IST)", min: 840, max: 930, trades: 0, wins: 0, pnl: 0 },
          { key: "After Hours", min: -1, max: -1, trades: 0, wins: 0, pnl: 0 },
        ]
      : [
          { key: "Asian (05:30 - 13:30 IST)", min: 330, max: 810, trades: 0, wins: 0, pnl: 0 },
          { key: "London (13:30 - 18:30 IST)", min: 810, max: 1110, trades: 0, wins: 0, pnl: 0 },
          { key: "NY Overlap (18:30 - 22:30 IST)", min: 1110, max: 1350, trades: 0, wins: 0, pnl: 0 },
          { key: "Late NY (22:30 - 05:30 IST)", min: -1, max: -1, trades: 0, wins: 0, pnl: 0 },
        ];

    const weekdayOrder = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const weekdayMap = new Map<string, { day: string; trades: number; wins: number; pnl: number }>();
    weekdayOrder.forEach((d) => weekdayMap.set(d, { day: d, trades: 0, wins: 0, pnl: 0 }));

    const lotMap = new Map<string, { size: string; numeric: number; trades: number; wins: number; pnl: number }>();

    let runningPnl = 0;
    let peakEquity = startingBalance;
    let maxDrawdown = 0;
    let maxDrawdownPct = 0;

    filteredTrades.forEach((t, idx) => {
      const net = getNetPnl(t);
      totalPnl += net;
      runningPnl += net;

      if (net > 0) {
        wins++;
        grossProfit += net;
        if (net > bestTrade) bestTrade = net;
        curWinStreak++;
        curLossStreak = 0;
        if (curWinStreak > maxWinStreak) maxWinStreak = curWinStreak;
      } else if (net < 0) {
        losses++;
        grossLoss += Math.abs(net);
        if (net < worstTrade) worstTrade = net;
        curLossStreak++;
        curWinStreak = 0;
        if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
      } else {
        breakeven++;
      }

      // Direction split
      if (t.direction === "BUY") {
        buyCount++;
        buyPnl += net;
        if (net > 0) {
          buyWins++;
          buyGrossWin += net;
        } else if (net < 0) {
          buyGrossLoss += Math.abs(net);
        }
      } else {
        sellCount++;
        sellPnl += net;
        if (net > 0) {
          sellWins++;
          sellGrossWin += net;
        } else if (net < 0) {
          sellGrossLoss += Math.abs(net);
        }
      }

      // Equity & Drawdown
      const curEquity = startingBalance + runningPnl;
      if (curEquity > peakEquity) peakEquity = curEquity;
      const dd = Math.max(0, peakEquity - curEquity);
      const ddPct = peakEquity > 0 ? (dd / peakEquity) * 100 : 0;
      if (dd > maxDrawdown) maxDrawdown = dd;
      if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

      const dateKey = getIstDateKey(t.close_time || t.open_time);
      const istTimeStr = (() => {
        const d = new Date(t.close_time || t.open_time);
        if (isNaN(d.getTime())) return dateKey || "";
        return new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(d);
      })();

      equityPoints.push({
        idx: idx + 1,
        label: dateKey || `#${idx + 1}`,
        symbol: (t.symbol || "").toUpperCase(),
        direction: t.direction || "BUY",
        tradePnl: Number(net.toFixed(2)),
        istTime: istTimeStr,
        equity: Number(curEquity.toFixed(2)),
        pnl: Number(runningPnl.toFixed(2)),
        drawdown: Number((-dd).toFixed(2)),
        drawdownPct: Number((-ddPct).toFixed(2)),
      });

      // Daily aggregation
      if (dateKey) {
        const dRec = dailyMap.get(dateKey) || { date: dateKey, pnl: 0, trades: 0, wins: 0 };
        dRec.pnl += net;
        dRec.trades++;
        if (net > 0) dRec.wins++;
        dailyMap.set(dateKey, dRec);
      }

      // Duration
      const openTs = new Date(t.open_time).getTime();
      const closeTs = new Date(t.close_time).getTime();
      const holdMins = !isNaN(openTs) && !isNaN(closeTs) && closeTs >= openTs ? (closeTs - openTs) / 60000 : -1;
      if (holdMins >= 0) {
        if (net > 0) {
          winHoldSum += holdMins;
          winHoldCount++;
        } else if (net < 0) {
          lossHoldSum += holdMins;
          lossHoldCount++;
        }
        const bucket = durationBuckets.find((b) => holdMins >= b.min && holdMins < b.max);
        if (bucket) {
          bucket.trades++;
          if (net > 0) bucket.wins++;
          bucket.pnl += net;
        }
      }

      // Symbol breakdown
      const sym = (t.symbol || "UNKNOWN").toUpperCase();
      const sRec = symbolMap.get(sym) || {
        symbol: sym,
        trades: 0,
        wins: 0,
        losses: 0,
        pnl: 0,
        grossWin: 0,
        grossLoss: 0,
        best: -Infinity,
        worst: Infinity,
        holdMins: 0,
        holdCount: 0,
      };
      sRec.trades++;
      if (net > 0) {
        sRec.wins++;
        sRec.grossWin += net;
      } else if (net < 0) {
        sRec.losses++;
        sRec.grossLoss += Math.abs(net);
      }
      sRec.pnl += net;
      if (net > sRec.best) sRec.best = net;
      if (net < sRec.worst) sRec.worst = net;
      if (holdMins >= 0) {
        sRec.holdMins += holdMins;
        sRec.holdCount++;
      }
      symbolMap.set(sym, sRec);

      // IST Session & Weekday (based on entry time)
      const ist = getIstParts(t.open_time || t.close_time);
      if (ist) {
        const wRec = weekdayMap.get(ist.weekday);
        if (wRec) {
          wRec.trades++;
          if (net > 0) wRec.wins++;
          wRec.pnl += net;
        }

        const matchedSession = sessionDefs.find(
          (s) => s.min >= 0 && ist.totalMins >= s.min && ist.totalMins < s.max
        ) || sessionDefs[sessionDefs.length - 1];
        matchedSession.trades++;
        if (net > 0) matchedSession.wins++;
        matchedSession.pnl += net;
      }

      // Position / Lot size breakdown
      const rawSize = Number((t as any).quantity ?? t.lot_size ?? (t as any).lots ?? 0);
      const sizeKey = rawSize > 0 ? String(rawSize) : "N/A";
      const lRec = lotMap.get(sizeKey) || { size: sizeKey, numeric: rawSize, trades: 0, wins: 0, pnl: 0 };
      lRec.trades++;
      if (net > 0) lRec.wins++;
      lRec.pnl += net;
      lotMap.set(sizeKey, lRec);
    });

    const total = filteredTrades.length;
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;
    const avgWin = wins > 0 ? grossProfit / wins : 0;
    const avgLoss = losses > 0 ? grossLoss / losses : 0;
    const expectancy = total > 0 ? totalPnl / total : 0;
    const currentDrawdown = Math.max(0, peakEquity - (startingBalance + runningPnl));
    const recoveryFactor = maxDrawdown > 0 ? totalPnl / maxDrawdown : 0;

    const dailySeries = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const greenDays = dailySeries.filter((d) => d.pnl > 0).length;
    const bestDay = dailySeries.reduce((best, d) => (d.pnl > best.pnl ? d : best), { date: "-", pnl: -Infinity });
    const worstDay = dailySeries.reduce((worst, d) => (d.pnl < worst.pnl ? d : worst), { date: "-", pnl: Infinity });

    const symbolStats = Array.from(symbolMap.values())
      .map((s) => ({
        ...s,
        winRate: s.trades > 0 ? (s.wins / s.trades) * 100 : 0,
        profitFactor: s.grossLoss > 0 ? s.grossWin / s.grossLoss : s.grossWin > 0 ? 99 : 0,
        avgHold: s.holdCount > 0 ? s.holdMins / s.holdCount : 0,
      }))
      .sort((a, b) => b.pnl - a.pnl);

    const lotStats = Array.from(lotMap.values()).sort((a, b) => a.numeric - b.numeric);
    const weekdayStats = weekdayOrder.map((d) => weekdayMap.get(d)!);

    return {
      total,
      wins,
      losses,
      breakeven,
      totalPnl,
      winRate,
      profitFactor,
      grossProfit,
      grossLoss,
      avgWin,
      avgLoss,
      expectancy,
      bestTrade,
      worstTrade,
      buyCount,
      buyWinRate: buyCount > 0 ? (buyWins / buyCount) * 100 : 0,
      buyPnl,
      sellCount,
      sellWinRate: sellCount > 0 ? (sellWins / sellCount) * 100 : 0,
      sellPnl,
      currentStreak: curWinStreak > 0 ? `${curWinStreak}W` : curLossStreak > 0 ? `${curLossStreak}L` : "0",
      maxWinStreak,
      maxLossStreak,
      avgWinHold: winHoldCount > 0 ? winHoldSum / winHoldCount : 0,
      avgLossHold: lossHoldCount > 0 ? lossHoldSum / lossHoldCount : 0,
      equityPoints,
      dailySeries,
      greenDaysPct: dailySeries.length > 0 ? (greenDays / dailySeries.length) * 100 : 0,
      totalDays: dailySeries.length,
      bestDay: bestDay.pnl === -Infinity ? null : bestDay,
      worstDay: worstDay.pnl === Infinity ? null : worstDay,
      symbolStats,
      durationBuckets,
      sessionDefs,
      weekdayStats,
      lotStats,
      maxDrawdown,
      maxDrawdownPct,
      currentDrawdown,
      recoveryFactor,
    };
  }, [filteredTrades, startingBalance, isDomestic]);

  const formatMoney = (val: number) =>
    new Intl.NumberFormat(isDomestic ? "en-IN" : "en-US", {
      style: "currency",
      currency: isDomestic ? "INR" : "USD",
      minimumFractionDigits: 2,
    }).format(val);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[50vh]">
        <LoadingSpinner className="w-8 h-8" />
      </div>
    );
  }

  return (
    <div className="w-full space-y-5 sm:space-y-6 animate-in fade-in font-sans overflow-x-hidden">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-surface border border-default p-4 rounded-xl shadow-sm">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold text-primary tracking-tight flex items-center gap-2">
              <i className="las la-chart-bar text-blue-500 text-2xl"></i>
              Performance Analytics
            </h1>
            <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-elevated text-secondary border border-default">
              {isDomestic ? "Domestic Market" : "Global Markets"}
            </span>
          </div>
          <p className="text-xs text-secondary mt-0.5">
            Real execution metrics, symbol edge, holding duration, and IST session diagnostics
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
          {/* Date Range Pills */}
          <div className="grid grid-cols-4 sm:flex items-center bg-base border border-default rounded-lg p-0.5 w-full sm:w-auto">
            {(["7D", "30D", "90D", "ALL"] as DateRangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setDateRange(key)}
                className={`px-2.5 py-1.5 text-xs font-mono font-bold rounded-md transition-colors text-center ${
                  dateRange === key
                    ? "bg-blue-600 text-white"
                    : "text-secondary hover:text-primary"
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
            {/* Symbol Selector */}
            <select
              className="bg-base border border-default text-primary font-mono text-xs rounded-lg px-3 h-9 outline-none focus:border-blue-500 w-full sm:w-auto"
              value={selectedSymbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
            >
              <option value="ALL">All Symbols</option>
              {availableSymbols.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>

            {/* Account Selector */}
            <select
              className="bg-base border border-default text-primary font-mono text-xs rounded-lg px-3 h-9 outline-none focus:border-blue-500 w-full sm:w-auto sm:min-w-[170px]"
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
            >
              <option value="ALL">All {isDomestic ? "Domestic" : "Global"} Accounts</option>
              {workspaceAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.label}
                </option>
              ))}
            </select>
          </div>

          <Link
            href="/dashboard/ask-ai"
            className="h-9 px-3 bg-elevated hover:bg-base text-primary font-mono text-xs rounded-lg border border-default flex items-center justify-center gap-1.5 transition-colors w-full sm:w-auto"
          >
            <i className="las la-robot text-base text-blue-500"></i>
            <span>Ask AI</span>
          </Link>
        </div>
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-surface border border-default p-3.5 sm:p-4 rounded-xl shadow-sm min-w-0">
          <span className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1">
            Net P&amp;L
          </span>
          <span
            className={`text-lg sm:text-2xl font-bold font-mono block truncate ${
              analytics.totalPnl >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {analytics.totalPnl >= 0 ? "+" : ""}
            {formatMoney(analytics.totalPnl)}
          </span>
          <span className="block text-[11px] font-mono text-secondary mt-1 truncate">
            Expectancy: {analytics.expectancy >= 0 ? "+" : ""}
            {formatMoney(analytics.expectancy)} / trade
          </span>
        </div>

        <div className="bg-surface border border-default p-3.5 sm:p-4 rounded-xl shadow-sm min-w-0">
          <span className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1">
            Win Rate
          </span>
          <span className="text-lg sm:text-2xl font-bold font-mono text-primary block truncate">
            {analytics.winRate.toFixed(1)}%
          </span>
          <span className="block text-[11px] font-mono text-secondary mt-1">
            {analytics.wins}W • {analytics.losses}L ({analytics.total} trades)
          </span>
        </div>

        <div className="bg-surface border border-default p-3.5 sm:p-4 rounded-xl shadow-sm min-w-0">
          <span className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1">
            Profit Factor
          </span>
          <span
            className={`text-lg sm:text-2xl font-bold font-mono block truncate ${
              analytics.profitFactor >= 1.5
                ? "text-emerald-600 dark:text-emerald-400"
                : analytics.profitFactor >= 1
                  ? "text-primary"
                  : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {analytics.profitFactor >= 99 ? "∞" : analytics.profitFactor.toFixed(2)}
          </span>
          <span className="block text-[11px] font-mono text-secondary mt-1 truncate">
            +{formatMoney(analytics.grossProfit)} / -{formatMoney(analytics.grossLoss)}
          </span>
        </div>

        <div className="bg-surface border border-default p-3.5 sm:p-4 rounded-xl shadow-sm min-w-0">
          <span className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1">
            Avg Win / Avg Loss
          </span>
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <span className="text-sm sm:text-base font-bold font-mono text-emerald-600 dark:text-emerald-400">
              +{formatMoney(analytics.avgWin)}
            </span>
            <span className="text-xs text-muted">/</span>
            <span className="text-sm sm:text-base font-bold font-mono text-rose-600 dark:text-rose-400">
              -{formatMoney(analytics.avgLoss)}
            </span>
          </div>
          <span className="block text-[11px] font-mono text-secondary mt-1 truncate">
            Best: +{formatMoney(analytics.bestTrade)} • Worst: {formatMoney(analytics.worstTrade)}
          </span>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center border-b border-default gap-1 overflow-x-auto no-scrollbar">
        {[
          { id: "performance", label: "Performance & Equity" },
          { id: "symbols", label: "Symbols & Duration" },
          { id: "sessions", label: "Sessions & Days (IST)" },
          { id: "risk", label: "Risk & Drawdown" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as AnalyticsTab)}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? "border-blue-500 text-blue-600 dark:text-blue-400"
                : "border-transparent text-secondary hover:text-primary"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filteredTrades.length === 0 ? (
        <div className="bg-surface border border-default rounded-2xl p-10 text-center">
          <i className="las la-chart-line text-4xl text-muted mb-3"></i>
          <p className="text-base font-bold text-primary">No trades found for this filter</p>
          <p className="text-xs text-secondary mt-1">
            Log, import, or sync trades in your account to see real performance analytics.
          </p>
        </div>
      ) : (
        <>
          {/* TAB 1: PERFORMANCE & EQUITY */}
          {activeTab === "performance" && (
            <div className="space-y-6">
              {/* Equity / Daily Chart */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="text-base font-bold text-primary">
                      {chartMode === "equity" ? "Cumulative Equity Curve" : "Daily Net P&L (IST)"}
                    </h2>
                    <p className="text-xs text-secondary">
                      {chartMode === "equity"
                        ? `Starting baseline: ${formatMoney(startingBalance)}`
                        : `${analytics.totalDays} active trading days (${analytics.greenDaysPct.toFixed(0)}% profitable)`}
                    </p>
                  </div>
                  <div className="flex items-center bg-base border border-default rounded-lg p-0.5 self-start">
                    <button
                      type="button"
                      onClick={() => setChartMode("equity")}
                      className={`px-3 py-1 text-xs font-bold rounded-md transition-colors ${
                        chartMode === "equity" ? "bg-blue-600 text-white" : "text-secondary hover:text-primary"
                      }`}
                    >
                      Equity Curve
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartMode("daily")}
                      className={`px-3 py-1 text-xs font-bold rounded-md transition-colors ${
                        chartMode === "daily" ? "bg-blue-600 text-white" : "text-secondary hover:text-primary"
                      }`}
                    >
                      Daily P&amp;L
                    </button>
                  </div>
                </div>

                <div className="h-[280px] sm:h-[340px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {chartMode === "equity" ? (() => {
                      const vals = analytics.equityPoints.map((p) => p.equity);
                      const dMax = vals.length > 0 ? Math.max(...vals) : startingBalance;
                      const dMin = vals.length > 0 ? Math.min(...vals) : startingBalance;
                      const eqSplitOffset =
                        dMax <= startingBalance
                          ? 0
                          : dMin >= startingBalance
                          ? 1
                          : (dMax - startingBalance) / (dMax - dMin);

                      return (
                      <AreaChart data={analytics.equityPoints}>
                        <defs>
                          <linearGradient id="eqSplitStroke" x1="0" y1="0" x2="0" y2="1">
                            <stop offset={eqSplitOffset} stopColor="#10b981" stopOpacity={1} />
                            <stop offset={eqSplitOffset} stopColor="#f43f5e" stopOpacity={1} />
                          </linearGradient>
                          <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#10b981" stopOpacity={0.28} />
                            <stop offset={eqSplitOffset} stopColor="#10b981" stopOpacity={0.04} />
                            <stop offset={eqSplitOffset} stopColor="#f43f5e" stopOpacity={0.04} />
                            <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.28} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                        <XAxis
                          dataKey="idx"
                          tickFormatter={(v) => `#${v}`}
                          tick={{ fontSize: 11, fill: "#94a3b8" }}
                          minTickGap={24}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: "#94a3b8" }}
                          domain={["auto", "auto"]}
                          width={76}
                          tickFormatter={(v) =>
                            `${isDomestic ? "₹" : "$"}${Number(v).toLocaleString(isDomestic ? "en-IN" : "en-US", { maximumFractionDigits: 0 })}`
                          }
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload || !payload.length) return null;
                            const pt = payload[0].payload;
                            return (
                              <div className="bg-elevated border border-default rounded-xl px-3.5 py-2.5 shadow-md text-xs space-y-1">
                                <div className="flex items-center justify-between gap-4 font-bold text-primary">
                                  <span>Trade #{pt.idx} • {pt.symbol}</span>
                                  <span className={pt.direction === "BUY" ? "text-emerald-500" : "text-rose-500"}>
                                    {pt.direction}
                                  </span>
                                </div>
                                <div className="text-[11px] text-secondary">{pt.istTime} IST</div>
                                <div className="flex items-center justify-between gap-4 pt-1 border-t border-subtle font-mono">
                                  <span className="text-secondary">Trade P&amp;L:</span>
                                  <span className={pt.tradePnl >= 0 ? "text-emerald-500 font-bold" : "text-rose-500 font-bold"}>
                                    {pt.tradePnl >= 0 ? "+" : ""}{formatMoney(pt.tradePnl)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-4 font-mono">
                                  <span className="text-secondary">Equity:</span>
                                  <span className="text-primary font-bold">{formatMoney(pt.equity)}</span>
                                </div>
                              </div>
                            );
                          }}
                        />
                        {startingBalance > 0 && (
                          <ReferenceLine y={startingBalance} stroke="#64748b" strokeDasharray="4 4" />
                        )}
                        <Area
                          type="monotone"
                          dataKey="equity"
                          stroke="url(#eqSplitStroke)"
                          strokeWidth={2.5}
                          fill="url(#eqFill)"
                          activeDot={{ r: 5, fill: "#10b981", stroke: "#ffffff", strokeWidth: 2 }}
                        />
                      </AreaChart>
                      );
                    })() : (
                      <BarChart data={analytics.dailySeries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={20} />
                        <YAxis
                          tick={{ fontSize: 11, fill: "#94a3b8" }}
                          width={76}
                          tickFormatter={(v) =>
                            `${isDomestic ? "₹" : "$"}${Number(v).toLocaleString(isDomestic ? "en-IN" : "en-US", { maximumFractionDigits: 0 })}`
                          }
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--bg-elevated)",
                            borderColor: "var(--border-default)",
                            borderRadius: "0.75rem",
                            fontSize: "12px",
                          }}
                          formatter={(val: any) => [formatMoney(Number(val)), "Net P&L"]}
                        />
                        <ReferenceLine y={0} stroke="#64748b" />
                        <Bar dataKey="pnl" radius={[4, 4, 0, 0]}>
                          {analytics.dailySeries.map((entry, idx) => (
                            <Cell
                              key={idx}
                              fill={entry.pnl >= 0 ? "#10b981" : "#ef4444"}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Direction Split & Consistency */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                  <h3 className="text-sm font-bold text-primary uppercase tracking-wider">
                    Long vs Short Performance
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-base border border-default rounded-xl p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">BUY (Long)</span>
                        <span className="text-xs font-mono text-secondary">{analytics.buyCount} trades</span>
                      </div>
                      <p className={`text-xl font-bold font-mono ${analytics.buyPnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                        {analytics.buyPnl >= 0 ? "+" : ""}{formatMoney(analytics.buyPnl)}
                      </p>
                      <p className="text-xs text-secondary font-mono">Win Rate: {analytics.buyWinRate.toFixed(1)}%</p>
                    </div>
                    <div className="bg-base border border-default rounded-xl p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-rose-600 dark:text-rose-400">SELL (Short)</span>
                        <span className="text-xs font-mono text-secondary">{analytics.sellCount} trades</span>
                      </div>
                      <p className={`text-xl font-bold font-mono ${analytics.sellPnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                        {analytics.sellPnl >= 0 ? "+" : ""}{formatMoney(analytics.sellPnl)}
                      </p>
                      <p className="text-xs text-secondary font-mono">Win Rate: {analytics.sellWinRate.toFixed(1)}%</p>
                    </div>
                  </div>
                </div>

                <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                  <h3 className="text-sm font-bold text-primary uppercase tracking-wider">
                    Streaks &amp; Daily Extremes
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div className="bg-base border border-default rounded-xl p-3">
                      <span className="block text-muted uppercase text-[10px] font-bold">Current Streak</span>
                      <span className="text-lg font-bold font-mono text-primary mt-0.5 block">{analytics.currentStreak}</span>
                    </div>
                    <div className="bg-base border border-default rounded-xl p-3">
                      <span className="block text-muted uppercase text-[10px] font-bold">Max Win Streak</span>
                      <span className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 block">{analytics.maxWinStreak}</span>
                    </div>
                    <div className="bg-base border border-default rounded-xl p-3">
                      <span className="block text-muted uppercase text-[10px] font-bold">Max Loss Streak</span>
                      <span className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5 block">{analytics.maxLossStreak}</span>
                    </div>
                    <div className="bg-base border border-default rounded-xl p-3">
                      <span className="block text-muted uppercase text-[10px] font-bold">Best Day</span>
                      <span className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 block">
                        {analytics.bestDay ? formatMoney(analytics.bestDay.pnl) : "-"}
                      </span>
                      <span className="text-[10px] text-secondary">{analytics.bestDay?.date || ""}</span>
                    </div>
                    <div className="bg-base border border-default rounded-xl p-3">
                      <span className="block text-muted uppercase text-[10px] font-bold">Worst Day</span>
                      <span className="text-sm font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5 block">
                        {analytics.worstDay ? formatMoney(analytics.worstDay.pnl) : "-"}
                      </span>
                      <span className="text-[10px] text-secondary">{analytics.worstDay?.date || ""}</span>
                    </div>
                    <div className="bg-base border border-default rounded-xl p-3">
                      <span className="block text-muted uppercase text-[10px] font-bold">Profitable Days</span>
                      <span className="text-lg font-bold font-mono text-primary mt-0.5 block">
                        {analytics.greenDaysPct.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              {/* Liquidity Sweep & Fib Zone Execution Edge Breakdown */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-base font-bold text-primary">
                    Liquidity Sweep &amp; Fibonacci Zone Breakdown
                  </h2>
                  <p className="text-xs text-secondary">
                    Compare win rate and net P&amp;L across tagged price-action sweep types and Fib zones
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      By Liquidity Sweep Type
                    </span>
                    {LIQUIDITY_SWEEP_OPTIONS.map((opt) => {
                      const matched = filteredTrades.filter(
                        (t) => (t.sweep_type || "NONE") === opt.value
                      );
                      const mWins = matched.filter((t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return net > 0;
                      }).length;
                      const mPnl = matched.reduce((sum, t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return sum + net;
                      }, 0);
                      const mWr = matched.length > 0 ? (mWins / matched.length) * 100 : 0;
                      return (
                        <div
                          key={opt.value}
                          className="rounded-xl bg-base border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="font-sans font-semibold text-primary truncate">
                            {opt.label}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-secondary">
                              {matched.length}t · {mWr.toFixed(0)}%
                            </span>
                            <span
                              className={`font-bold ${
                                mPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mPnl >= 0 ? "+" : ""}
                              {formatMoney(mPnl)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      By Fibonacci Zone
                    </span>
                    {FIB_ZONE_OPTIONS.map((opt) => {
                      const matched = filteredTrades.filter(
                        (t) => (t.fib_zone || "NONE") === opt.value
                      );
                      const mWins = matched.filter((t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return net > 0;
                      }).length;
                      const mPnl = matched.reduce((sum, t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return sum + net;
                      }, 0);
                      const mWr = matched.length > 0 ? (mWins / matched.length) * 100 : 0;
                      return (
                        <div
                          key={opt.value}
                          className="rounded-xl bg-base border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="font-sans font-semibold text-primary truncate">
                            {opt.label}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-secondary">
                              {matched.length}t · {mWr.toFixed(0)}%
                            </span>
                            <span
                              className={`font-bold ${
                                mPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mPnl >= 0 ? "+" : ""}
                              {formatMoney(mPnl)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: SYMBOLS & DURATION */}
          {activeTab === "symbols" && (
            <div className="space-y-6">
              {/* Symbol P&L Chart */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-base font-bold text-primary">Net P&amp;L by Symbol</h2>
                  <p className="text-xs text-secondary">Compare profitability across traded instruments</p>
                </div>
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.symbolStats}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="symbol" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={64} />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const s = payload[0].payload;
                          return (
                            <div className="bg-elevated border border-default rounded-xl px-3.5 py-2.5 shadow-md text-xs space-y-1 font-mono">
                              <div className="font-bold text-primary">{s.symbol}</div>
                              <div className="text-secondary">{s.trades} trades • {s.winRate.toFixed(1)}% WR</div>
                              <div className={s.pnl >= 0 ? "text-emerald-500 font-bold" : "text-rose-500 font-bold"}>
                                {s.pnl >= 0 ? "+" : ""}{formatMoney(s.pnl)}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine y={0} stroke="#64748b" />
                      <Bar dataKey="pnl" radius={[4, 4, 0, 0]}>
                        {analytics.symbolStats.map((entry, idx) => (
                          <Cell key={idx} fill={entry.pnl >= 0 ? "#10b981" : "#ef4444"} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Symbol Breakdown Table */}
              <div className="bg-surface border border-default rounded-2xl overflow-hidden shadow-sm">
                <div className="p-4 sm:p-5 border-b border-default">
                  <h2 className="text-base font-bold text-primary">Symbol Breakdown</h2>
                  <p className="text-xs text-secondary">Ranked by Net P&amp;L</p>
                </div>

                {/* Mobile Cards */}
                <div className="sm:hidden divide-y divide-subtle">
                  {analytics.symbolStats.map((s) => (
                    <div key={s.symbol} className="p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-primary">{s.symbol}</span>
                        <span className={`font-mono font-bold text-sm ${s.pnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                          {s.pnl >= 0 ? "+" : ""}{formatMoney(s.pnl)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs text-secondary font-mono">
                        <span>{s.trades} trades</span>
                        <span>WR: {s.winRate.toFixed(0)}%</span>
                        <span>Avg: {formatDuration(s.avgHold)}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead className="bg-elevated/60 text-xs font-bold text-secondary uppercase tracking-wider border-b border-default">
                      <tr>
                        <th className="px-5 py-3">Symbol</th>
                        <th className="px-5 py-3">Trades</th>
                        <th className="px-5 py-3">Win Rate</th>
                        <th className="px-5 py-3">Profit Factor</th>
                        <th className="px-5 py-3">Avg Hold</th>
                        <th className="px-5 py-3 text-right">Net P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle">
                      {analytics.symbolStats.map((s) => (
                        <tr key={s.symbol} className="hover:bg-elevated/40 transition-colors">
                          <td className="px-5 py-3 font-bold text-primary">{s.symbol}</td>
                          <td className="px-5 py-3 font-mono text-secondary">{s.trades} ({s.wins}W/{s.losses}L)</td>
                          <td className="px-5 py-3 font-mono text-primary">{s.winRate.toFixed(1)}%</td>
                          <td className="px-5 py-3 font-mono text-secondary">{s.profitFactor >= 99 ? "∞" : s.profitFactor.toFixed(2)}</td>
                          <td className="px-5 py-3 font-mono text-secondary">{formatDuration(s.avgHold)}</td>
                          <td className={`px-5 py-3 text-right font-mono font-bold ${s.pnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                            {s.pnl >= 0 ? "+" : ""}{formatMoney(s.pnl)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Holding Duration Breakdown Chart */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-primary">Holding Duration vs P&amp;L</h2>
                    <p className="text-xs text-secondary">
                      Avg Win Hold: <strong className="text-emerald-600 dark:text-emerald-400">{formatDuration(analytics.avgWinHold)}</strong> • Avg Loss Hold:{" "}
                      <strong className="text-rose-600 dark:text-rose-400">{formatDuration(analytics.avgLossHold)}</strong>
                    </p>
                  </div>
                </div>
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.durationBuckets.map((b) => ({
                      ...b,
                      winRate: b.trades > 0 ? (b.wins / b.trades) * 100 : 0,
                      pnlVal: Number(b.pnl.toFixed(2)),
                    }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="key" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={64} />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const b = payload[0].payload;
                          return (
                            <div className="bg-elevated border border-default rounded-xl px-3.5 py-2.5 shadow-md text-xs space-y-1 font-mono">
                              <div className="font-bold text-primary">{b.key}</div>
                              <div className="text-secondary">{b.trades} trades • {b.winRate.toFixed(0)}% WR</div>
                              <div className={b.pnlVal >= 0 ? "text-emerald-500 font-bold" : "text-rose-500 font-bold"}>
                                {b.pnlVal >= 0 ? "+" : ""}{formatMoney(b.pnlVal)}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine y={0} stroke="#64748b" />
                      <Bar dataKey="pnlVal" radius={[4, 4, 0, 0]}>
                        {analytics.durationBuckets.map((entry, idx) => (
                          <Cell key={idx} fill={entry.pnl >= 0 ? "#10b981" : "#ef4444"} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              {/* Liquidity Sweep & Fib Zone Execution Edge Breakdown */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-base font-bold text-primary">
                    Liquidity Sweep &amp; Fibonacci Zone Breakdown
                  </h2>
                  <p className="text-xs text-secondary">
                    Compare win rate and net P&amp;L across tagged price-action sweep types and Fib zones
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      By Liquidity Sweep Type
                    </span>
                    {LIQUIDITY_SWEEP_OPTIONS.map((opt) => {
                      const matched = filteredTrades.filter(
                        (t) => (t.sweep_type || "NONE") === opt.value
                      );
                      const mWins = matched.filter((t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return net > 0;
                      }).length;
                      const mPnl = matched.reduce((sum, t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return sum + net;
                      }, 0);
                      const mWr = matched.length > 0 ? (mWins / matched.length) * 100 : 0;
                      return (
                        <div
                          key={opt.value}
                          className="rounded-xl bg-base border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="font-sans font-semibold text-primary truncate">
                            {opt.label}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-secondary">
                              {matched.length}t · {mWr.toFixed(0)}%
                            </span>
                            <span
                              className={`font-bold ${
                                mPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mPnl >= 0 ? "+" : ""}
                              {formatMoney(mPnl)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      By Fibonacci Zone
                    </span>
                    {FIB_ZONE_OPTIONS.map((opt) => {
                      const matched = filteredTrades.filter(
                        (t) => (t.fib_zone || "NONE") === opt.value
                      );
                      const mWins = matched.filter((t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return net > 0;
                      }).length;
                      const mPnl = matched.reduce((sum, t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return sum + net;
                      }, 0);
                      const mWr = matched.length > 0 ? (mWins / matched.length) * 100 : 0;
                      return (
                        <div
                          key={opt.value}
                          className="rounded-xl bg-base border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="font-sans font-semibold text-primary truncate">
                            {opt.label}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-secondary">
                              {matched.length}t · {mWr.toFixed(0)}%
                            </span>
                            <span
                              className={`font-bold ${
                                mPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mPnl >= 0 ? "+" : ""}
                              {formatMoney(mPnl)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: SESSIONS & DAYS (IST) */}
          {activeTab === "sessions" && (
            <div className="space-y-6">
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-base font-bold text-primary">Session Performance (IST UTC+5:30)</h2>
                  <p className="text-xs text-secondary">Grouped by trade entry time in Indian Standard Time</p>
                </div>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.sessionDefs.map((s) => ({
                      ...s,
                      shortName: s.key.split(" (")[0],
                      winRate: s.trades > 0 ? (s.wins / s.trades) * 100 : 0,
                      pnlVal: Number(s.pnl.toFixed(2)),
                    }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={64} />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const s = payload[0].payload;
                          return (
                            <div className="bg-elevated border border-default rounded-xl px-3.5 py-2.5 shadow-md text-xs space-y-1 font-mono">
                              <div className="font-bold text-primary">{s.key}</div>
                              <div className="text-secondary">{s.trades} trades • {s.winRate.toFixed(1)}% WR</div>
                              <div className={s.pnlVal >= 0 ? "text-emerald-500 font-bold" : "text-rose-500 font-bold"}>
                                {s.pnlVal >= 0 ? "+" : ""}{formatMoney(s.pnlVal)}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine y={0} stroke="#64748b" />
                      <Bar dataKey="pnlVal" radius={[4, 4, 0, 0]}>
                        {analytics.sessionDefs.map((entry, idx) => (
                          <Cell key={idx} fill={entry.pnl >= 0 ? "#10b981" : "#ef4444"} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <h2 className="text-base font-bold text-primary">Day of Week Performance (IST)</h2>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.weekdayStats}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="day" tick={{ fontSize: 12, fill: "#94a3b8" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={64} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--bg-elevated)",
                          borderColor: "var(--border-default)",
                          borderRadius: "0.75rem",
                          fontSize: "12px",
                        }}
                        formatter={(val: any) => [formatMoney(Number(val)), "Net P&L"]}
                      />
                      <ReferenceLine y={0} stroke="#64748b" />
                      <Bar dataKey="pnl" radius={[4, 4, 0, 0]}>
                        {analytics.weekdayStats.map((entry, idx) => (
                          <Cell key={idx} fill={entry.pnl >= 0 ? "#10b981" : "#ef4444"} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              {/* Liquidity Sweep & Fib Zone Execution Edge Breakdown */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-base font-bold text-primary">
                    Liquidity Sweep &amp; Fibonacci Zone Breakdown
                  </h2>
                  <p className="text-xs text-secondary">
                    Compare win rate and net P&amp;L across tagged price-action sweep types and Fib zones
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      By Liquidity Sweep Type
                    </span>
                    {LIQUIDITY_SWEEP_OPTIONS.map((opt) => {
                      const matched = filteredTrades.filter(
                        (t) => (t.sweep_type || "NONE") === opt.value
                      );
                      const mWins = matched.filter((t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return net > 0;
                      }).length;
                      const mPnl = matched.reduce((sum, t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return sum + net;
                      }, 0);
                      const mWr = matched.length > 0 ? (mWins / matched.length) * 100 : 0;
                      return (
                        <div
                          key={opt.value}
                          className="rounded-xl bg-base border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="font-sans font-semibold text-primary truncate">
                            {opt.label}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-secondary">
                              {matched.length}t · {mWr.toFixed(0)}%
                            </span>
                            <span
                              className={`font-bold ${
                                mPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mPnl >= 0 ? "+" : ""}
                              {formatMoney(mPnl)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      By Fibonacci Zone
                    </span>
                    {FIB_ZONE_OPTIONS.map((opt) => {
                      const matched = filteredTrades.filter(
                        (t) => (t.fib_zone || "NONE") === opt.value
                      );
                      const mWins = matched.filter((t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return net > 0;
                      }).length;
                      const mPnl = matched.reduce((sum, t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return sum + net;
                      }, 0);
                      const mWr = matched.length > 0 ? (mWins / matched.length) * 100 : 0;
                      return (
                        <div
                          key={opt.value}
                          className="rounded-xl bg-base border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="font-sans font-semibold text-primary truncate">
                            {opt.label}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-secondary">
                              {matched.length}t · {mWr.toFixed(0)}%
                            </span>
                            <span
                              className={`font-bold ${
                                mPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mPnl >= 0 ? "+" : ""}
                              {formatMoney(mPnl)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: RISK & DRAWDOWN */}
          {activeTab === "risk" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-surface border border-default p-4 rounded-xl shadow-sm">
                  <span className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1">
                    Max Drawdown
                  </span>
                  <span className="text-2xl font-bold font-mono text-rose-600 dark:text-rose-400">
                    -{formatMoney(analytics.maxDrawdown)}
                  </span>
                  <span className="block text-xs font-mono text-secondary mt-1">
                    {analytics.maxDrawdownPct > 0 ? `${analytics.maxDrawdownPct.toFixed(2)}% from peak` : "Realized peak-to-trough"}
                  </span>
                </div>
                <div className="bg-surface border border-default p-4 rounded-xl shadow-sm">
                  <span className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1">
                    Current Drawdown
                  </span>
                  <span className="text-2xl font-bold font-mono text-primary">
                    -{formatMoney(analytics.currentDrawdown)}
                  </span>
                  <span className="block text-xs font-mono text-secondary mt-1">
                    Distance below peak equity
                  </span>
                </div>
                <div className="bg-surface border border-default p-4 rounded-xl shadow-sm">
                  <span className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1">
                    Recovery Factor
                  </span>
                  <span className="text-2xl font-bold font-mono text-primary">
                    {analytics.recoveryFactor.toFixed(2)}
                  </span>
                  <span className="block text-xs font-mono text-secondary mt-1">
                    Net P&amp;L / Max Drawdown
                  </span>
                </div>
              </div>

              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm">
                <h2 className="text-base font-bold text-primary mb-4">Drawdown Curve</h2>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analytics.equityPoints}>
                      <defs>
                        <linearGradient id="ddFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#ef4444" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="idx" tickFormatter={(v) => `#${v}`} tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={24} />
                      <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={64} />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const pt = payload[0].payload;
                          return (
                            <div className="bg-elevated border border-default rounded-xl px-3.5 py-2.5 shadow-md text-xs space-y-1">
                              <div className="font-bold text-primary">
                                Trade #{pt.idx} • {pt.symbol} ({pt.direction})
                              </div>
                              <div className="text-[11px] text-secondary">{pt.istTime} IST</div>
                              <div className="flex items-center justify-between gap-4 pt-1 border-t border-subtle font-mono">
                                <span className="text-secondary">Drawdown:</span>
                                <span className="text-rose-500 font-bold">{formatMoney(pt.drawdown)}</span>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine y={0} stroke="#64748b" />
                      <Area type="monotone" dataKey="drawdown" stroke="#ef4444" strokeWidth={2} fill="url(#ddFill)" activeDot={{ r: 5, fill: "#ef4444", stroke: "#ffffff", strokeWidth: 2 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Position Size / Lot Consistency Chart */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-base font-bold text-primary">Position Size / Lot Consistency</h2>
                  <p className="text-xs text-secondary">Net P&amp;L across your traded lot sizes</p>
                </div>
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.lotStats.map((l) => ({
                      ...l,
                      label: `${l.size} ${isDomestic ? "qty" : "lots"}`,
                      winRate: l.trades > 0 ? (l.wins / l.trades) * 100 : 0,
                      pnlVal: Number(l.pnl.toFixed(2)),
                    }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={64} />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const l = payload[0].payload;
                          return (
                            <div className="bg-elevated border border-default rounded-xl px-3.5 py-2.5 shadow-md text-xs space-y-1 font-mono">
                              <div className="font-bold text-primary">{l.label}</div>
                              <div className="text-secondary">{l.trades} trades • {l.winRate.toFixed(0)}% WR</div>
                              <div className={l.pnlVal >= 0 ? "text-emerald-500 font-bold" : "text-rose-500 font-bold"}>
                                {l.pnlVal >= 0 ? "+" : ""}{formatMoney(l.pnlVal)}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine y={0} stroke="#64748b" />
                      <Bar dataKey="pnlVal" radius={[4, 4, 0, 0]}>
                        {analytics.lotStats.map((entry, idx) => (
                          <Cell key={idx} fill={entry.pnl >= 0 ? "#10b981" : "#ef4444"} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              {/* Liquidity Sweep & Fib Zone Execution Edge Breakdown */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-base font-bold text-primary">
                    Liquidity Sweep &amp; Fibonacci Zone Breakdown
                  </h2>
                  <p className="text-xs text-secondary">
                    Compare win rate and net P&amp;L across tagged price-action sweep types and Fib zones
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      By Liquidity Sweep Type
                    </span>
                    {LIQUIDITY_SWEEP_OPTIONS.map((opt) => {
                      const matched = filteredTrades.filter(
                        (t) => (t.sweep_type || "NONE") === opt.value
                      );
                      const mWins = matched.filter((t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return net > 0;
                      }).length;
                      const mPnl = matched.reduce((sum, t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return sum + net;
                      }, 0);
                      const mWr = matched.length > 0 ? (mWins / matched.length) * 100 : 0;
                      return (
                        <div
                          key={opt.value}
                          className="rounded-xl bg-base border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="font-sans font-semibold text-primary truncate">
                            {opt.label}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-secondary">
                              {matched.length}t · {mWr.toFixed(0)}%
                            </span>
                            <span
                              className={`font-bold ${
                                mPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mPnl >= 0 ? "+" : ""}
                              {formatMoney(mPnl)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      By Fibonacci Zone
                    </span>
                    {FIB_ZONE_OPTIONS.map((opt) => {
                      const matched = filteredTrades.filter(
                        (t) => (t.fib_zone || "NONE") === opt.value
                      );
                      const mWins = matched.filter((t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return net > 0;
                      }).length;
                      const mPnl = matched.reduce((sum, t) => {
                        const net = isDomestic
                          ? (t as any).net_pnl ?? t.profit_loss ?? 0
                          : (t.profit_loss || 0) - (t.commission || 0);
                        return sum + net;
                      }, 0);
                      const mWr = matched.length > 0 ? (mWins / matched.length) * 100 : 0;
                      return (
                        <div
                          key={opt.value}
                          className="rounded-xl bg-base border border-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="font-sans font-semibold text-primary truncate">
                            {opt.label}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-secondary">
                              {matched.length}t · {mWr.toFixed(0)}%
                            </span>
                            <span
                              className={`font-bold ${
                                mPnl >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mPnl >= 0 ? "+" : ""}
                              {formatMoney(mPnl)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
