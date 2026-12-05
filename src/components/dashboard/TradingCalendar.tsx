"use client";

import { useState, useMemo } from "react";
import { TradeDoc } from "@/lib/firebase/schema";
import {
  format,
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  isToday,
} from "date-fns";

const INDIAN_MARKET_HOLIDAYS: Record<string, string> = {
  "2024-01-26": "Republic Day",
  "2024-03-08": "Mahashivratri",
  "2024-03-25": "Holi",
  "2024-03-29": "Good Friday",
  "2024-04-11": "Id-Ul-Fitr",
  "2024-04-17": "Shri Ram Navmi",
  "2024-05-01": "Maharashtra Day",
  "2024-06-17": "Bakri Id",
  "2024-07-17": "Muharram",
  "2024-08-15": "Independence Day",
  "2024-10-02": "Mahatma Gandhi Jayanti",
  "2024-11-01": "Diwali",
  "2024-11-15": "Gurunanak Jayanti",
  "2024-12-25": "Christmas",
  "2025-02-26": "Mahashivratri",
  "2025-03-14": "Holi",
  "2025-03-31": "Id-Ul-Fitr",
  "2025-04-10": "Mahavir Jayanti",
  "2025-04-14": "Ambedkar Jayanti",
  "2025-04-18": "Good Friday",
  "2025-05-01": "Maharashtra Day",
  "2025-08-15": "Independence Day",
  "2025-10-02": "Gandhi Jayanti",
  "2025-10-21": "Diwali",
  "2025-11-05": "Gurunanak Jayanti",
  "2025-12-25": "Christmas",
  "2026-01-26": "Republic Day",
  "2026-03-03": "Holi",
  "2026-03-20": "Id-Ul-Fitr",
  "2026-04-03": "Good Friday",
  "2026-04-14": "Ambedkar Jayanti",
  "2026-05-01": "Maharashtra Day",
  "2026-08-15": "Independence Day",
  "2026-10-02": "Gandhi Jayanti",
  "2026-11-08": "Diwali",
  "2026-12-25": "Christmas",
};

interface TradingCalendarProps {
  trades: TradeDoc[];
  isDomestic: boolean;
}

