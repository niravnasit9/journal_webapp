"use client";

import React, { useState, useMemo } from "react";
import { useUiStore } from "@/store/useUiStore";
import { RawExecutionDoc } from "@/lib/firebase/schema";
import { format } from "date-fns";
import { DateRangePicker, DateRangePreset, DateRange } from "@/components/ui/DateRangePicker";

interface TradingHistoryProps {
  executions: RawExecutionDoc[];
  onEditTrade?: (trade: any) => void;
  onDeleteTrade?: (tradeId: string) => void;
}

export default function TradingHistory({ executions }: TradingHistoryProps) {
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  const [symbolSearch, setSymbolSearch] = useState("");
  const [datePreset, setDatePreset] = useState<DateRangePreset>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [directionFilter, setDirectionFilter] = useState<"ALL" | "BUY" | "SELL">("ALL");
  const [segmentFilter, setSegmentFilter] = useState("ALL");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [collapsedDates, setCollapsedDates] = useState<Record<string, boolean>>({});

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: isDomestic ? "INR" : "USD",
    }).format(val);

  const formatTime = (dateStr: string) => {
    try {
      return format(new Date(dateStr), "HH:mm:ss");
    } catch {
      return dateStr || "—";
    }
  };

  const segments = useMemo(() => {
    const s = new Set<string>();
    executions.forEach((e) => {
      if ((e as any).domestic_segment) s.add((e as any).domestic_segment);
    });
    return Array.from(s);
  }, [executions]);

  const filtered = useMemo(() => {
    const list = executions.filter((e) => {
      const execDate = (e.time || "").split("T")[0];
      if (dateFrom && execDate < dateFrom) return false;
      if (dateTo && execDate > dateTo) return false;
      if (symbolSearch) {
        const sym = ((e as any).domestic_segment === "FNO_OPTIONS"
          ? `${e.symbol} ${(e as any).strike_price || ""} ${(e as any).option_type || ""}`
          : e.symbol
        ).toLowerCase();
        if (!sym.includes(symbolSearch.toLowerCase())) return false;
      }
      if (directionFilter !== "ALL" && e.direction !== directionFilter) return false;
      if (segmentFilter !== "ALL" && (e as any).domestic_segment !== segmentFilter) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      const diff = new Date(a.time).getTime() - new Date(b.time).getTime();
      return sortOrder === "desc" ? -diff : diff;
    });
  }, [executions, dateFrom, dateTo, symbolSearch, directionFilter, segmentFilter, sortOrder]);

  const groupedByDate = useMemo(() => {
    const groups: Record<string, RawExecutionDoc[]> = {};
    filtered.forEach((e) => {
      const date = (e.time || "").split("T")[0];
      if (!groups[date]) groups[date] = [];
      groups[date].push(e);
    });
    return Object.keys(groups)
      .sort((a, b) => (sortOrder === "desc" ? b.localeCompare(a) : a.localeCompare(b)))
      .map((date) => {
        const dayExecs = groups[date];
        const dailyBuys = dayExecs.filter((e) => e.direction === "BUY").length;
        const dailySells = dayExecs.filter((e) => e.direction === "SELL").length;
        const dailyTurnover = dayExecs.reduce(
          (s, e) => s + (e.quantity || 0) * (e.price || 0),
          0
        );
        const dailyTaxes = dayExecs.reduce(
          (s, e) =>
            s +
            ((e.brokerage || 0) +
              (e.stt || 0) +
              (e.transaction_charges || 0) +
              (e.gst || 0) +
              (e.sebi || 0) +
              (e.stamp_duty || 0)),
          0
        );
        return { date, dayExecs, dailyBuys, dailySells, dailyTurnover, dailyTaxes };
      });
  }, [filtered, sortOrder]);

  const totalBuys = filtered.filter((e) => e.direction === "BUY").length;
  const totalSells = filtered.filter((e) => e.direction === "SELL").length;
  const totalFills = totalBuys + totalSells;
  const buyPct = totalFills > 0 ? (totalBuys / totalFills) * 100 : 50;
  const totalTaxes = filtered.reduce(
    (s, e) =>
      s +
      ((e.brokerage || 0) +
        (e.stt || 0) +
        (e.transaction_charges || 0) +
        (e.gst || 0) +
        (e.sebi || 0) +
        (e.stamp_duty || 0)),
    0
  );

  const hasActiveFilters =
    dateFrom || dateTo || symbolSearch || directionFilter !== "ALL" || segmentFilter !== "ALL";

  const clearFilters = () => {
    setDateFrom("");
    setDateTo("");
    setSymbolSearch("");
    setDirectionFilter("ALL");
    setSegmentFilter("ALL");
    setDatePreset("all");
  };

  const toggleDate = (date: string) => {
    setCollapsedDates((prev) => ({ ...prev, [date]: !prev[date] }));
  };

  return (
    <div className="space-y-4 sm:space-y-5 w-full overflow-x-hidden">
      {/* Top Filter & Summary Card */}
      <div className="rounded-2xl bg-surface border border-default p-3.5 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-primary tracking-tight">
              Execution History
            </h2>
            <p className="text-xs text-secondary mt-0.5">
              {filtered.length} of {executions.length} fills across{" "}
              {groupedByDate.length} {groupedByDate.length === 1 ? "day" : "days"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Buy / Sell Ratio Pill */}
            <div className="flex items-center gap-2.5 bg-base border border-default rounded-xl px-3 py-1.5">
              <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                {totalBuys} BUY
              </span>
              <div className="w-16 h-1.5 rounded-full bg-rose-500/40 overflow-hidden">
                <div
                  className="h-full bg-emerald-500"
                  style={{ width: `${buyPct}%` }}
                />
              </div>
              <span className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400">
                {totalSells} SELL
              </span>
            </div>

            {isDomestic && totalTaxes > 0 && (
              <span className="text-xs font-mono px-3 py-1.5 rounded-xl border border-rose-500/20 bg-rose-500/5 text-rose-600 dark:text-rose-400">
                Tax {formatCurrency(totalTaxes)}
              </span>
            )}
          </div>
        </div>

        {/* Filter Controls */}
        <div className="pt-3 border-t border-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
            <div className="relative w-full sm:w-44">
              <i className="las la-search absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm" />
              <input
                type="text"
                placeholder="Filter symbol..."
                value={symbolSearch}
                onChange={(e) => setSymbolSearch(e.target.value)}
                className="bg-base border border-default rounded-xl pl-8 pr-3 py-2 sm:py-1.5 text-xs text-primary outline-none focus:border-blue-500 w-full"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="z-40 flex-1 sm:flex-initial">
                <DateRangePicker
                  value={datePreset}
                  onChange={(range: DateRange) => {
                    setDatePreset(range.preset);
                    setDateFrom(range.start ? format(range.start, "yyyy-MM-dd") : "");
                    setDateTo(range.end ? format(range.end, "yyyy-MM-dd") : "");
                  }}
                />
              </div>

              <button
                type="button"
                onClick={() => setSortOrder(sortOrder === "desc" ? "asc" : "desc")}
                className="px-3 py-1.5 rounded-xl bg-base border border-default text-xs font-semibold text-secondary hover:text-primary transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <i className={`las ${sortOrder === "desc" ? "la-sort-amount-down" : "la-sort-amount-up"}`} />
                {sortOrder === "desc" ? "Newest" : "Oldest"}
              </button>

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
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
            <div className="grid grid-cols-3 sm:flex rounded-xl border border-default overflow-hidden text-xs font-semibold bg-base w-full sm:w-auto">
              {(["ALL", "BUY", "SELL"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setDirectionFilter(v)}
                  className={`px-3 py-1.5 transition-colors cursor-pointer text-center ${
                    directionFilter === v
                      ? v === "BUY"
                        ? "bg-emerald-600 text-white"
                        : v === "SELL"
                        ? "bg-rose-600 text-white"
                        : "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  {v === "ALL" ? "All Sides" : v}
                </button>
              ))}
            </div>

            {isDomestic && segments.length > 0 && (
              <div className="flex rounded-xl border border-default overflow-x-auto no-scrollbar text-xs font-semibold bg-base">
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

      {/* Collapsible Day Execution Cards */}
      {groupedByDate.length === 0 ? (
        <div className="rounded-2xl bg-surface border border-dashed border-default p-12 text-center">
          <p className="text-sm font-bold text-primary mb-1">No executions found</p>
          <p className="text-xs text-secondary mb-4">
            Adjust your filters or import trade executions.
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

            return (
              <div
                key={group.date}
                className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => toggleDate(group.date)}
                  className="w-full px-3.5 sm:px-5 py-3 sm:py-3.5 bg-elevated/40 border-b border-subtle flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-left hover:bg-elevated/70 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm font-bold text-primary">
                      {group.date ? format(new Date(group.date), "EEE, dd MMM yyyy") : "Undated"}
                    </span>
                    <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-base border border-subtle text-secondary">
                      {group.dayExecs.length} fills
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {group.dailyBuys} BUY
                    </span>
                    <span className="text-muted">·</span>
                    <span className="font-bold text-rose-600 dark:text-rose-400">
                      {group.dailySells} SELL
                    </span>
                    {isDomestic && group.dailyTaxes > 0 && (
                      <>
                        <span className="text-muted">·</span>
                        <span className="text-rose-600 dark:text-rose-400">
                          Tax {formatCurrency(group.dailyTaxes)}
                        </span>
                      </>
                    )}
                    <i
                      className={`las ${
                        isCollapsed ? "la-angle-down" : "la-angle-up"
                      } text-secondary text-sm ml-1`}
                    />
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="divide-y divide-subtle">
                    {group.dayExecs.map((t) => {
                      const totalTax =
                        (t.brokerage || 0) +
                        (t.stt || 0) +
                        (t.transaction_charges || 0) +
                        (t.gst || 0) +
                        (t.sebi || 0) +
                        (t.stamp_duty || 0);
                      const turnover = (t.quantity || 0) * (t.price || 0);
                      const isBuy = t.direction === "BUY";
                      const assetName =
                        isDomestic && (t as any).domestic_segment === "FNO_OPTIONS"
                          ? `${t.symbol || "Asset"} ${
                              t.symbol?.includes((t as any).strike_price?.toString())
                                ? ""
                                : (t as any).strike_price || ""
                            } ${
                              t.symbol?.includes((t as any).option_type)
                                ? ""
                                : (t as any).option_type || ""
                            }`.trim()
                          : t.symbol || "Asset";

                      return (
                        <div
                          key={t.id}
                          className="px-3.5 sm:px-5 py-3 hover:bg-elevated/30 transition-colors"
                        >
                          {/* Mobile Compact 2-Row Layout */}
                          <div className="sm:hidden space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    isBuy ? "bg-emerald-500" : "bg-rose-500"
                                  }`}
                                />
                                <span
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                    isBuy
                                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                      : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {t.direction}
                                </span>
                                <span className="font-bold text-sm text-primary truncate">
                                  {assetName}
                                </span>
                                {isDomestic && (t as any).domestic_segment && (
                                  <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-elevated border border-subtle text-secondary shrink-0">
                                    {(t as any).domestic_segment}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-mono text-secondary shrink-0">
                                <strong className="text-primary">{t.quantity || 0}</strong> @{" "}
                                {formatCurrency(t.price || 0)}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pl-4 text-[11px] font-mono">
                              <span className="text-muted">{formatTime(t.time)}</span>
                              <div className="flex items-center gap-2">
                                {isDomestic ? (
                                  <>
                                    <span className="text-primary font-semibold">
                                      {formatCurrency(turnover)}
                                    </span>
                                    {totalTax > 0 && (
                                      <span className="text-rose-600 dark:text-rose-400">
                                        Tax {formatCurrency(totalTax)}
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <span className="text-muted">Fill</span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Desktop Row Layout */}
                          <div className="hidden sm:grid sm:grid-cols-12 items-center gap-3">
                            {/* Time + Side */}
                            <div className="sm:col-span-3 flex items-center gap-2.5">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  isBuy ? "bg-emerald-500" : "bg-rose-500"
                                }`}
                              />
                              <span className="text-xs font-mono text-muted">
                                {formatTime(t.time)}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded shrink-0 ${
                                  isBuy
                                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                    : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                }`}
                              >
                                {t.direction}
                              </span>
                            </div>

                            {/* Asset + Segment */}
                            <div className="sm:col-span-4 flex items-center gap-2 min-w-0">
                              <span className="font-bold text-sm text-primary truncate">
                                {assetName}
                              </span>
                              {isDomestic && (t as any).domestic_segment && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-elevated border border-subtle text-secondary shrink-0">
                                  {(t as any).domestic_segment}
                                </span>
                              )}
                            </div>

                            {/* Qty & Price */}
                            <div className="sm:col-span-3 text-xs font-mono text-secondary sm:text-right">
                              <strong className="text-primary">{t.quantity || 0}</strong> @{" "}
                              {formatCurrency(t.price || 0)}
                            </div>

                            {/* Turnover / Tax */}
                            <div className="sm:col-span-2 text-xs font-mono sm:text-right flex sm:flex-col justify-between sm:items-end gap-1">
                              {isDomestic ? (
                                <>
                                  <span className="text-primary font-semibold">
                                    {formatCurrency(turnover)}
                                  </span>
                                  {totalTax > 0 && (
                                    <span className="text-[11px] text-rose-600 dark:text-rose-400">
                                      Tax {formatCurrency(totalTax)}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="text-muted">Fill</span>
                              )}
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
    </div>
  );
}
