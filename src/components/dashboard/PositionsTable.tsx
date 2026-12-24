"use client";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useUiStore } from "@/store/useUiStore";
import { StrategyDoc, TradeDoc } from "@/lib/firebase/schema";
import { db } from "@/lib/firebase/config";
import { collection, deleteDoc, doc, getDocs, query, where } from "firebase/firestore";
import { DEMO_STRATEGIES } from "@/lib/adminDemoData";
import { format } from "date-fns";
import { DateRangePicker, DateRangePreset, DateRange } from "@/components/ui/DateRangePicker";
import ShareTradeModal from "@/components/dashboard/ShareTradeModal";
import CombinedTradeModal from "@/components/dashboard/CombinedTradeModal";
import PyramidedToast from "@/components/dashboard/PyramidedToast";
import { formatTradeDate, getLocalJsDate } from "@/lib/dateUtils";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { combineTradesGroup, findPyramidedTradeGroups } from "@/lib/tradeCombine";
import { deleteManualTradeClient } from "@/lib/tradeClientActions";
import toast from "react-hot-toast";

interface PositionsTableProps {
  positions: TradeDoc[];
  onTradesCombined?: (updatedPrimary: TradeDoc, deletedIds: string[]) => void;
  onTradesUncombined?: (restoredTrades: TradeDoc[], originalCombinedId: string) => void;
  onTradeUpdated?: (updatedTrade: TradeDoc) => void;
  onTradeDeleted?: (deletedTradeId: string) => void;
}

