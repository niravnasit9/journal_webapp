"use client";

import { Fragment, useState, useEffect, useMemo } from "react";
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
  const [durationFilter, setDurationFilter] = useState<"ALL" | "PROFITABLE" | "LOSS">("ALL");
  const [durationSort, setDurationSort] = useState<"TIME" | "BEST_PNL" | "WORST_PNL" | "WIN_RATE" | "TRADES">("TIME");
  const [hourFilter, setHourFilter] = useState<"ALL" | "PROFITABLE" | "LOSS">("ALL");
  const [hourSort, setHourSort] = useState<"TIME" | "BEST_PNL" | "WORST_PNL" | "WIN_RATE" | "TRADES">("TIME");
  const [expandedDurationKey, setExpandedDurationKey] = useState<string | null>(null);
  const [expandedHourKey, setExpandedHourKey] = useState<number | null>(null);
  const [drillFilter, setDrillFilter] = useState<"ALL" | "WINS" | "LOSSES">("ALL");
  const [drillSort, setDrillSort] = useState<"RECENT" | "BEST" | "WORST" | "HOLD">("RECENT");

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

    type DrillTradeItem = {
      id: string;
      symbol: string;
      direction: string;
      net: number;
      holdMins: number;
      openTime: string;
      closeTime: string;
      size: number;
    };

    const durationBuckets: Array<{
      key: string;
      min: number;
      max: number;
      trades: number;
      wins: number;
      losses: number;
      pnl: number;
      grossWin: number;
      grossLoss: number;
      bestTrade: number;
      worstTrade: number;
      items: DrillTradeItem[];
    }> = [
      { key: "< 1m", min: 0, max: 1, trades: 0, wins: 0, losses: 0, pnl: 0, grossWin: 0, grossLoss: 0, bestTrade: -Infinity, worstTrade: Infinity, items: [] },
      { key: "1m - 5m", min: 1, max: 5, trades: 0, wins: 0, losses: 0, pnl: 0, grossWin: 0, grossLoss: 0, bestTrade: -Infinity, worstTrade: Infinity, items: [] },
      { key: "5m - 15m", min: 5, max: 15, trades: 0, wins: 0, losses: 0, pnl: 0, grossWin: 0, grossLoss: 0, bestTrade: -Infinity, worstTrade: Infinity, items: [] },
      { key: "15m - 30m", min: 15, max: 30, trades: 0, wins: 0, losses: 0, pnl: 0, grossWin: 0, grossLoss: 0, bestTrade: -Infinity, worstTrade: Infinity, items: [] },
      { key: "30m - 1h", min: 30, max: 60, trades: 0, wins: 0, losses: 0, pnl: 0, grossWin: 0, grossLoss: 0, bestTrade: -Infinity, worstTrade: Infinity, items: [] },
      { key: "1h - 4h", min: 60, max: 240, trades: 0, wins: 0, losses: 0, pnl: 0, grossWin: 0, grossLoss: 0, bestTrade: -Infinity, worstTrade: Infinity, items: [] },
      { key: "4h - 24h", min: 240, max: 1440, trades: 0, wins: 0, losses: 0, pnl: 0, grossWin: 0, grossLoss: 0, bestTrade: -Infinity, worstTrade: Infinity, items: [] },
      { key: "1d+", min: 1440, max: Infinity, trades: 0, wins: 0, losses: 0, pnl: 0, grossWin: 0, grossLoss: 0, bestTrade: -Infinity, worstTrade: Infinity, items: [] },
    ];

    const hourlyMap = new Map<
      number,
      {
        hour: number;
        label: string;
        trades: number;
        wins: number;
        losses: number;
        pnl: number;
        grossWin: number;
        grossLoss: number;
        bestTrade: number;
        worstTrade: number;
        items: DrillTradeItem[];
      }
    >();
    for (let h = 0; h < 24; h++) {
      const hStr = String(h).padStart(2, "0");
      hourlyMap.set(h, {
        hour: h,
        label: `${hStr}:00`,
        trades: 0,
        wins: 0,
        losses: 0,
        pnl: 0,
        grossWin: 0,
        grossLoss: 0,
        bestTrade: -Infinity,
        worstTrade: Infinity,
        items: [],
      });
    }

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
          if (net > 0) {
            bucket.wins++;
            bucket.grossWin += net;
          } else if (net < 0) {
            bucket.losses++;
            bucket.grossLoss += Math.abs(net);
          }
          bucket.pnl += net;
          if (net > bucket.bestTrade) bucket.bestTrade = net;
          if (net < bucket.worstTrade) bucket.worstTrade = net;
          bucket.items.push({
            id: t.id,
            symbol: (t.symbol || "UNKNOWN").toUpperCase(),
            direction: t.direction || "BUY",
            net,
            holdMins,
            openTime: t.open_time || "",
            closeTime: t.close_time || t.open_time || "",
            size: Number((t as any).quantity ?? t.lot_size ?? (t as any).lots ?? 0),
          });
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

        const hRec = hourlyMap.get(ist.hour % 24);
        if (hRec) {
          hRec.trades++;
          if (net > 0) {
            hRec.wins++;
            hRec.grossWin += net;
          } else if (net < 0) {
            hRec.losses++;
            hRec.grossLoss += Math.abs(net);
          }
          hRec.pnl += net;
          if (net > hRec.bestTrade) hRec.bestTrade = net;
          if (net < hRec.worstTrade) hRec.worstTrade = net;
          hRec.items.push({
            id: t.id,
            symbol: (t.symbol || "UNKNOWN").toUpperCase(),
            direction: t.direction || "BUY",
            net,
            holdMins: holdMins >= 0 ? holdMins : 0,
            openTime: t.open_time || "",
            closeTime: t.close_time || t.open_time || "",
            size: Number((t as any).quantity ?? t.lot_size ?? (t as any).lots ?? 0),
          });
        }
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
    const durationStats = durationBuckets.map((b) => ({
      ...b,
      winRate: b.trades > 0 ? (b.wins / b.trades) * 100 : 0,
      avgPnl: b.trades > 0 ? b.pnl / b.trades : 0,
      profitFactor: b.grossLoss > 0 ? b.grossWin / b.grossLoss : b.grossWin > 0 ? 99 : 0,
    }));
    const activeDurations = durationStats.filter((d) => d.trades > 0);
    const bestDuration =
      activeDurations.length > 0
        ? activeDurations.reduce((best, d) => (d.pnl > best.pnl ? d : best), activeDurations[0])
        : null;
    const worstDuration =
      activeDurations.length > 0
        ? activeDurations.reduce((worst, d) => (d.pnl < worst.pnl ? d : worst), activeDurations[0])
        : null;

    const hourlyStats = Array.from(hourlyMap.values())
      .filter((h) => h.trades > 0)
      .map((h) => ({
        ...h,
        winRate: h.trades > 0 ? (h.wins / h.trades) * 100 : 0,
        avgPnl: h.trades > 0 ? h.pnl / h.trades : 0,
      }));
    const bestHour =
      hourlyStats.length > 0
        ? hourlyStats.reduce((best, h) => (h.pnl > best.pnl ? h : best), hourlyStats[0])
        : null;
    const worstHour =
      hourlyStats.length > 0
        ? hourlyStats.reduce((worst, h) => (h.pnl < worst.pnl ? h : worst), hourlyStats[0])
        : null;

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
      durationBuckets: durationStats,
      bestDuration,
      worstDuration,
      hourlyStats,
      bestHour,
      worstHour,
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

  const filteredDurations = useMemo(() => {
    let list = analytics.durationBuckets.filter((b) => {
      if (durationFilter === "PROFITABLE") return b.trades > 0 && b.pnl > 0;
      if (durationFilter === "LOSS") return b.trades > 0 && b.pnl < 0;
      return true;
    });
    if (durationSort === "BEST_PNL") list = [...list].sort((a, b) => b.pnl - a.pnl);
    else if (durationSort === "WORST_PNL") list = [...list].sort((a, b) => a.pnl - b.pnl);
    else if (durationSort === "WIN_RATE") list = [...list].sort((a, b) => b.winRate - a.winRate || b.trades - a.trades);
    else if (durationSort === "TRADES") list = [...list].sort((a, b) => b.trades - a.trades);
    return list;
  }, [analytics.durationBuckets, durationFilter, durationSort]);

  const filteredHours = useMemo(() => {
    let list = analytics.hourlyStats.filter((h) => {
      if (hourFilter === "PROFITABLE") return h.pnl > 0;
      if (hourFilter === "LOSS") return h.pnl < 0;
      return true;
    });
    if (hourSort === "BEST_PNL") list = [...list].sort((a, b) => b.pnl - a.pnl);
    else if (hourSort === "WORST_PNL") list = [...list].sort((a, b) => a.pnl - b.pnl);
    else if (hourSort === "WIN_RATE") list = [...list].sort((a, b) => b.winRate - a.winRate || b.trades - a.trades);
    else if (hourSort === "TRADES") list = [...list].sort((a, b) => b.trades - a.trades);
    return list;
  }, [analytics.hourlyStats, hourFilter, hourSort]);

  const renderInlineTradeList = (
    items: Array<{
      id: string;
      symbol: string;
      direction: string;
      net: number;
      holdMins: number;
      openTime: string;
      closeTime: string;
      size: number;
    }>
  ) => {
    const bestItem =
      items.length > 0 ? items.reduce((b, it) => (it.net > b.net ? it : b), items[0]) : null;
    const worstItem =
      items.length > 0 ? items.reduce((w, it) => (it.net < w.net ? it : w), items[0]) : null;

    let list = items.filter((it) => {
      if (drillFilter === "WINS") return it.net > 0;
      if (drillFilter === "LOSSES") return it.net < 0;
      return true;
    });
    if (drillSort === "BEST") list = [...list].sort((a, b) => b.net - a.net);
    else if (drillSort === "WORST") list = [...list].sort((a, b) => a.net - b.net);
    else if (drillSort === "HOLD") list = [...list].sort((a, b) => b.holdMins - a.holdMins);
    else {
      list = [...list].sort(
        (a, b) =>
          new Date(b.closeTime || b.openTime).getTime() -
          new Date(a.closeTime || a.openTime).getTime()
      );
    }

    const formatIstShort = (iso?: string) => {
      if (!iso) return "—";
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(d);
    };

    return (
      <div className="rounded-xl bg-base border border-default overflow-hidden shadow-inner">
        {(bestItem || worstItem) && (
          <div className="p-3 border-b border-subtle grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-elevated/30">
            {bestItem && (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-extrabold uppercase text-emerald-600 dark:text-emerald-400 block">
                    Best Trade
                  </span>
                  <span className="text-xs font-bold text-primary truncate block">
                    {bestItem.symbol} ({bestItem.direction}) • Held: {formatDuration(bestItem.holdMins)}
                  </span>
                </div>
                <span className="text-xs font-extrabold font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
                  {bestItem.net >= 0 ? "+" : ""}{formatMoney(bestItem.net)}
                </span>
              </div>
            )}
            {worstItem && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-extrabold uppercase text-rose-600 dark:text-rose-400 block">
                    Worst Trade
                  </span>
                  <span className="text-xs font-bold text-primary truncate block">
                    {worstItem.symbol} ({worstItem.direction}) • Held: {formatDuration(worstItem.holdMins)}
                  </span>
                </div>
                <span className="text-xs font-extrabold font-mono text-rose-600 dark:text-rose-400 shrink-0">
                  {worstItem.net >= 0 ? "+" : ""}{formatMoney(worstItem.net)}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="px-3 py-2 border-b border-subtle flex flex-wrap items-center justify-between gap-2 bg-surface/60">
          <div className="inline-flex bg-base border border-default rounded-lg p-0.5 text-[11px] font-bold">
            {([
              { id: "ALL", label: `All (${items.length})` },
              { id: "WINS", label: "Wins" },
              { id: "LOSSES", label: "Losses" },
            ] as const).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDrillFilter(f.id)}
                className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  drillFilter === f.id ? "bg-blue-600 text-white" : "text-secondary hover:text-primary"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <select
            value={drillSort}
            onChange={(e) => setDrillSort(e.target.value as any)}
            className="bg-base border border-default rounded-lg px-2 py-1 text-[11px] font-bold text-primary focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="RECENT">Sort: Newest</option>
            <option value="BEST">Sort: Best P&amp;L</option>
            <option value="WORST">Sort: Worst P&amp;L</option>
            <option value="HOLD">Sort: Longest Hold</option>
          </select>
        </div>

        <div className="max-h-72 overflow-y-auto divide-y divide-subtle">
          {list.length === 0 ? (
            <div className="p-4 text-center text-xs text-secondary">No trades match this filter.</div>
          ) : (
            list.map((it, idx) => (
              <div
                key={`${it.id}-${idx}`}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-elevated/30 transition-colors"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-xs text-primary">{it.symbol}</span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                        it.direction === "BUY"
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                          : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25"
                      }`}
                    >
                      {it.direction}
                    </span>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25">
                      Held: {formatDuration(it.holdMins)}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-secondary truncate">
                    {formatIstShort(it.openTime)} → {formatIstShort(it.closeTime)} IST
                    {it.size > 0 ? ` • ${isDomestic ? `${it.size} qty` : `${it.size} lots`}` : ""}
                  </p>
                </div>
                <span
                  className={`font-mono font-extrabold text-xs shrink-0 ${
                    it.net >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {it.net >= 0 ? "+" : ""}{formatMoney(it.net)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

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

              {/* Holding Duration Breakdown Chart & Table */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-primary">Holding Duration vs Wins &amp; P&amp;L</h2>
                    <p className="text-xs text-secondary mt-0.5">
                      Avg Win Hold: <strong className="text-emerald-600 dark:text-emerald-400">{formatDuration(analytics.avgWinHold)}</strong> • Avg Loss Hold:{" "}
                      <strong className="text-rose-600 dark:text-rose-400">{formatDuration(analytics.avgLossHold)}</strong>
                    </p>
                  </div>

                  {/* Filter & Sort Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex bg-base border border-default rounded-xl p-0.5 text-[11px] font-bold">
                      {([
                        { id: "ALL", label: "All" },
                        { id: "PROFITABLE", label: "Profitable" },
                        { id: "LOSS", label: "Loss" },
                      ] as const).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setDurationFilter(f.id)}
                          className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                            durationFilter === f.id
                              ? "bg-blue-600 text-white"
                              : "text-secondary hover:text-primary"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <select
                      value={durationSort}
                      onChange={(e) => setDurationSort(e.target.value as any)}
                      className="bg-base border border-default rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-primary focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="TIME">Sort: Duration</option>
                      <option value="BEST_PNL">Sort: Best P&amp;L</option>
                      <option value="WORST_PNL">Sort: Worst P&amp;L</option>
                      <option value="WIN_RATE">Sort: Highest Win Rate</option>
                      <option value="TRADES">Sort: Most Trades</option>
                    </select>
                  </div>
                </div>

                {/* Top Best vs Worst Duration Summary */}
                {(analytics.bestDuration || analytics.worstDuration) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {analytics.bestDuration && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                            Best Duration
                          </span>
                          <span className="text-sm sm:text-base font-extrabold font-mono text-primary">
                            {analytics.bestDuration.key}
                          </span>
                          <span className="text-[11px] text-secondary block font-mono">
                            {analytics.bestDuration.wins}W / {analytics.bestDuration.losses}L • {analytics.bestDuration.winRate.toFixed(0)}% WR
                          </span>
                        </div>
                        <span className="text-sm sm:text-base font-extrabold font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
                          {analytics.bestDuration.pnl >= 0 ? "+" : ""}{formatMoney(analytics.bestDuration.pnl)}
                        </span>
                      </div>
                    )}
                    {analytics.worstDuration && (
                      <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400 block">
                            Worst Duration
                          </span>
                          <span className="text-sm sm:text-base font-extrabold font-mono text-primary">
                            {analytics.worstDuration.key}
                          </span>
                          <span className="text-[11px] text-secondary block font-mono">
                            {analytics.worstDuration.wins}W / {analytics.worstDuration.losses}L • {analytics.worstDuration.winRate.toFixed(0)}% WR
                          </span>
                        </div>
                        <span className="text-sm sm:text-base font-extrabold font-mono text-rose-600 dark:text-rose-400 shrink-0">
                          {analytics.worstDuration.pnl >= 0 ? "+" : ""}{formatMoney(analytics.worstDuration.pnl)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={filteredDurations.map((b) => ({
                      ...b,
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
                              <div className="text-secondary">
                                {b.trades} trades ({b.wins}W / {b.losses}L) • {b.winRate.toFixed(0)}% WR
                              </div>
                              <div className="text-secondary">Avg: {b.avgPnl >= 0 ? "+" : ""}{formatMoney(b.avgPnl)}</div>
                              <div className={b.pnlVal >= 0 ? "text-emerald-500 font-bold" : "text-rose-500 font-bold"}>
                                Net: {b.pnlVal >= 0 ? "+" : ""}{formatMoney(b.pnlVal)}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine y={0} stroke="#64748b" />
                      <Bar dataKey="pnlVal" radius={[4, 4, 0, 0]}>
                        {filteredDurations.map((entry, idx) => (
                          <Cell key={idx} fill={entry.pnl >= 0 ? "#10b981" : "#ef4444"} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Detailed Duration Breakdown (Mobile Cards + Desktop Table) */}
                <div className="sm:hidden space-y-2.5">
                  {filteredDurations
                    .filter((b) => durationFilter !== "ALL" || b.trades > 0)
                    .map((b) => {
                      const isExpanded = expandedDurationKey === b.key;
                      return (
                        <div key={b.key} className="space-y-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (b.trades === 0) return;
                              if (isExpanded) {
                                setExpandedDurationKey(null);
                              } else {
                                setDrillFilter("ALL");
                                setDrillSort("RECENT");
                                setExpandedDurationKey(b.key);
                              }
                            }}
                            className={`w-full text-left rounded-xl bg-base border p-3 space-y-2 cursor-pointer transition-colors ${
                              isExpanded ? "border-blue-500 ring-1 ring-blue-500/30" : "border-subtle hover:border-blue-500/50"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-bold text-sm text-primary flex items-center gap-1.5">
                                {b.key}
                                <i className={`las ${isExpanded ? "la-angle-up" : "la-angle-down"} text-xs text-blue-500`} />
                              </span>
                              <span className={`font-mono font-bold text-sm ${b.pnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                                {b.pnl >= 0 ? "+" : ""}{formatMoney(b.pnl)}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-xs font-mono text-secondary">
                              <span>{b.wins}W / {b.losses}L ({b.trades})</span>
                              <span>WR: {b.winRate.toFixed(0)}%</span>
                              <span>PF: {b.profitFactor >= 99 ? "∞" : b.profitFactor.toFixed(2)}</span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] font-mono pt-1 border-t border-subtle">
                              <span className="text-emerald-600 dark:text-emerald-400">
                                Best: {b.bestTrade === -Infinity ? "—" : `${b.bestTrade >= 0 ? "+" : ""}${formatMoney(b.bestTrade)}`}
                              </span>
                              <span className="text-rose-600 dark:text-rose-400">
                                Worst: {b.worstTrade === Infinity ? "—" : `${b.worstTrade >= 0 ? "+" : ""}${formatMoney(b.worstTrade)}`}
                              </span>
                            </div>
                          </button>
                          {isExpanded && renderInlineTradeList(b.items)}
                        </div>
                      );
                    })}
                </div>

                <div className="hidden sm:block overflow-x-auto rounded-xl border border-subtle">
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="bg-elevated/60 text-[11px] font-bold text-secondary uppercase tracking-wider border-b border-default">
                      <tr>
                        <th className="px-4 py-2.5">Hold Duration</th>
                        <th className="px-4 py-2.5">Trades</th>
                        <th className="px-4 py-2.5">Wins / Losses</th>
                        <th className="px-4 py-2.5">Win Rate</th>
                        <th className="px-4 py-2.5">Best Trade</th>
                        <th className="px-4 py-2.5">Worst Trade</th>
                        <th className="px-4 py-2.5">Avg P&amp;L</th>
                        <th className="px-4 py-2.5">Profit Factor</th>
                        <th className="px-4 py-2.5 text-right">Net P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle font-mono">
                      {filteredDurations.map((b) => {
                        const isExpanded = expandedDurationKey === b.key;
                        return (
                          <Fragment key={b.key}>
                            <tr
                              onClick={() => {
                                if (b.trades === 0) return;
                                if (isExpanded) {
                                  setExpandedDurationKey(null);
                                } else {
                                  setDrillFilter("ALL");
                                  setDrillSort("RECENT");
                                  setExpandedDurationKey(b.key);
                                }
                              }}
                              className={
                                b.trades === 0
                                  ? "opacity-45"
                                  : isExpanded
                                    ? "bg-blue-500/10 cursor-pointer transition-colors"
                                    : "hover:bg-blue-500/5 cursor-pointer transition-colors"
                              }
                            >
                              <td className="px-4 py-2.5 font-bold text-primary">
                                <span className="inline-flex items-center gap-1.5">
                                  {b.key}
                                  {b.trades > 0 && (
                                    <i className={`las ${isExpanded ? "la-angle-up" : "la-angle-down"} text-xs text-blue-500`} />
                                  )}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-secondary">{b.trades}</td>
                              <td className="px-4 py-2.5">
                                <span className="text-emerald-600 dark:text-emerald-400 font-bold">{b.wins}W</span>
                                <span className="text-muted mx-1">/</span>
                                <span className="text-rose-600 dark:text-rose-400 font-bold">{b.losses}L</span>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-2">
                                  <span className="w-9 text-primary font-semibold">{b.winRate.toFixed(0)}%</span>
                                  <div className="w-16 h-1.5 rounded-full bg-elevated overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${b.winRate >= 50 ? "bg-emerald-500" : "bg-rose-500"}`}
                                      style={{ width: `${Math.min(100, b.winRate)}%` }}
                                    />
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                                {b.trades === 0 || b.bestTrade === -Infinity
                                  ? "—"
                                  : `${b.bestTrade >= 0 ? "+" : ""}${formatMoney(b.bestTrade)}`}
                              </td>
                              <td className="px-4 py-2.5 text-rose-600 dark:text-rose-400 font-semibold">
                                {b.trades === 0 || b.worstTrade === Infinity
                                  ? "—"
                                  : `${b.worstTrade >= 0 ? "+" : ""}${formatMoney(b.worstTrade)}`}
                              </td>
                              <td className={`px-4 py-2.5 font-semibold ${b.avgPnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                                {b.avgPnl >= 0 ? "+" : ""}{formatMoney(b.avgPnl)}
                              </td>
                              <td className="px-4 py-2.5 text-primary">
                                {b.trades === 0 ? "—" : b.profitFactor >= 99 ? "∞" : b.profitFactor.toFixed(2)}
                              </td>
                              <td className={`px-4 py-2.5 text-right font-bold ${b.pnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                                {b.pnl >= 0 ? "+" : ""}{formatMoney(b.pnl)}
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={9} className="p-3 bg-elevated/30 font-sans">
                                  {renderInlineTradeList(b.items)}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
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

              {/* Time of Day (Hourly IST) Win Rate & P&L */}
              <div className="bg-surface border border-default rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-primary">Time of Day Analysis (Hourly IST)</h2>
                    <p className="text-xs text-secondary">
                      Winning trades, win rate, and net P&amp;L by entry hour
                    </p>
                  </div>

                  {/* Filter & Sort Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex bg-base border border-default rounded-xl p-0.5 text-[11px] font-bold">
                      {([
                        { id: "ALL", label: "All" },
                        { id: "PROFITABLE", label: "Profitable" },
                        { id: "LOSS", label: "Loss" },
                      ] as const).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setHourFilter(f.id)}
                          className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                            hourFilter === f.id
                              ? "bg-blue-600 text-white"
                              : "text-secondary hover:text-primary"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <select
                      value={hourSort}
                      onChange={(e) => setHourSort(e.target.value as any)}
                      className="bg-base border border-default rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-primary focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="TIME">Sort: Time</option>
                      <option value="BEST_PNL">Sort: Best P&amp;L</option>
                      <option value="WORST_PNL">Sort: Worst P&amp;L</option>
                      <option value="WIN_RATE">Sort: Highest Win Rate</option>
                      <option value="TRADES">Sort: Most Trades</option>
                    </select>
                  </div>
                </div>

                {/* Top Best vs Worst Hour Summary */}
                {(analytics.bestHour || analytics.worstHour) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {analytics.bestHour && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                            Best Time (Hour)
                          </span>
                          <span className="text-sm sm:text-base font-extrabold font-mono text-primary">
                            {analytics.bestHour.label} IST
                          </span>
                          <span className="text-[11px] text-secondary block font-mono">
                            {analytics.bestHour.wins}W / {analytics.bestHour.losses}L • {analytics.bestHour.winRate.toFixed(0)}% WR
                          </span>
                        </div>
                        <span className="text-sm sm:text-base font-extrabold font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
                          {analytics.bestHour.pnl >= 0 ? "+" : ""}{formatMoney(analytics.bestHour.pnl)}
                        </span>
                      </div>
                    )}
                    {analytics.worstHour && (
                      <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400 block">
                            Worst Time (Hour)
                          </span>
                          <span className="text-sm sm:text-base font-extrabold font-mono text-primary">
                            {analytics.worstHour.label} IST
                          </span>
                          <span className="text-[11px] text-secondary block font-mono">
                            {analytics.worstHour.wins}W / {analytics.worstHour.losses}L • {analytics.worstHour.winRate.toFixed(0)}% WR
                          </span>
                        </div>
                        <span className="text-sm sm:text-base font-extrabold font-mono text-rose-600 dark:text-rose-400 shrink-0">
                          {analytics.worstHour.pnl >= 0 ? "+" : ""}{formatMoney(analytics.worstHour.pnl)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {filteredHours.length === 0 ? (
                  <p className="text-xs text-secondary py-6 text-center">No hourly trades match this filter.</p>
                ) : (
                  <>
                    <div className="h-[240px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={filteredHours.map((h) => ({ ...h, pnlVal: Number(h.pnl.toFixed(2)) }))}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                          <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={64} />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload || !payload.length) return null;
                              const h = payload[0].payload;
                              return (
                                <div className="bg-elevated border border-default rounded-xl px-3.5 py-2.5 shadow-md text-xs space-y-1 font-mono">
                                  <div className="font-bold text-primary">{h.label} IST</div>
                                  <div className="text-secondary">
                                    {h.trades} trades ({h.wins}W / {h.losses}L) • {h.winRate.toFixed(0)}% WR
                                  </div>
                                  <div className={h.pnlVal >= 0 ? "text-emerald-500 font-bold" : "text-rose-500 font-bold"}>
                                    Net: {h.pnlVal >= 0 ? "+" : ""}{formatMoney(h.pnlVal)}
                                  </div>
                                </div>
                              );
                            }}
                          />
                          <ReferenceLine y={0} stroke="#64748b" />
                          <Bar dataKey="pnlVal" radius={[4, 4, 0, 0]}>
                            {filteredHours.map((entry, idx) => (
                              <Cell key={idx} fill={entry.pnl >= 0 ? "#10b981" : "#ef4444"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {filteredHours.map((h) => {
                        const isExpanded = expandedHourKey === h.hour;
                        return (
                          <div
                            key={h.hour}
                            className={isExpanded ? "sm:col-span-2 lg:col-span-3 space-y-2" : ""}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (isExpanded) {
                                  setExpandedHourKey(null);
                                } else {
                                  setDrillFilter("ALL");
                                  setDrillSort("RECENT");
                                  setExpandedHourKey(h.hour);
                                }
                              }}
                              className={`w-full text-left rounded-xl bg-base border px-3.5 py-2.5 space-y-1.5 text-xs font-mono cursor-pointer transition-colors ${
                                isExpanded
                                  ? "border-blue-500 ring-1 ring-blue-500/30"
                                  : "border-subtle hover:border-blue-500/50"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <span className="font-bold text-primary inline-flex items-center gap-1.5">
                                    {h.label} IST
                                    <i className={`las ${isExpanded ? "la-angle-up" : "la-angle-down"} text-xs text-blue-500`} />
                                  </span>
                                  <span className="text-[11px] text-secondary block">
                                    {h.wins}W / {h.losses}L • {h.winRate.toFixed(0)}% WR
                                  </span>
                                </div>
                                <span className={`font-bold ${h.pnl >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                                  {h.pnl >= 0 ? "+" : ""}{formatMoney(h.pnl)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[10px] pt-1 border-t border-subtle">
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  Best: {h.bestTrade === -Infinity ? "—" : `${h.bestTrade >= 0 ? "+" : ""}${formatMoney(h.bestTrade)}`}
                                </span>
                                <span className="text-rose-600 dark:text-rose-400">
                                  Worst: {h.worstTrade === Infinity ? "—" : `${h.worstTrade >= 0 ? "+" : ""}${formatMoney(h.worstTrade)}`}
                                </span>
                              </div>
                            </button>
                            {isExpanded && renderInlineTradeList(h.items)}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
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
