"use client";

import { useState, useMemo } from "react";
import { StrategyDoc, TradeDoc } from "@/lib/firebase/schema";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import toast from "react-hot-toast";
import {
  startOfWeek,
  startOfMonth,
  subDays,
  isAfter,
  format,
} from "date-fns";
import { Button } from "@/components/ui/Button";

interface StrategyEdgeLeaderboardProps {
  strategies: StrategyDoc[];
  trades: TradeDoc[];
  isDomestic: boolean;
  currencySymbol: string;
  onEditStrategy: (strategy: StrategyDoc) => void;
  onTradeTagged: (tradeId: string, strategyId: string, usedIndicator?: boolean) => void;
}

type TimeframeKey = "ALL" | "30D" | "MONTH" | "WEEK";
type SortKey = "netPnl" | "winRate" | "profitFactor" | "expectancy" | "trades";

interface StrategyRow {
  strategy: StrategyDoc;
  tradesCount: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  profitFactor: number;
  expectancy: number;
  avgWin: number;
  avgLoss: number;
  maxDrawdown: number;
  maxLossStreak: number;
  equityCurve: number[];
  bestSymbol: { sym: string; pnl: number } | null;
  worstSymbol: { sym: string; pnl: number } | null;
  bestSession: { name: string; pnl: number } | null;
  dayPnl: { day: string; pnl: number; count: number }[];
  highGrade: { count: number; wins: number; pnl: number };
  lowGrade: { count: number; wins: number; pnl: number };
  indicatorCount: number;
  topIndicator: string | null;
  isVirtual?: boolean;
}