export default function TradingCalendar({ trades, isDomestic }: TradingCalendarProps) {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);

  const handlePrevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));
  const handleNextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));

  const getExpiryForDay = (date: Date) => {
    const day = date.getDay();
    if (day === 2) return { short: "NIFTY" };
    if (day === 4) return { short: "SENSEX" };
    return null;
  };

  const dailyStats = useMemo(() => {
    const stats: Record<
      string,
      {
        grossPnl: number;
        netPnl: number;
        ipoPnl: number;
        tradePnl: number;
        expiryPnl: number;
        count: number;
        wins: number;
        losses: number;
        expiryTraded: boolean;
      }
    > = {};

    trades.forEach((trade) => {
      const tradeDate = new Date(trade.close_time);
      if (isNaN(tradeDate.getTime())) return;

      const dateKey = format(tradeDate, "yyyy-MM-dd");
      if (!stats[dateKey]) {
        stats[dateKey] = {
          grossPnl: 0,
          netPnl: 0,
          ipoPnl: 0,
          tradePnl: 0,
          expiryPnl: 0,
          count: 0,
          wins: 0,
          losses: 0,
          expiryTraded: false,
        };
      }

      const isIpo = (trade as any).domestic_segment === "IPO";
      const gross = trade.profit_loss || 0;
      const net = isDomestic
        ? (trade as any).net_pnl ?? (isIpo ? gross : 0)
        : gross - (trade.commission || 0);

      stats[dateKey].grossPnl += gross;
      stats[dateKey].netPnl += net;
      stats[dateKey].count += 1;

      if (isIpo) stats[dateKey].ipoPnl += net;
      else stats[dateKey].tradePnl += net;

      if (isDomestic && !isIpo && getExpiryForDay(tradeDate)) {
        stats[dateKey].expiryTraded = true;
        stats[dateKey].expiryPnl += net;
      }

      if (net > 0) stats[dateKey].wins += 1;
      else if (net < 0) stats[dateKey].losses += 1;
    });

    return stats;
  }, [trades, isDomestic]);

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);
  const daysInGrid = eachDayOfInterval({ start: startDate, end: endDate });

  // Group days into weeks for the Weekly Summary column
  const weeks = useMemo(() => {
    const rows: Date[][] = [];
    for (let i = 0; i < daysInGrid.length; i += 7) {
      rows.push(daysInGrid.slice(i, i + 7));
    }
    return rows.map((weekDays, idx) => {
      let weekPnl = 0;
      let weekTrades = 0;
      weekDays.forEach((d) => {
        if (!isSameMonth(d, currentMonth)) return;
        const st = dailyStats[format(d, "yyyy-MM-dd")];
        if (st) {
          weekPnl += st.netPnl;
          weekTrades += st.count;
        }
      });
      return { weekNumber: idx + 1, days: weekDays, weekPnl, weekTrades };
    });
  }, [daysInGrid, dailyStats, currentMonth]);

  const currencySymbol = isDomestic ? "₹" : "$";
  const formatMoney = (val: number) =>
    new Intl.NumberFormat(isDomestic ? "en-IN" : "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Math.abs(val));

  const formatCompact = (val: number) => {
    const abs = Math.abs(val);
    if (abs >= 100000) return `${(abs / 1000).toFixed(0)}k`;
    if (abs >= 1000) return `${(abs / 1000).toFixed(1)}k`;
    return abs.toFixed(0);
  };

  const monthSummary = useMemo(() => {
    let monthPnl = 0;
    let winDays = 0;
    let lossDays = 0;
    let totalTrades = 0;
    let bestDay: { date: string; pnl: number } | null = null;
    let worstDay: { date: string; pnl: number } | null = null;

    const prefix = format(currentMonth, "yyyy-MM");
    Object.entries(dailyStats).forEach(([key, st]) => {
      if (!key.startsWith(prefix)) return;
      const dayVal = st.netPnl;
      monthPnl += dayVal;
      totalTrades += st.count;
      if (dayVal > 0) winDays++;
      else if (dayVal < 0) lossDays++;
      if (!bestDay || dayVal > bestDay.pnl) bestDay = { date: key, pnl: dayVal };
      if (!worstDay || dayVal < worstDay.pnl) worstDay = { date: key, pnl: dayVal };
    });

    const activeDays = winDays + lossDays;
    const avgDay = activeDays > 0 ? monthPnl / activeDays : 0;

    return { monthPnl, winDays, lossDays, activeDays, avgDay, totalTrades, bestDay, worstDay };
  }, [dailyStats, currentMonth]);

  const selectedDayDetails = useMemo(() => {
    if (!selectedDate) return null;
    const tradesOnDay = trades.filter((t) => {
      const d = new Date(t.close_time);
      return !isNaN(d.getTime()) && isSameDay(d, selectedDate);
    });
    if (tradesOnDay.length === 0) return null;

    let grossPnl = 0;
    let netPnl = 0;
    let totalTaxes = 0;

    tradesOnDay.forEach((t) => {
      const isIpo = (t as any).domestic_segment === "IPO";
      const gross = t.profit_loss || 0;
      grossPnl += gross;
      if (isDomestic) {
        netPnl += (t as any).net_pnl ?? (isIpo ? gross : 0);
        totalTaxes += (t as any).total_taxes || 0;
      } else {
        netPnl += gross - (t.commission || 0);
        totalTaxes += t.commission || 0;
      }
    });

    return {
      tradeCount: tradesOnDay.length,
      tradesList: tradesOnDay,
      grossPnl,
      netPnl,
      totalTaxes,
    };
  }, [selectedDate, trades, isDomestic]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Left: Calendar + Weekly Column */}
      <div className="xl:col-span-8 rounded-2xl bg-surface border border-default p-4 sm:p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg sm:text-xl font-bold text-primary flex items-center gap-2">
              <i className="las la-calendar-alt text-2xl text-blue-600 dark:text-blue-400" />
              {format(currentMonth, "MMMM yyyy")}
            </h2>
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" /> Win
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-500" /> Loss
              </span>
              {isDomestic && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" /> Holiday
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCurrentMonth(new Date());
                setSelectedDate(new Date());
              }}
              className="px-3 h-8 rounded-lg bg-elevated border border-default text-xs font-semibold text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={handlePrevMonth}
              className="w-8 h-8 rounded-lg bg-elevated border border-default flex items-center justify-center text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <i className="las la-angle-left" />
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              className="w-8 h-8 rounded-lg bg-elevated border border-default flex items-center justify-center text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <i className="las la-angle-right" />
            </button>
          </div>
        </div>

        {/* Column Headers (7 Days + Week Summary on md+) */}
        <div className="grid grid-cols-7 md:grid-cols-8 gap-1.5 mb-1.5">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
            <div
              key={day}
              className="text-center py-1.5 text-[10px] font-bold text-muted uppercase tracking-wider"
            >
              <span className="hidden sm:inline">{day}</span>
              <span className="sm:hidden">{day.charAt(0)}</span>
            </div>
          ))}
          <div className="hidden md:block text-center py-1.5 text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
            Week
          </div>
        </div>

        {/* Weeks Rows */}
        <div className="space-y-1.5">
          {weeks.map((week) => (
            <div key={week.weekNumber} className="grid grid-cols-7 md:grid-cols-8 gap-1.5">
              {week.days.map((day) => {
                const dateKey = format(day, "yyyy-MM-dd");
                const stat = dailyStats[dateKey];
                const isCurrentMonth = isSameMonth(day, currentMonth);
                const isTodayDate = isToday(day);
                const isSelected = selectedDate ? isSameDay(day, selectedDate) : false;

                const primaryPnl = stat?.netPnl;
                const hasStats =
                  isCurrentMonth && stat && stat.count > 0 && primaryPnl !== undefined;
                const isHoliday = isDomestic && INDIAN_MARKET_HOLIDAYS[dateKey] !== undefined;

                let tileStyle = "bg-base border-subtle";
                let pnlColor = "text-secondary";

                if (hasStats) {
                  if (primaryPnl > 0) {
                    tileStyle = "bg-emerald-500/10 border-emerald-500/25";
                    pnlColor = "text-emerald-600 dark:text-emerald-400";
                  } else if (primaryPnl < 0) {
                    tileStyle = "bg-rose-500/10 border-rose-500/25";
                    pnlColor = "text-rose-600 dark:text-rose-400";
                  } else {
                    tileStyle = "bg-blue-500/10 border-blue-500/25";
                    pnlColor = "text-blue-600 dark:text-blue-400";
                  }
                } else if (isHoliday && isCurrentMonth) {
                  tileStyle = "bg-amber-500/10 border-amber-500/20";
                  pnlColor = "text-amber-600 dark:text-amber-400";
                } else if (!isCurrentMonth) {
                  tileStyle = "bg-base/40 border-transparent opacity-40";
                }

                return (
                  <button
                    type="button"
                    key={dateKey}
                    onClick={() => setSelectedDate(day)}
                    className={`min-h-[66px] sm:min-h-[82px] p-1.5 sm:p-2 rounded-xl border flex flex-col justify-between text-left transition-all cursor-pointer ${tileStyle} ${
                      isSelected ? "ring-2 ring-blue-500" : "hover:border-blue-500/40"
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[10px] sm:text-xs font-bold ${
                          isTodayDate ? "bg-blue-600 text-white" : "text-secondary"
                        }`}
                      >
                        {format(day, "d")}
                      </span>
                      {hasStats && (
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-surface/80 border border-subtle text-muted">
                          {stat.count}
                        </span>
                      )}
                    </div>

                    {hasStats ? (
                      <div
                        className={`text-[10px] sm:text-xs font-mono font-extrabold truncate w-full ${pnlColor}`}
                        title={`${primaryPnl >= 0 ? "+" : "-"}${currencySymbol}${formatMoney(
                          primaryPnl
                        )}`}
                      >
                        {primaryPnl >= 0 ? "+" : "-"}
                        {currencySymbol}
                        {formatCompact(primaryPnl)}
                      </div>
                    ) : isHoliday && isCurrentMonth ? (
                      <div className={`text-[9px] font-semibold truncate w-full ${pnlColor}`}>
                        {INDIAN_MARKET_HOLIDAYS[dateKey]}
                      </div>
                    ) : (
                      <span />
                    )}

                    {isDomestic && isCurrentMonth && getExpiryForDay(day) && (
                      <span className="text-[8px] font-bold uppercase text-muted truncate w-full">
                        {getExpiryForDay(day)?.short}
                      </span>
                    )}
                  </button>
                );
              })}

              {/* Weekly Total Tile (md+) */}
              <div className="hidden md:flex flex-col justify-between p-2 rounded-xl bg-elevated/40 border border-subtle min-h-[82px]">
                <span className="text-[10px] font-bold text-muted uppercase">
                  W{week.weekNumber}
                </span>
                {week.weekTrades > 0 ? (
                  <div>
                    <div
                      className={`text-xs font-mono font-extrabold truncate ${
                        week.weekPnl >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {week.weekPnl >= 0 ? "+" : "-"}
                      {currencySymbol}
                      {formatCompact(week.weekPnl)}
                    </div>
                    <span className="text-[10px] font-mono text-muted">
                      {week.weekTrades}t
                    </span>
                  </div>
                ) : (
                  <span className="text-[11px] font-mono text-muted">—</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right: Sticky Day Inspector / Monthly Snapshot */}
      <div className="xl:col-span-4 rounded-2xl bg-surface border border-default p-5 shadow-sm xl:sticky xl:top-6 space-y-5">
        {selectedDate && selectedDayDetails ? (
          <>
            <div className="flex items-center justify-between border-b border-subtle pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                  Day Inspector
                </span>
                <h3 className="text-base font-bold text-primary">
                  {format(selectedDate, "EEE, dd MMM yyyy")}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="w-8 h-8 rounded-lg bg-elevated border border-subtle flex items-center justify-center text-secondary hover:text-primary cursor-pointer"
                title="Back to monthly snapshot"
              >
                <i className="las la-times" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-[10px] font-bold uppercase text-muted block">
                  Net P&amp;L
                </span>
                <span
                  className={`text-base font-mono font-extrabold mt-0.5 block ${
                    selectedDayDetails.netPnl >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {selectedDayDetails.netPnl >= 0 ? "+" : "-"}
                  {currencySymbol}
                  {formatMoney(selectedDayDetails.netPnl)}
                </span>
              </div>
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-[10px] font-bold uppercase text-muted block">
                  Trades / Fees
                </span>
                <span className="text-sm font-mono font-bold text-primary mt-0.5 block">
                  {selectedDayDetails.tradeCount}t · {currencySymbol}
                  {formatMoney(selectedDayDetails.totalTaxes)}
                </span>
              </div>
            </div>

            <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
              {selectedDayDetails.tradesList.map((t) => {
                const pnl = isDomestic
                  ? (t as any).net_pnl ?? t.profit_loss ?? 0
                  : (t.profit_loss || 0) - (t.commission || 0);
                return (
                  <div
                    key={t.id}
                    className="rounded-xl bg-base border border-subtle px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                            t.direction === "BUY"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {t.direction}
                        </span>
                        <span className="font-bold text-primary truncate">
                          {t.symbol}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-muted mt-0.5 block">
                        Closed {format(new Date(t.close_time), "HH:mm")}
                      </span>
                    </div>
                    <span
                      className={`font-mono font-bold shrink-0 ${
                        pnl >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {pnl >= 0 ? "+" : "-"}
                      {currencySymbol}
                      {formatMoney(pnl)}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="border-b border-subtle pb-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                Monthly Snapshot
              </span>
              <h3 className="text-base font-bold text-primary">
                {format(currentMonth, "MMMM yyyy")}
              </h3>
            </div>

            <div className="rounded-xl bg-base border border-subtle p-4">
              <span className="text-[10px] font-bold uppercase text-muted block">
                Month Net P&amp;L
              </span>
              <span
                className={`text-2xl font-mono font-extrabold mt-1 block ${
                  monthSummary.monthPnl >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {monthSummary.monthPnl >= 0 ? "+" : "-"}
                {currencySymbol}
                {formatMoney(monthSummary.monthPnl)}
              </span>
              <span className="text-[11px] font-mono text-muted mt-1 block">
                Avg/day: {monthSummary.avgDay >= 0 ? "+" : "-"}
                {currencySymbol}
                {formatMoney(monthSummary.avgDay)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-[10px] font-bold uppercase text-muted block">
                  Win / Loss Days
                </span>
                <span className="text-sm font-mono font-bold text-primary mt-1 block">
                  {monthSummary.winDays}W / {monthSummary.lossDays}L
                </span>
              </div>
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-[10px] font-bold uppercase text-muted block">
                  Active Days
                </span>
                <span className="text-sm font-mono font-bold text-primary mt-1 block">
                  {monthSummary.activeDays}d · {monthSummary.totalTrades}t
                </span>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between p-3 rounded-xl bg-base border border-subtle">
                <span className="text-secondary">Best Day</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {monthSummary.bestDay
                    ? `${format(
                        new Date((monthSummary.bestDay as { date: string }).date),
                        "dd MMM"
                      )} (+${currencySymbol}${formatMoney(
                        (monthSummary.bestDay as { pnl: number }).pnl
                      )})`
                    : "—"}
                </span>
              </div>
              <div className="flex justify-between p-3 rounded-xl bg-base border border-subtle">
                <span className="text-secondary">Worst Day</span>
                <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                  {monthSummary.worstDay
                    ? `${format(
                        new Date((monthSummary.worstDay as { date: string }).date),
                        "dd MMM"
                      )} (${
                        (monthSummary.worstDay as { pnl: number }).pnl >= 0 ? "+" : "-"
                      }${currencySymbol}${formatMoney(
                        (monthSummary.worstDay as { pnl: number }).pnl
                      )})`
                    : "—"}
                </span>
              </div>
            </div>

            <p className="text-xs text-muted text-center pt-1">
              Click any trading day on the calendar to inspect its trades.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