export default function PositionsTable({
  positions,
  onTradesCombined,
  onTradesUncombined,
  onTradeUpdated,
  onTradeDeleted,
}: PositionsTableProps) {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";
  const [strategies, setStrategies] = useState<StrategyDoc[]>([]);

  useEffect(() => {
    if (role === "admin") {
      setStrategies(DEMO_STRATEGIES);
      return;
    }
    if (!user?.uid) return;
    getDocs(query(collection(db, "strategies"), where("owner_uid", "==", user.uid)))
      .then((snap) => {
        setStrategies(snap.docs.map((d) => ({ id: d.id, ...d.data() } as StrategyDoc)));
      })
      .catch(() => {});
  }, [user?.uid, role]);

  const [datePreset, setDatePreset] = useState<DateRangePreset>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [symbolSearch, setSymbolSearch] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("CLOSED");
  const [pnlFilter, setPnlFilter] = useState("ALL");
  const [collapsedDates, setCollapsedDates] = useState<Record<string, boolean>>({});
  const [shareTrade, setShareTrade] = useState<TradeDoc | null>(null);
  const [inspectedCombinedTrade, setInspectedCombinedTrade] = useState<TradeDoc | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [combining, setCombining] = useState(false);
  const [cleaningDuplicates, setCleaningDuplicates] = useState(false);
  const [deletingTradeId, setDeletingTradeId] = useState<string | null>(null);
  const [deletingDay, setDeletingDay] = useState<string | null>(null);
  const [dismissedClusters, setDismissedClusters] = useState<string[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const handleDeleteSingleTrade = async (t: TradeDoc) => {
    if (!window.confirm(`Delete ${t.symbol} (${t.direction}) trade permanently?`)) return;
    setDeletingTradeId(t.id);
    try {
      if (!(isDemoMode || role === "admin")) {
        const res = await deleteManualTradeClient(t.id, t.account_id);
        if (!res.success) throw new Error(res.error || "Failed to delete trade");
      }
      onTradeDeleted?.(t.id);
      toast.success("Trade deleted");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete trade");
    } finally {
      setDeletingTradeId(null);
    }
  };

  const handleDeleteDay = async (dateStr: string, dayTrades: TradeDoc[]) => {
    if (dayTrades.length === 0) return;
    const label = dateStr ? format(new Date(dateStr), "dd MMM yyyy") : "this day";
    if (!window.confirm(`Delete all ${dayTrades.length} trade${dayTrades.length > 1 ? "s" : ""} on ${label}?`)) {
      return;
    }
    setDeletingDay(dateStr || "undated");
    try {
      if (!(isDemoMode || role === "admin")) {
        for (const t of dayTrades) {
          const res = await deleteManualTradeClient(t.id, t.account_id);
          if (!res.success) throw new Error(res.error || "Failed to delete trade");
        }
      }
      dayTrades.forEach((t) => onTradeDeleted?.(t.id));
      toast.success(`Deleted ${dayTrades.length} trade${dayTrades.length > 1 ? "s" : ""} for ${label}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete day's trades");
    } finally {
      setDeletingDay(null);
    }
  };

  // Detect duplicate trades (either repeated top-level trades OR trades already inside combined_entries)
  const duplicateIds = useMemo(() => {
    const toSec = (iso?: string) => {
      if (!iso) return "";
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? String(iso) : d.toISOString().slice(0, 19);
    };
    const sig = (sym?: string, open?: string, dir?: string, closeP?: number) =>
      `${(sym || "").toUpperCase()}_${toSec(open)}_${(dir || "BUY").toUpperCase()}_${Number(closeP || 0).toFixed(5)}`;

    const combinedEntrySigs = new Set<string>();
    const combinedEntryIds = new Set<string>();
    positions.forEach((p) => {
      if (Array.isArray(p.combined_entries)) {
        p.combined_entries.forEach((e) => {
          if (e.id) combinedEntryIds.add(e.id);
          combinedEntrySigs.add(sig(p.symbol, e.open_time, p.direction, e.close_price));
        });
      }
    });

    // Score richness so we keep combined / non-zero / annotated trade first
    const score = (p: TradeDoc) =>
      (Array.isArray(p.combined_entries) && p.combined_entries.length > 1 ? 100 : 0) +
      (Math.abs(p.profit_loss || 0) > 0 ? 10 : 0) +
      (p.strategy_id ? 5 : 0) +
      (p.screenshot_url || (p.screenshot_urls && p.screenshot_urls.length > 0) ? 5 : 0);

    const sorted = [...positions].sort((a, b) => score(b) - score(a));
    const seen = new Set<string>();
    const dups: string[] = [];

    for (const p of sorted) {
      const isCombinedParent = Array.isArray(p.combined_entries) && p.combined_entries.length > 1;
      const key = sig(p.symbol, p.open_time, p.direction, p.close_price);

      if (!isCombinedParent && (combinedEntryIds.has(p.id) || combinedEntrySigs.has(key))) {
        dups.push(p.id);
        continue;
      }
      if (seen.has(key)) {
        dups.push(p.id);
      } else {
        seen.add(key);
      }
    }
    return dups;
  }, [positions]);

  const handleCleanDuplicates = async () => {
    if (duplicateIds.length === 0) return;
    if (!window.confirm(`Remove ${duplicateIds.length} duplicate trade${duplicateIds.length > 1 ? "s" : ""}?`)) {
      return;
    }
    setCleaningDuplicates(true);
    try {
      if (!(isDemoMode || role === "admin")) {
        await Promise.all(
          duplicateIds.map((id) => deleteDoc(doc(db, "trades", id)))
        );
      }
      duplicateIds.forEach((id) => onTradeDeleted?.(id));
      toast.success(`Removed ${duplicateIds.length} duplicate trade${duplicateIds.length > 1 ? "s" : ""}!`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to clean duplicates");
    } finally {
      setCleaningDuplicates(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCombineGroup = async (picked: TradeDoc[]) => {
    setCombining(true);
    try {
      const { updatedPrimary, deletedIds } = await combineTradesGroup(
        picked,
        isDomestic,
        isDemoMode || role === "admin"
      );
      onTradesCombined?.(updatedPrimary, deletedIds);
      setSelectedIds([]);
      toast.success(`Combined ${picked.length} pyramided trades into 1!`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to combine trades.");
    } finally {
      setCombining(false);
    }
  };

  const handleCombine = async () => {
    const picked = positions.filter((p) => selectedIds.includes(p.id));
    await handleCombineGroup(picked);
  };

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: isDomestic ? "INR" : "USD",
    }).format(val);

  const formatTime = (dateStr: string) => {
    try {
      return format(new Date(dateStr), "dd MMM · HH:mm");
    } catch {
      return dateStr || "—";
    }
  };

  const segments = useMemo(() => {
    const s = new Set<string>();
    positions.forEach((p) => {
      if ((p as any).domestic_segment) s.add((p as any).domestic_segment);
    });
    return Array.from(s);
  }, [positions]);

  const getNet = (p: TradeDoc) =>
    isDomestic
      ? (p as any).net_pnl ?? p.profit_loss ?? 0
      : (p.profit_loss || 0) - (p.commission || 0);

  const filtered = useMemo(() => {
    return positions.filter((p) => {
      const tradeDate = (p as any).trade_date || (p.close_time || "").split("T")[0];
      if (dateFrom && tradeDate < dateFrom) return false;
      if (dateTo && tradeDate > dateTo) return false;
      if (symbolSearch) {
        const sym = ((p as any).domestic_segment === "FNO_OPTIONS"
          ? `${p.symbol} ${(p as any).strike_price || ""} ${(p as any).option_type || ""}`
          : p.symbol
        ).toLowerCase();
        if (!sym.includes(symbolSearch.toLowerCase())) return false;
      }
      if (segmentFilter !== "ALL" && (p as any).domestic_segment !== segmentFilter) return false;
      const tradeStatus = (p as any).status || "CLOSED";
      if (statusFilter !== "ALL" && tradeStatus !== statusFilter) return false;
      const pnl = getNet(p);
      if (pnlFilter === "WIN" && pnl <= 0) return false;
      if (pnlFilter === "LOSS" && pnl >= 0) return false;
      return true;
    });
  }, [positions, dateFrom, dateTo, symbolSearch, segmentFilter, statusFilter, pnlFilter, isDomestic]);

  const pyramidedClusters = useMemo(() => {
    return findPyramidedTradeGroups(filtered).filter(
      (c) => !dismissedClusters.includes(c.key)
    );
  }, [filtered, dismissedClusters]);

  const groupedByDate = useMemo(() => {
    const groups: Record<string, TradeDoc[]> = {};
    filtered.forEach((p) => {
      let date = "";
      if (p.close_time) date = p.close_time.split("T")[0];
      else if ((p as any).trade_date) date = (p as any).trade_date;
      else if (p.open_time) date = p.open_time.split("T")[0];
      if (!groups[date]) groups[date] = [];
      groups[date].push(p);
    });
    return Object.keys(groups)
      .sort((a, b) => b.localeCompare(a))
      .map((date) => {
        const dayTrades = groups[date];
        const dailyGross = dayTrades.reduce(
          (s, p) => s + ((p as any).gross_pnl ?? p.profit_loss ?? 0),
          0
        );
        const dailyNet = dayTrades.reduce((s, p) => s + getNet(p), 0);
        const dailyTaxes = dayTrades.reduce(
          (s, p) => s + (isDomestic ? (p as any).total_taxes ?? 0 : p.commission || 0),
          0
        );
        const dailyWins = dayTrades.filter((p) => getNet(p) > 0).length;
        return { date, dayTrades, dailyGross, dailyNet, dailyTaxes, dailyWins };
      });
  }, [filtered, isDomestic]);

  const totalGross = filtered.reduce(
    (s, p) => s + ((p as any).gross_pnl ?? p.profit_loss ?? 0),
    0
  );
  const totalNet = filtered.reduce((s, p) => s + getNet(p), 0);
  const totalTaxes = filtered.reduce(
    (s, p) => s + (isDomestic ? (p as any).total_taxes ?? 0 : p.commission || 0),
    0
  );

  const hasActiveFilters =
    dateFrom ||
    dateTo ||
    symbolSearch ||
    segmentFilter !== "ALL" ||
    statusFilter !== "CLOSED" ||
    pnlFilter !== "ALL";

  const clearFilters = () => {
    setDateFrom("");
    setDateTo("");
    setSymbolSearch("");
    setSegmentFilter("ALL");
    setStatusFilter("CLOSED");
    setPnlFilter("ALL");
    setDatePreset("all");
  };

  const toggleDate = (date: string) => {
    setCollapsedDates((prev) => ({ ...prev, [date]: !prev[date] }));
  };

  return (
    <div className="space-y-5">
      {/* Top Filter & Summary Card */}
      <div className="rounded-2xl bg-surface border border-default p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-primary tracking-tight">
              Daily Positions
            </h2>
            <p className="text-xs text-secondary mt-0.5">
              {filtered.length} of {positions.length} position
              {positions.length !== 1 ? "s" : ""} across {groupedByDate.length} trading{" "}
              {groupedByDate.length === 1 ? "day" : "days"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-xs font-mono font-bold px-3 py-1.5 rounded-xl border ${
                totalNet >= 0
                  ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
                  : "bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-400"
              }`}
            >
              Net {totalNet >= 0 ? "+" : ""}
              {formatCurrency(totalNet)}
            </span>
            <span className="text-xs font-mono px-3 py-1.5 rounded-xl border border-default bg-base text-secondary">
              Gross {formatCurrency(totalGross)}
            </span>
            {totalTaxes > 0 && (
              <span className="text-xs font-mono px-3 py-1.5 rounded-xl border border-rose-500/20 bg-rose-500/5 text-rose-600 dark:text-rose-400">
                {isDomestic ? "Tax" : "Fees"} {formatCurrency(totalTaxes)}
              </span>
            )}
          </div>
        </div>

        {/* Filter Controls */}
        <div className="pt-3 border-t border-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <i className="las la-search absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm" />
              <input
                type="text"
                placeholder="Filter symbol..."
                value={symbolSearch}
                onChange={(e) => setSymbolSearch(e.target.value)}
                className="bg-base border border-default rounded-xl pl-8 pr-3 py-1.5 text-xs text-primary outline-none focus:border-blue-500 w-44"
              />
            </div>

            <div className="z-40">
              <DateRangePicker
                value={datePreset}
                onChange={(range: DateRange) => {
                  setDatePreset(range.preset);
                  setDateFrom(range.start ? format(range.start, "yyyy-MM-dd") : "");
                  setDateTo(range.end ? format(range.end, "yyyy-MM-dd") : "");
                }}
              />
            </div>

            {duplicateIds.length > 0 && (
              <button
                type="button"
                disabled={cleaningDuplicates}
                onClick={handleCleanDuplicates}
                className="px-3 py-1.5 rounded-xl text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 transition-colors cursor-pointer disabled:opacity-60"
              >
                {cleaningDuplicates ? "Cleaning..." : `Clean Duplicates (${duplicateIds.length})`}
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/15 transition-colors cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex rounded-xl border border-default overflow-hidden text-xs font-semibold bg-base">
              {(["CLOSED", "OPEN"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setStatusFilter(v)}
                  className={`px-3 py-1.5 transition-colors cursor-pointer ${
                    statusFilter === v
                      ? "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>

            <div className="flex rounded-xl border border-default overflow-hidden text-xs font-semibold bg-base">
              {(["ALL", "WIN", "LOSS"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setPnlFilter(v)}
                  className={`px-3 py-1.5 transition-colors cursor-pointer ${
                    pnlFilter === v
                      ? v === "WIN"
                        ? "bg-emerald-600 text-white"
                        : v === "LOSS"
                        ? "bg-rose-600 text-white"
                        : "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  {v === "ALL" ? "All P&L" : v === "WIN" ? "Wins" : "Losses"}
                </button>
              ))}
            </div>

            {isDomestic && segments.length > 0 && (
              <div className="flex rounded-xl border border-default overflow-hidden text-xs font-semibold bg-base">
                <button
                  type="button"
                  onClick={() => setSegmentFilter("ALL")}
                  className={`px-2.5 py-1.5 transition-colors cursor-pointer ${
                    segmentFilter === "ALL"
                      ? "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  All
                </button>
                {segments.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSegmentFilter(s)}
                    className={`px-2.5 py-1.5 transition-colors border-l border-default cursor-pointer ${
                      segmentFilter === s
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Floating Pyramided Trades Notification (auto-hides after 5s) */}
      <PyramidedToast
        clusters={pyramidedClusters}
        combining={combining}
        onCombine={handleCombineGroup}
        onDismissCluster={(key) => setDismissedClusters((prev) => [...prev, key])}
      />

      {/* Combine Pyramided Trades Bar */}
      {selectedIds.length > 0 && (
        <div className="rounded-2xl bg-surface border border-blue-500/40 p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-blue-600 text-white text-xs font-mono font-bold flex items-center justify-center">
              {selectedIds.length}
            </span>
            <div>
              <p className="text-xs sm:text-sm font-bold text-primary">
                {selectedIds.length === 1
                  ? "Select 1+ more pyramided entry (same symbol & direction) to combine"
                  : `${selectedIds.length} pyramided trades selected`}
              </p>
              <p className="text-[11px] text-muted">
                Merges size, P&amp;L, fees, and weighted-average entry/exit price into 1 trade.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSelectedIds([])}
            >
              Clear
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={selectedIds.length < 2 || combining}
              onClick={handleCombine}
            >
              {combining ? "Combining..." : `Combine ${selectedIds.length} into 1`}
            </Button>
          </div>
        </div>
      )}

      {/* Day Session Cards */}
      {groupedByDate.length === 0 ? (
        <div className="rounded-2xl bg-surface border border-dashed border-default p-12 text-center">
          <p className="text-sm font-bold text-primary mb-1">No positions found</p>
          <p className="text-xs text-secondary mb-4">
            Try adjusting your date range or symbol filter.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Reset all filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map((group) => {
            const isCollapsed = !!collapsedDates[group.date];
            const isDayWin = group.dailyNet >= 0;

            return (
              <div
                key={group.date}
                className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm"
              >
                {/* Day Header */}
                <button
                  type="button"
                  onClick={() => toggleDate(group.date)}
                  className="w-full px-5 py-4 bg-elevated/40 border-b border-subtle flex flex-wrap items-center justify-between gap-3 text-left hover:bg-elevated/70 transition-colors cursor-pointer relative"
                >
                  <div
                    className={`absolute top-0 left-0 w-1 h-full ${
                      isDayWin ? "bg-emerald-500" : "bg-rose-500"
                    }`}
                  />
                  <div className="flex flex-wrap items-center gap-3 pl-2">
                    <span className="text-sm font-bold text-primary">
                      {group.date ? format(new Date(group.date), "EEE, dd MMM yyyy") : "Undated"}
                    </span>
                    <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-base border border-subtle text-secondary">
                      {group.dayTrades.length} {group.dayTrades.length === 1 ? "trade" : "trades"} ·{" "}
                      {group.dailyWins}W
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {isDomestic && group.dailyTaxes > 0 && (
                      <span className="text-xs font-mono text-rose-600 dark:text-rose-400">
                        Tax {formatCurrency(group.dailyTaxes)}
                      </span>
                    )}
                    <span
                      className={`text-sm font-mono font-extrabold px-3 py-1 rounded-lg border ${
                        isDayWin
                          ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                          : "bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {isDayWin ? "+" : ""}
                      {formatCurrency(group.dailyNet)}
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteDay(group.date, group.dayTrades);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.stopPropagation();
                          handleDeleteDay(group.date, group.dayTrades);
                        }
                      }}
                      title="Delete all trades for this day"
                      className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <i className={`las ${deletingDay === (group.date || "undated") ? "la-spinner la-spin" : "la-trash"} text-sm`} />
                      <span className="hidden sm:inline">Delete Day</span>
                    </span>
                    <i
                      className={`las ${
                        isCollapsed ? "la-angle-down" : "la-angle-up"
                      } text-secondary text-sm`}
                    />
                  </div>
                </button>

                {/* Position Rows */}
                {!isCollapsed && (
                  <div className="divide-y divide-subtle">
                    {group.dayTrades.map((t) => {
                      const net = getNet(t);
                      const isWin = net >= 0;
                      const assetLabel =
                        isDomestic && (t as any).domestic_segment === "FNO_OPTIONS"
                          ? `${t.symbol || "Asset"} ${(t as any).strike_price || ""} ${
                              (t as any).option_type || ""
                            }`.trim()
                          : t.symbol || "Asset";

                      const strategyObj = strategies.find((s) => s.id === t.strategy_id);
                      const isCombined = Boolean(t.combined_entries && t.combined_entries.length > 1);
                      const shots = Array.from(
                        new Set(
                          [
                            ...(t.screenshot_urls || []),
                            ...(t.screenshot_url ? [t.screenshot_url] : []),
                            ...(t.entry_chart_url ? [t.entry_chart_url] : []),
                            ...(t.exit_chart_url ? [t.exit_chart_url] : []),
                          ].filter(Boolean)
                        )
                      );

                      return (
                        <div
                          key={t.id}
                          onClick={() => setInspectedCombinedTrade(t)}
                          className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-elevated/50 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start sm:items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(t.id)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => toggleSelect(t.id)}
                              className="mt-1 sm:mt-0 rounded border-default text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                              aria-label={`Select ${assetLabel}`}
                            />
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase shrink-0 ${
                                t.direction === "BUY"
                                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                  : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {t.direction || "TRADE"}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm text-primary truncate">
                                  {assetLabel}
                                </span>
                                {strategyObj && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                                    {strategyObj.name}
                                  </span>
                                )}
                                {t.combined_entries && t.combined_entries.length > 1 && (
                                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                                    Combined ({t.combined_entries.length})
                                  </span>
                                )}
                                {isDomestic && (t as any).domestic_segment && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-elevated border border-subtle text-secondary">
                                    {(t as any).domestic_segment}
                                  </span>
                                )}
                                {shots.length > 0 && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 inline-flex items-center gap-1">
                                    <i className="las la-camera text-xs" />
                                    {shots.length}
                                  </span>
                                )}
                              </div>
                              {shots.length > 0 && (
                                <div className="flex items-center gap-1.5 mt-1.5 overflow-x-auto no-scrollbar">
                                  {shots.slice(0, 4).map((url, sIdx) => (
                                    <img
                                      key={`${url}-${sIdx}`}
                                      src={url}
                                      alt={`Screenshot ${sIdx + 1}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPreviewUrl(url);
                                      }}
                                      className="w-12 h-8 rounded-md object-cover border border-default bg-elevated hover:border-blue-500 transition-colors cursor-pointer shrink-0"
                                    />
                                  ))}
                                  {shots.length > 4 && (
                                    <span className="text-[10px] font-mono font-bold text-secondary px-1.5">
                                      +{shots.length - 4}
                                    </span>
                                  )}
                                </div>
                              )}
                              <p className="text-[11px] text-muted font-mono mt-0.5">
                                {getLocalJsDate(t.open_time)
                                  ? `Open: ${formatTradeDate(t.open_time)} · Close: ${formatTradeDate(
                                      t.close_time || (t as any).trade_date || ""
                                    )}`
                                  : `Time: ${formatTradeDate(
                                      t.close_time || (t as any).trade_date || ""
                                    )}`}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-4 sm:gap-6 text-xs font-mono">
                            {isDomestic ? (
                              <>
                                <div className="text-secondary">
                                  <span className="text-muted mr-1">Qty:</span>
                                  <strong className="text-primary">
                                    {(t as any).units ?? (t as any).quantity ?? 0}
                                  </strong>
                                </div>
                                <div className="text-secondary hidden md:block">
                                  {formatCurrency(t.open_price || 0)} →{" "}
                                  {formatCurrency(t.close_price || 0)}
                                </div>
                                {((t as any).total_taxes || 0) > 0 && (
                                  <div className="text-rose-600 dark:text-rose-400 hidden sm:block">
                                    Tax {formatCurrency((t as any).total_taxes || 0)}
                                  </div>
                                )}
                              </>
                            ) : (
                              <>
                                <div className="text-secondary">
                                  <span className="text-muted mr-1">Lots:</span>
                                  <strong className="text-primary">
                                    {(t as any).lots ?? t.lot_size ?? (t as any).quantity ?? 0}
                                  </strong>
                                </div>
                                <div className="text-secondary hidden sm:block">
                                  {t.pips ? `${t.pips.toFixed(1)} pips` : "0.0 pips"}
                                </div>
                              </>
                            )}

                            <span
                              className={`text-sm font-extrabold min-w-[90px] text-right ${
                                isWin
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {isWin ? "+" : ""}
                              {formatCurrency(net)}
                            </span>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInspectedCombinedTrade(t);
                                }}
                                className="w-8 h-8 rounded-lg bg-base border border-subtle hover:border-blue-500/40 text-secondary hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center transition-colors cursor-pointer"
                                title={isCombined ? "Inspect tranches & telemetry" : "Inspect trade details"}
                              >
                                <i className={`las ${isCombined ? "la-layer-group" : "la-eye"} text-sm`} />
                              </button>
                              <Link
                                href={`/trade/${t.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="w-8 h-8 rounded-lg bg-base border border-subtle hover:border-blue-500/40 text-secondary hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center transition-colors"
                                title="Replay trade"
                              >
                                <i className="las la-play-circle text-sm" />
                              </Link>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShareTrade(t);
                                }}
                                className="w-8 h-8 rounded-lg bg-base border border-subtle hover:border-blue-500/40 text-secondary hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center transition-colors cursor-pointer"
                                title="Share trade"
                              >
                                <i className="las la-share-alt text-sm" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingTradeId === t.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteSingleTrade(t);
                                }}
                                className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/25 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                                title="Delete trade"
                                aria-label="Delete trade"
                              >
                                <i className={`las ${deletingTradeId === t.id ? "la-spinner la-spin" : "la-trash"} text-sm`} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ShareTradeModal
        isOpen={!!shareTrade}
        onClose={() => setShareTrade(null)}
        trade={shareTrade}
        currency={isDomestic ? "INR" : "USD"}
      />

      <CombinedTradeModal
        trade={inspectedCombinedTrade}
        isDomestic={isDomestic}
        strategies={strategies}
        onClose={() => setInspectedCombinedTrade(null)}
        onShare={(t) => {
          setInspectedCombinedTrade(null);
          setShareTrade(t);
        }}
        onUpdated={(updatedTrade) => {
          setInspectedCombinedTrade(updatedTrade);
          onTradeUpdated?.(updatedTrade);
        }}
        onDeleted={(deletedId) => {
          setInspectedCombinedTrade(null);
          onTradeDeleted?.(deletedId);
        }}
        onUncombined={onTradesUncombined}
      />

      {previewUrl && (
        <div
          className="fixed inset-0 z-[10000] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-xl cursor-pointer"
            aria-label="Close preview"
          >
            <i className="las la-times" />
          </button>
          <img
            src={previewUrl}
            alt="Trade screenshot"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-xl shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
