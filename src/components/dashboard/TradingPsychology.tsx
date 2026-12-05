"use client";

import { useMemo } from "react";
import { useUiStore } from "@/store/useUiStore";
import { TradeDoc } from "@/lib/firebase/schema";
import { format } from "date-fns";

interface TradingPsychologyProps {
  trades: TradeDoc[];
}

export default function TradingPsychology({ trades }: TradingPsychologyProps) {
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  const formatDate = (dateStr: string) => {
    try {
      return format(new Date(dateStr), "dd MMM yyyy · HH:mm");
    } catch {
      return dateStr;
    }
  };

  const getHeader = (t: TradeDoc) => {
    if (isDomestic) {
      const asset =
        t.domestic_segment === "FNO_OPTIONS"
          ? `${t.symbol} ${t.strike_price} ${t.option_type}`
          : t.symbol;
      const direction = t.direction === "BUY" ? "Long" : "Short";
      return `${asset} · ${direction} · ${t.quantity} Qty`;
    }
    const direction = t.direction === "BUY" ? "Long" : "Short";
    return `${t.symbol} · ${direction} · ${t.lot_size} Lots`;
  };

  const emotionSummary = useMemo(() => {
    const counts: Record<string, number> = {};
    trades.forEach((t) => {
      const key = t.emotion || "Neutral";
      counts[key] = (counts[key] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [trades]);

  const tradesWithNotesOrTags = useMemo(() => {
    const noted = trades.filter(
      (t) => (t.notes && t.notes.trim().length > 0) || t.emotion || (t.mistake_tags && t.mistake_tags.length > 0)
    );
    return (noted.length > 0 ? noted : trades).slice(0, 8);
  }, [trades]);

  return (
    <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-subtle pb-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-primary tracking-tight">
            Journal Notes &amp; Psychology
          </h2>
          <p className="text-xs text-secondary mt-0.5">
            Recent execution notes, emotional states, and mistake tags
          </p>
        </div>

        {emotionSummary.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {emotionSummary.slice(0, 4).map(([emotion, count]) => (
              <span
                key={emotion}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-elevated border border-subtle text-secondary"
              >
                {emotion}: <strong className="text-primary">{count}</strong>
              </span>
            ))}
          </div>
        )}
      </div>

      {trades.length === 0 ? (
        <div className="py-10 text-center border border-dashed border-default rounded-xl bg-base">
          <i className="las la-book-open text-3xl text-muted mb-2 block" />
          <p className="text-sm font-semibold text-primary">No journal entries yet</p>
          <p className="text-xs text-secondary mt-1">
            Add notes or emotion tags to your trades to track mindset patterns.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tradesWithNotesOrTags.map((t) => {
            const pnl = isDomestic
              ? t.net_pnl ?? t.profit_loss ?? 0
              : (t.profit_loss || 0) - (t.commission || 0);
            const isWin = pnl >= 0;

            return (
              <div
                key={t.id}
                className="rounded-xl bg-base border border-default p-4 flex flex-col justify-between gap-3 relative overflow-hidden"
              >
                <div
                  className={`absolute top-0 left-0 w-1 h-full ${
                    isWin ? "bg-emerald-500" : "bg-rose-500"
                  }`}
                />

                <div className="flex items-start justify-between gap-3 pl-2">
                  <div className="min-w-0">
                    <h3 className="font-bold text-primary text-sm truncate">
                      {getHeader(t)}
                    </h3>
                    <p className="text-[11px] text-muted font-mono mt-0.5">
                      {formatDate(t.open_time)}
                    </p>
                  </div>
                  <span
                    className={`text-sm font-mono font-bold shrink-0 ${
                      isWin
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {isWin ? "+" : "-"}
                    {isDomestic ? "₹" : "$"}
                    {Math.abs(pnl).toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>

                <p className="text-xs text-secondary leading-relaxed pl-2 line-clamp-3">
                  {t.notes || "No notes recorded for this trade."}
                </p>

                <div className="flex flex-wrap gap-1.5 pl-2 pt-1">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      t.emotion === "Confident"
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                        : t.emotion === "FOMO" || t.emotion === "Revenge"
                        ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                        : "bg-elevated text-secondary border-default"
                    }`}
                  >
                    {t.emotion || "Neutral"}
                  </span>
                  {t.mistake_tags?.map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