function MiniSparkline({ data, positive }: { data: number[]; positive: boolean }) {
  if (data.length < 2) {
    return (
      <div className="w-20 h-7 flex items-center justify-center text-[10px] text-muted font-mono">
        —
      </div>
    );
  }
  const min = Math.min(0, ...data);
  const max = Math.max(0, ...data);
  const range = max - min || 1;
  const w = 80;
  const h = 28;
  const pad = 3;

  const pts = data.map((v, i) => {
    const x = pad + (i / (data.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / range) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const zeroY = h - pad - ((0 - min) / range) * (h - pad * 2);
  const strokeColor = positive ? "#10b981" : "#f43f5e";

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
      <line
        x1={pad}
        y1={zeroY}
        x2={w - pad}
        y2={zeroY}
        stroke="currentColor"
        className="text-border-default opacity-40"
        strokeDasharray="2 2"
        strokeWidth={1}
      />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts.join(" ")}
      />
    </svg>
  );
}

export default function StrategyEdgeLeaderboard({
  strategies,
  trades,
  isDomestic,
  currencySymbol,
  onEditStrategy,
  onTradeTagged,
}: StrategyEdgeLeaderboardProps) {
  const [timeframe, setTimeframe] = useState<TimeframeKey>("ALL");
  const [sortBy, setSortBy] = useState<SortKey>("netPnl");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Quick-tagger modal state
  const [isTagModalOpen, setIsTagModalOpen] = useState(false);
  const [pendingTags, setPendingTags] = useState<Record<string, string>>({});
  const [pendingLinkedSetup, setPendingLinkedSetup] = useState<Record<string, string>>({});
  const [pendingWithIndicator, setPendingWithIndicator] = useState<Record<string, boolean>>({});
  const [savingTags, setSavingTags] = useState(false);

  const getNet = (t: TradeDoc) =>
    isDomestic
      ? (t as any).net_pnl ?? t.profit_loss ?? 0
      : (t.profit_loss || 0) - (t.commission || 0);

  const formatMoney = (val: number) =>
    `${currencySymbol}${Math.abs(val).toLocaleString(isDomestic ? "en-IN" : "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const scopedTrades = useMemo(() => {
    const now = new Date();
    let cutoff: Date | null = null;
    if (timeframe === "WEEK") cutoff = startOfWeek(now, { weekStartsOn: 1 });
    else if (timeframe === "MONTH") cutoff = startOfMonth(now);
    else if (timeframe === "30D") cutoff = subDays(now, 30);

    return trades.filter((t) => {
      if (isDomestic && (t as any).domestic_segment === "IPO") return false;
      const d = new Date(t.close_time);
      if (isNaN(d.getTime())) return false;
      if (cutoff && !isAfter(d, cutoff) && d.getTime() !== cutoff.getTime()) {
        return false;
      }
      return true;
    });
  }, [trades, timeframe, isDomestic]);

  const untaggedTrades = useMemo(() => {
    const validIds = new Set(strategies.map((s) => s.id));
    validIds.add("__NO_STRATEGY__");
    validIds.add("__INDICATOR_ONLY__");
    validIds.add("__INDICATOR_PLUS_SETUP__");
    return scopedTrades
      .filter((t) => !t.strategy_id || !validIds.has(t.strategy_id))
      .sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime());
  }, [scopedTrades, strategies]);

  const rows = useMemo<StrategyRow[]>(() => {
    const dayOrder = ["Mon", "Tue", "Wed", "Thu", "Fri"];

    const virtualBuckets: StrategyDoc[] = [
      {
        id: "__NO_STRATEGY__",
        owner_uid: "",
        name: "No Strategy (No Confirmation)",
        description: "Trades entered without a confirmed playbook setup",
        rules: [],
        created_at: "",
        updated_at: "",
      },
      {
        id: "__INDICATOR_ONLY__",
        owner_uid: "",
        name: "Only Indicator",
        description: "Trades taken solely from an indicator signal",
        rules: [],
        created_at: "",
        updated_at: "",
      },
      {
        id: "__INDICATOR_PLUS_SETUP__",
        owner_uid: "",
        name: "Indicator + Any Setup",
        description: "Trades combining an indicator with any setup",
        rules: [],
        created_at: "",
        updated_at: "",
      },
    ];

    const allBuckets = [...strategies, ...virtualBuckets];

    return allBuckets.map((strategy) => {
      const isVirtual =
        strategy.id === "__NO_STRATEGY__" ||
        strategy.id === "__INDICATOR_ONLY__" ||
        strategy.id === "__INDICATOR_PLUS_SETUP__";
      const sTrades = scopedTrades
        .filter((t) => t.strategy_id === strategy.id)
        .sort((a, b) => new Date(a.close_time).getTime() - new Date(b.close_time).getTime());

      const indMap = new Map<string, number>();
      let indicatorCount = 0;

      let wins = 0;
      let losses = 0;
      let grossWin = 0;
      let grossLoss = 0;
      let netPnl = 0;

      let running = 0;
      let peak = 0;
      let maxDrawdown = 0;
      let currentLossStreak = 0;
      let maxLossStreak = 0;
      const equityCurve: number[] = [0];

      const symMap = new Map<string, number>();
      const sessMap = new Map<string, number>();
      const dayMap = new Map<string, { pnl: number; count: number }>();
      dayOrder.forEach((d) => dayMap.set(d, { pnl: 0, count: 0 }));

      const highGrade = { count: 0, wins: 0, pnl: 0 };
      const lowGrade = { count: 0, wins: 0, pnl: 0 };

      sTrades.forEach((t) => {
        const pnl = getNet(t);
        netPnl += pnl;
        running += pnl;
        equityCurve.push(running);
        if (running > peak) peak = running;
        const dd = peak - running;
        if (dd > maxDrawdown) maxDrawdown = dd;

        if (pnl > 0) {
          wins++;
          grossWin += pnl;
          currentLossStreak = 0;
        } else if (pnl < 0) {
          losses++;
          grossLoss += Math.abs(pnl);
          currentLossStreak++;
          if (currentLossStreak > maxLossStreak) maxLossStreak = currentLossStreak;
        }

        symMap.set(t.symbol, (symMap.get(t.symbol) || 0) + pnl);

        const dt = new Date(t.close_time);
        const dayName = format(dt, "EEE");
        if (dayMap.has(dayName)) {
          const prev = dayMap.get(dayName)!;
          dayMap.set(dayName, { pnl: prev.pnl + pnl, count: prev.count + 1 });
        }

        const utcMins = dt.getUTCHours() * 60 + dt.getUTCMinutes();
        const istMins = (utcMins + 330) % 1440;
        let sess = "Off-Peak";
        if (isDomestic) {
          if (istMins >= 555 && istMins < 690) sess = "Morning (09:15–11:30)";
          else if (istMins >= 690 && istMins < 840) sess = "Midday (11:30–14:00)";
          else if (istMins >= 840 && istMins <= 930) sess = "Closing (14:00–15:30)";
        } else {
          if (istMins >= 330 && istMins < 810) sess = "Asian (05:30–13:30)";
          else if (istMins >= 810 && istMins < 1110) sess = "London (13:30–18:30)";
          else if (istMins >= 1110 && istMins < 1350) sess = "NY Overlap (18:30–22:30)";
          else sess = "Late NY (22:30–05:30)";
        }
        sessMap.set(sess, (sessMap.get(sess) || 0) + pnl);

        if (t.setup_grade === "A+" || t.setup_grade === "A") {
          highGrade.count++;
          if (pnl > 0) highGrade.wins++;
          highGrade.pnl += pnl;
        } else if (t.setup_grade === "B" || t.setup_grade === "C") {
          lowGrade.count++;
          if (pnl > 0) lowGrade.wins++;
          lowGrade.pnl += pnl;
        }

        if (t.used_indicator || t.indicator_name) {
          indicatorCount++;
          if (t.indicator_name) {
            indMap.set(t.indicator_name, (indMap.get(t.indicator_name) || 0) + 1);
          }
        }
      });

      let topIndicator: string | null = null;
      let topIndCount = 0;
      for (const [ind, cnt] of Array.from(indMap.entries())) {
        if (cnt > topIndCount) {
          topIndCount = cnt;
          topIndicator = ind;
        }
      }

      const tradesCount = sTrades.length;
      const winRate = tradesCount > 0 ? (wins / tradesCount) * 100 : 0;
      const lossRate = tradesCount > 0 ? (losses / tradesCount) * 100 : 0;
      const avgWin = wins > 0 ? grossWin / wins : 0;
      const avgLoss = losses > 0 ? grossLoss / losses : 0;
      const profitFactor =
        grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0;
      const expectancy =
        tradesCount > 0 ? (winRate / 100) * avgWin - (lossRate / 100) * avgLoss : 0;

      let bestSymbol: { sym: string; pnl: number } | null = null;
      let worstSymbol: { sym: string; pnl: number } | null = null;
      for (const [sym, pnl] of Array.from(symMap.entries())) {
        if (!bestSymbol || pnl > bestSymbol.pnl) bestSymbol = { sym, pnl };
        if (!worstSymbol || pnl < worstSymbol.pnl) worstSymbol = { sym, pnl };
      }

      let bestSession: { name: string; pnl: number } | null = null;
      for (const [name, pnl] of Array.from(sessMap.entries())) {
        if (!bestSession || pnl > bestSession.pnl) bestSession = { name, pnl };
      }

      const dayPnl = dayOrder.map((d) => ({
        day: d,
        ...(dayMap.get(d) || { pnl: 0, count: 0 }),
      }));

      return {
        strategy,
        tradesCount,
        wins,
        losses,
        winRate,
        netPnl,
        profitFactor,
        expectancy,
        avgWin,
        avgLoss,
        maxDrawdown,
        maxLossStreak,
        equityCurve,
        bestSymbol,
        worstSymbol,
        bestSession,
        dayPnl,
        highGrade,
        lowGrade,
        indicatorCount,
        topIndicator,
        isVirtual,
      };
    });
  }, [strategies, scopedTrades, isDomestic]);

  const sortedRows = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      // Keep strategies with 0 trades at the bottom regardless of direction
      if (a.tradesCount === 0 && b.tradesCount > 0) return 1;
      if (b.tradesCount === 0 && a.tradesCount > 0) return -1;

      const getVal = (r: StrategyRow) => {
        switch (sortBy) {
          case "winRate":
            return r.winRate;
          case "profitFactor":
            return r.profitFactor === Infinity ? 999999 : r.profitFactor;
          case "expectancy":
            return r.expectancy;
          case "trades":
            return r.tradesCount;
          case "netPnl":
          default:
            return r.netPnl;
        }
      };

      const diff = getVal(a) - getVal(b);
      return sortDir === "desc" ? -diff : diff;
    });
    return copy;
  }, [rows, sortBy, sortDir]);

  const topEdge = useMemo(() => {
    const active = rows.filter(
      (r) => r.tradesCount > 0 && r.strategy.id !== "__NO_STRATEGY__"
    );
    if (active.length === 0) return null;
    return [...active].sort((a, b) => b.netPnl - a.netPnl)[0];
  }, [rows]);

  const noStrategyRow = useMemo(
    () => rows.find((r) => r.strategy.id === "__NO_STRATEGY__") || null,
    [rows]
  );

  const edgeStats = useMemo(() => {
    const active = rows.filter((r) => r.tradesCount > 0);
    const winning = active.filter((r) => r.netPnl > 0);
    const bleeding = active.filter((r) => r.netPnl < 0);
    const leakedPnl = bleeding.reduce((acc, r) => acc + r.netPnl, 0);
    return {
      winningCount: winning.length,
      bleedingCount: bleeding.length,
      leakedPnl,
    };
  }, [rows]);

  const handleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(key);
      setSortDir("desc");
    }
  };

  const handleSaveQuickTags = async () => {
    const entries = Object.entries(pendingTags).filter(([, stratId]) => stratId !== "");
    if (entries.length === 0) {
      toast.error("Select at least one strategy to assign.");
      return;
    }

    setSavingTags(true);
    try {
      await Promise.all(
        entries.map(([tradeId, stratId]) => {
          const finalStrategyId =
            stratId === "__INDICATOR_PLUS_SETUP__" && pendingLinkedSetup[tradeId]
              ? pendingLinkedSetup[tradeId]
              : stratId;
          const usedInd =
            stratId === "__NO_STRATEGY__"
              ? false
              : stratId === "__INDICATOR_ONLY__" ||
                stratId === "__INDICATOR_PLUS_SETUP__" ||
                Boolean(pendingWithIndicator[tradeId]);
          return setDoc(
            doc(db, "trades", tradeId),
            { strategy_id: finalStrategyId, used_indicator: usedInd },
            { merge: true }
          );
        })
      );
      entries.forEach(([tradeId, stratId]) => {
        const finalStrategyId =
          stratId === "__INDICATOR_PLUS_SETUP__" && pendingLinkedSetup[tradeId]
            ? pendingLinkedSetup[tradeId]
            : stratId;
        const usedInd =
          stratId === "__NO_STRATEGY__"
            ? false
            : stratId === "__INDICATOR_ONLY__" ||
              stratId === "__INDICATOR_PLUS_SETUP__" ||
              Boolean(pendingWithIndicator[tradeId]);
        onTradeTagged(tradeId, finalStrategyId, usedInd);
      });
      toast.success(`Tagged ${entries.length} trade${entries.length > 1 ? "s" : ""}!`);
      setPendingTags({});
      setPendingLinkedSetup({});
      setPendingWithIndicator({});
      setIsTagModalOpen(false);
    } catch (err) {
      console.error("Error tagging trades:", err);
      toast.error("Failed to save tags.");
    } finally {
      setSavingTags(false);
    }
  };

  const getBadge = (r: StrategyRow) => {
    if (r.tradesCount === 0) {
      return {
        label: "No Data",
        cls: "bg-base text-muted border-default",
      };
    }
    if (r.netPnl > 0 && r.profitFactor >= 1.5) {
      return {
        label: "Double Down",
        cls: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
      };
    }
    if (r.netPnl > 0) {
      return {
        label: "Keep",
        cls: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
      };
    }
    return {
      label: "Review / Cut",
      cls: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
    };
  };

  return (
    <div className="space-y-5">
      {/* Timeframe Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface border border-default rounded-2xl p-3.5 sm:px-4 sm:py-3">
        <div className="flex items-center gap-2 min-w-0">
          <i className="las la-trophy text-amber-500 text-lg shrink-0" />
          <span className="text-xs sm:text-sm font-bold text-primary truncate">
            Strategy Edge Ranking
          </span>
          <span className="text-xs text-muted hidden lg:inline">
            · Click any column to re-rank or click a row to inspect setup breakdown
          </span>
        </div>

        <div className="grid grid-cols-4 sm:inline-flex bg-base p-1 rounded-xl border border-default w-full sm:w-auto">
          {(
            [
              { key: "WEEK", label: "Week" },
              { key: "30D", label: "30D" },
              { key: "MONTH", label: "Month" },
              { key: "ALL", label: "All" },
            ] as { key: TimeframeKey; label: string }[]
          ).map((tf) => (
            <button
              key={tf.key}
              type="button"
              onClick={() => setTimeframe(tf.key)}
              className={`px-2 sm:px-3 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer text-center ${
                timeframe === tf.key
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-secondary hover:text-primary"
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top 3 Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4">
        {/* #1 Top Edge */}
        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-emerald-500 p-4 sm:p-5 min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
            #1 Top Edge Setup
          </span>
          {topEdge ? (
            <>
              <div className="flex items-baseline justify-between gap-2 mt-1.5">
                <p className="text-base sm:text-lg font-extrabold text-primary truncate">
                  {topEdge.strategy.name}
                </p>
                <span
                  className={`text-base font-mono font-extrabold shrink-0 ${
                    topEdge.netPnl >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {topEdge.netPnl >= 0 ? "+" : "-"}
                  {formatMoney(topEdge.netPnl)}
                </span>
              </div>
              <p className="text-xs text-secondary mt-1 font-mono">
                WR {topEdge.winRate.toFixed(1)}% · PF{" "}
                {topEdge.profitFactor === Infinity ? "∞" : topEdge.profitFactor.toFixed(2)} · Exp{" "}
                {topEdge.expectancy >= 0 ? "+" : "-"}
                {formatMoney(topEdge.expectancy)}/trade
              </p>
            </>
          ) : (
            <p className="text-sm text-secondary mt-2">
              No tagged trades in this timeframe yet.
            </p>
          )}
        </div>

        {/* Edge vs Bleeding Split */}
        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-blue-500 p-4 sm:p-5 min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
            Winning vs. Bleeding Setups
          </span>
          <div className="flex items-center gap-3 mt-1.5">
            <span className="text-lg font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
              {edgeStats.winningCount} Winning
            </span>
            <span className="text-muted">·</span>
            <span className="text-lg font-mono font-extrabold text-rose-600 dark:text-rose-400">
              {edgeStats.bleedingCount} Bleeding
            </span>
          </div>
          <p className="text-xs text-secondary mt-1 font-mono">
            {edgeStats.bleedingCount > 0
              ? `Losing setups leaked -${formatMoney(edgeStats.leakedPnl)}`
              : "Zero bleeding setups in this period"}
          </p>
        </div>

        {/* Untagged Trades */}
        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-amber-500 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
              Untagged Trades
            </span>
            <p className="text-lg font-mono font-extrabold text-primary mt-1.5">
              {untaggedTrades.length}{" "}
              <span className="text-xs font-sans font-semibold text-secondary">
                of {scopedTrades.length} trades
              </span>
            </p>
            <p className="text-xs text-secondary mt-1 truncate">
              {noStrategyRow && noStrategyRow.tradesCount > 0
                ? `No confirmation: ${noStrategyRow.tradesCount} trade${noStrategyRow.tradesCount > 1 ? "s" : ""} (${
                    noStrategyRow.netPnl >= 0 ? "+" : "-"
                  }${formatMoney(noStrategyRow.netPnl)})`
                : untaggedTrades.length > 0
                ? "Assign strategies for exact ranking"
                : "All trades in period are tagged!"}
            </p>
          </div>
          {untaggedTrades.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsTagModalOpen(true)}
              className="shrink-0"
            >
              Tag Trades
            </Button>
          )}
        </div>
      </div>

      {/* Leaderboard (Mobile Cards + Desktop Table) */}
      {strategies.length === 0 ? (
        <div className="rounded-2xl bg-surface border border-default p-12 text-center">
          <p className="text-sm font-semibold text-primary">
            Create your first strategy playbook to unlock the Edge Leaderboard.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Sort Bar + Stacked Cards */}
          <div className="md:hidden space-y-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <span className="text-[11px] font-bold uppercase text-muted shrink-0 mr-1">
                Sort:
              </span>
              {(
                [
                  { key: "netPnl", label: "Net P&L" },
                  { key: "winRate", label: "Win %" },
                  { key: "profitFactor", label: "PF" },
                  { key: "expectancy", label: "Expectancy" },
                  { key: "trades", label: "Trades" },
                ] as { key: SortKey; label: string }[]
              ).map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => handleSort(s.key)}
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    sortBy === s.key
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-surface text-secondary border-default"
                  }`}
                >
                  {s.label} {sortBy === s.key ? (sortDir === "desc" ? "↓" : "↑") : ""}
                </button>
              ))}
            </div>

            {sortedRows.map((row, idx) => {
              const badge = getBadge(row);
              const isExpanded = expandedId === row.strategy.id;
              return (
                <div
                  key={row.strategy.id}
                  onClick={() => setExpandedId(isExpanded ? null : row.strategy.id)}
                  className="rounded-2xl bg-surface border border-default p-4 space-y-3 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`w-6 h-6 rounded-lg text-xs font-mono font-extrabold flex items-center justify-center shrink-0 ${
                            idx === 0 && row.tradesCount > 0
                              ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                              : "bg-base text-secondary"
                          }`}
                        >
                          #{idx + 1}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-primary mt-1.5 truncate">
                        {row.strategy.name}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`text-base font-mono font-extrabold block ${
                          row.netPnl >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {row.tradesCount === 0
                          ? "—"
                          : `${row.netPnl >= 0 ? "+" : "-"}${formatMoney(row.netPnl)}`}
                      </span>
                      <span className="text-[10px] text-muted">
                        {isExpanded ? "Hide details ▲" : "Tap for details ▼"}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 pt-2 border-t border-subtle text-center">
                    <div className="min-w-0">
                      <span className="text-[10px] text-muted block">Trades</span>
                      <span className="text-xs font-mono font-bold text-primary">
                        {row.tradesCount}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] text-muted block">Win %</span>
                      <span className="text-xs font-mono font-bold text-primary">
                        {row.winRate.toFixed(0)}%
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] text-muted block">PF</span>
                      <span className="text-xs font-mono font-bold text-primary">
                        {row.tradesCount === 0
                          ? "—"
                          : row.profitFactor === Infinity
                          ? "∞"
                          : row.profitFactor.toFixed(2)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] text-muted block">Exp</span>
                      <span
                        className={`text-xs font-mono font-bold truncate block ${
                          row.expectancy >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {row.tradesCount === 0
                          ? "—"
                          : `${row.expectancy >= 0 ? "+" : "-"}${Math.round(
                              Math.abs(row.expectancy)
                            )}`}
                      </span>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-3 border-t border-subtle space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-base border border-subtle p-2.5">
                          <span className="text-[10px] font-bold uppercase text-muted block">
                            Avg Win / Loss
                          </span>
                          <p className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                            +{formatMoney(row.avgWin)}
                          </p>
                          <p className="text-[11px] font-mono font-bold text-rose-600 dark:text-rose-400">
                            -{formatMoney(row.avgLoss)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-base border border-subtle p-2.5">
                          <span className="text-[10px] font-bold uppercase text-muted block">
                            Best Session
                          </span>
                          <p className="text-[11px] font-bold text-primary mt-0.5 truncate">
                            {row.bestSession ? row.bestSession.name : "—"}
                          </p>
                          {row.bestSession && (
                            <p className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                              {row.bestSession.pnl >= 0 ? "+" : "-"}
                              {formatMoney(row.bestSession.pnl)}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5">
                        {row.dayPnl.map((dp) => (
                          <div
                            key={dp.day}
                            className={`rounded-lg p-1.5 text-center border ${
                              dp.count === 0
                                ? "bg-base border-subtle text-muted"
                                : dp.pnl >= 0
                                ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                                : "bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            <span className="text-[9px] font-bold block">{dp.day}</span>
                            <span className="text-[10px] font-mono font-bold block truncate">
                              {dp.count === 0
                                ? "—"
                                : `${dp.pnl >= 0 ? "+" : "-"}${Math.round(
                                    Math.abs(dp.pnl)
                                  )}`}
                            </span>
                          </div>
                        ))}
                      </div>

                      {!row.isVirtual && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditStrategy(row.strategy);
                          }}
                          className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Edit Playbook Rules →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block rounded-2xl bg-surface border border-default overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-default bg-base/60 text-[11px] font-bold uppercase tracking-wider text-muted">
                  <th className="py-3.5 px-4">Rank</th>
                  <th className="py-3.5 px-4">Strategy</th>
                  <th className="py-3.5 px-4 hidden xl:table-cell">Curve</th>
                  <th
                    className="py-3.5 px-4 cursor-pointer hover:text-primary select-none"
                    onClick={() => handleSort("trades")}
                  >
                    Trades {sortBy === "trades" && (sortDir === "desc" ? "↓" : "↑")}
                  </th>
                  <th
                    className="py-3.5 px-4 cursor-pointer hover:text-primary select-none"
                    onClick={() => handleSort("winRate")}
                  >
                    Win Rate {sortBy === "winRate" && (sortDir === "desc" ? "↓" : "↑")}
                  </th>
                  <th
                    className="py-3.5 px-4 cursor-pointer hover:text-primary select-none"
                    onClick={() => handleSort("profitFactor")}
                  >
                    PF {sortBy === "profitFactor" && (sortDir === "desc" ? "↓" : "↑")}
                  </th>
                  <th
                    className="py-3.5 px-4 cursor-pointer hover:text-primary select-none"
                    onClick={() => handleSort("expectancy")}
                  >
                    Expectancy {sortBy === "expectancy" && (sortDir === "desc" ? "↓" : "↑")}
                  </th>
                  <th className="py-3.5 px-4 hidden lg:table-cell">Max DD / Streak</th>
                  <th
                    className="py-3.5 px-4 text-right cursor-pointer hover:text-primary select-none"
                    onClick={() => handleSort("netPnl")}
                  >
                    Net P&amp;L {sortBy === "netPnl" && (sortDir === "desc" ? "↓" : "↑")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {sortedRows.map((row, idx) => {
                  const badge = getBadge(row);
                  const isExpanded = expandedId === row.strategy.id;
                  return (
                    <>
                      <tr
                        key={row.strategy.id}
                        onClick={() =>
                          setExpandedId(isExpanded ? null : row.strategy.id)
                        }
                        className="hover:bg-base/50 transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-6 h-6 rounded-lg text-xs font-mono font-extrabold flex items-center justify-center ${
                                idx === 0 && row.tradesCount > 0
                                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                  : "bg-base text-secondary"
                              }`}
                            >
                              #{idx + 1}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <i
                              className={`las ${
                                isExpanded ? "la-angle-down" : "la-angle-right"
                              } text-muted text-xs`}
                            />
                            <div>
                              <p className="text-sm font-bold text-primary">
                                {row.strategy.name}
                              </p>
                              <p className="text-[11px] text-muted">
                                {row.isVirtual
                                  ? "Discipline & Confirmation Tracker"
                                  : `${row.strategy.rules?.length || 0} rules${
                                      row.indicatorCount > 0
                                        ? ` · ${row.indicatorCount} with Indicator`
                                        : ""
                                    }`}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 hidden xl:table-cell">
                          <MiniSparkline
                            data={row.equityCurve}
                            positive={row.netPnl >= 0}
                          />
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs text-primary">
                          <span className="font-bold">{row.tradesCount}</span>
                          <span className="text-muted ml-1.5">
                            ({row.wins}W/{row.losses}L)
                          </span>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-mono font-bold text-primary w-12">
                              {row.winRate.toFixed(1)}%
                            </span>
                            <div className="w-14 h-1.5 rounded-full bg-base overflow-hidden hidden sm:block">
                              <div
                                className={`h-full rounded-full ${
                                  row.winRate >= 50 ? "bg-emerald-500" : "bg-rose-500"
                                }`}
                                style={{ width: `${Math.min(100, row.winRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs font-bold text-primary">
                          {row.tradesCount === 0
                            ? "—"
                            : row.profitFactor === Infinity
                            ? "∞"
                            : row.profitFactor.toFixed(2)}
                        </td>

                        <td
                          className={`py-3.5 px-4 whitespace-nowrap font-mono text-xs font-bold ${
                            row.expectancy >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {row.tradesCount === 0
                            ? "—"
                            : `${row.expectancy >= 0 ? "+" : "-"}${formatMoney(
                                row.expectancy
                              )}`}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap hidden lg:table-cell font-mono text-xs text-secondary">
                          {row.tradesCount === 0
                            ? "—"
                            : `-${formatMoney(row.maxDrawdown)} · ${row.maxLossStreak}L max`}
                        </td>

                        <td
                          className={`py-3.5 px-4 whitespace-nowrap text-right font-mono text-sm font-extrabold ${
                            row.netPnl >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {row.tradesCount === 0
                            ? "—"
                            : `${row.netPnl >= 0 ? "+" : "-"}${formatMoney(row.netPnl)}`}
                        </td>
                      </tr>

                      {/* Expanded Drill-Down Row */}
                      {isExpanded && (
                        <tr key={`${row.strategy.id}-detail`} className="bg-base/40">
                          <td colSpan={9} className="p-4 sm:p-5">
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                              {/* Left: R:R, Setup Grades & Best/Worst */}
                              <div className="lg:col-span-5 grid grid-cols-2 gap-3">
                                <div className="rounded-xl bg-surface border border-subtle p-3">
                                  <span className="text-[10px] font-bold uppercase text-muted block">
                                    Avg Win vs Avg Loss
                                  </span>
                                  <p className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                                    Win: +{formatMoney(row.avgWin)}
                                  </p>
                                  <p className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400">
                                    Loss: -{formatMoney(row.avgLoss)}
                                  </p>
                                </div>

                                <div className="rounded-xl bg-surface border border-subtle p-3">
                                  <span className="text-[10px] font-bold uppercase text-muted block">
                                    Best IST Session
                                  </span>
                                  <p className="text-xs font-bold text-primary mt-1 truncate">
                                    {row.bestSession ? row.bestSession.name : "—"}
                                  </p>
                                  {row.bestSession && (
                                    <p
                                      className={`text-xs font-mono font-semibold ${
                                        row.bestSession.pnl >= 0
                                          ? "text-emerald-600 dark:text-emerald-400"
                                          : "text-rose-600 dark:text-rose-400"
                                      }`}
                                    >
                                      {row.bestSession.pnl >= 0 ? "+" : "-"}
                                      {formatMoney(row.bestSession.pnl)}
                                    </p>
                                  )}
                                </div>

                                <div className="rounded-xl bg-surface border border-subtle p-3">
                                  <span className="text-[10px] font-bold uppercase text-muted block">
                                    A+ / A vs B / C Grade
                                  </span>
                                  <p className="text-xs font-mono text-primary mt-1">
                                    A+/A: {row.highGrade.count}t (
                                    {row.highGrade.pnl >= 0 ? "+" : "-"}
                                    {formatMoney(row.highGrade.pnl)})
                                  </p>
                                  <p className="text-xs font-mono text-secondary">
                                    B/C: {row.lowGrade.count}t (
                                    {row.lowGrade.pnl >= 0 ? "+" : "-"}
                                    {formatMoney(row.lowGrade.pnl)})
                                  </p>
                                </div>

                                <div className="rounded-xl bg-surface border border-subtle p-3">
                                  <span className="text-[10px] font-bold uppercase text-muted block">
                                    Best / Worst Symbol
                                  </span>
                                  <p className="text-xs font-mono text-emerald-600 dark:text-emerald-400 mt-1 truncate">
                                    {row.bestSymbol
                                      ? `${row.bestSymbol.sym} (${
                                          row.bestSymbol.pnl >= 0 ? "+" : "-"
                                        }${formatMoney(row.bestSymbol.pnl)})`
                                      : "—"}
                                  </p>
                                  <p className="text-xs font-mono text-rose-600 dark:text-rose-400 truncate">
                                    {row.worstSymbol && row.worstSymbol.pnl < 0
                                      ? `${row.worstSymbol.sym} (-${formatMoney(
                                          row.worstSymbol.pnl
                                        )})`
                                      : "No losing symbol"}
                                  </p>
                                </div>
                              </div>

                              {/* Middle: Mon-Fri Heatmap Strip */}
                              <div className="lg:col-span-4 rounded-xl bg-surface border border-subtle p-3.5">
                                <span className="text-[10px] font-bold uppercase text-muted block mb-2.5">
                                  Mon – Fri Performance
                                </span>
                                <div className="grid grid-cols-5 gap-2">
                                  {row.dayPnl.map((dp) => (
                                    <div
                                      key={dp.day}
                                      className={`rounded-lg p-2 text-center border ${
                                        dp.count === 0
                                          ? "bg-base border-subtle text-muted"
                                          : dp.pnl >= 0
                                          ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                                          : "bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400"
                                      }`}
                                    >
                                      <span className="text-[10px] font-bold block">
                                        {dp.day}
                                      </span>
                                      <span className="text-[10px] font-mono font-bold block mt-0.5 truncate">
                                        {dp.count === 0
                                          ? "—"
                                          : `${dp.pnl >= 0 ? "+" : "-"}${Math.round(
                                              Math.abs(dp.pnl)
                                            )}`}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              {/* Right: Rules Preview + Edit */}
                              <div className="lg:col-span-3 rounded-xl bg-surface border border-subtle p-3.5 flex flex-col justify-between">
                                <div>
                                  <span className="text-[10px] font-bold uppercase text-muted block mb-1.5">
                                    Playbook Rules
                                  </span>
                                  {row.strategy.rules && row.strategy.rules.length > 0 ? (
                                    <ul className="space-y-1 text-xs text-secondary">
                                      {row.strategy.rules.slice(0, 3).map((r, i) => (
                                        <li key={i} className="truncate">
                                          • {r}
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p className="text-xs text-muted">No rules defined.</p>
                                  )}
                                </div>
                                {!row.isVirtual && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onEditStrategy(row.strategy);
                                    }}
                                    className="mt-3 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer"
                                  >
                                    Edit Playbook Rules →
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      {/* Quick Untagged Trades Modal */}
      {isTagModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-surface border border-default shadow-2xl overflow-hidden">
            <div className="p-5 border-b border-subtle flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-primary">
                  Quick-Tag Untagged Trades
                </h3>
                <p className="text-xs text-secondary mt-0.5">
                  Assign a strategy to your recent trades so the leaderboard reflects your true edge.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTagModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-base border border-default flex items-center justify-center text-secondary hover:text-primary cursor-pointer"
              >
                <i className="las la-times" />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-subtle p-4 space-y-2">
              {untaggedTrades.slice(0, 25).map((t) => {
                const pnl = getNet(t);
                return (
                  <div
                    key={t.id}
                    className="pt-2 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-primary">{t.symbol}</span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            t.direction === "BUY"
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {t.direction}
                        </span>
                        <span
                          className={`text-xs font-mono font-bold ${
                            pnl >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {pnl >= 0 ? "+" : "-"}
                          {formatMoney(pnl)}
                        </span>
                      </div>
                      <span className="text-[11px] text-muted">
                        Closed {new Date(t.close_time).toLocaleString()}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                      <select
                        value={pendingTags[t.id] || ""}
                        onChange={(e) =>
                          setPendingTags((prev) => ({ ...prev, [t.id]: e.target.value }))
                        }
                        className="bg-base border border-default rounded-xl px-3 py-1.5 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500 sm:w-52"
                      >
                        <option value="">Select strategy...</option>
                        <option value="__NO_STRATEGY__">No Strategy (No Confirmation)</option>
                        <option value="__INDICATOR_ONLY__">Only Indicator</option>
                        <option value="__INDICATOR_PLUS_SETUP__">Indicator + Any Setup</option>
                        {strategies.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>

                      {pendingTags[t.id] === "__INDICATOR_PLUS_SETUP__" && strategies.length > 0 && (
                        <select
                          value={pendingLinkedSetup[t.id] || ""}
                          onChange={(e) =>
                            setPendingLinkedSetup((prev) => ({
                              ...prev,
                              [t.id]: e.target.value,
                            }))
                          }
                          className="bg-base border border-default rounded-xl px-3 py-1.5 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500 sm:w-44"
                        >
                          <option value="">Any Setup (General)</option>
                          {strategies.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      )}

                      {pendingTags[t.id] &&
                        pendingTags[t.id] !== "__NO_STRATEGY__" &&
                        pendingTags[t.id] !== "__INDICATOR_ONLY__" &&
                        pendingTags[t.id] !== "__INDICATOR_PLUS_SETUP__" && (
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-secondary cursor-pointer whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={Boolean(pendingWithIndicator[t.id])}
                              onChange={(e) =>
                                setPendingWithIndicator((prev) => ({
                                  ...prev,
                                  [t.id]: e.target.checked,
                                }))
                              }
                              className="rounded border-default text-blue-600 focus:ring-blue-500"
                            />
                            + Indicator
                          </label>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-4 border-t border-subtle flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsTagModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={savingTags}
                onClick={handleSaveQuickTags}
              >
                {savingTags ? "Saving..." : "Save Assigned Tags"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
