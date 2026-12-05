"use client";

import { useState } from "react";
import Portal from "@/components/ui/Portal";
import { Button } from "@/components/ui/Button";
import { TradeDoc } from "@/lib/firebase/schema";
import { formatTradeDate, getLocalJsDate } from "@/lib/dateUtils";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { uncombineTradeGroup } from "@/lib/tradeCombine";
import toast from "react-hot-toast";

interface CombinedTradeModalProps {
  trade: TradeDoc | null;
  isDomestic: boolean;
  onClose: () => void;
  onUncombined?: (restoredTrades: TradeDoc[], originalCombinedId: string) => void;
}

export default function CombinedTradeModal({
  trade,
  isDomestic,
  onClose,
  onUncombined,
}: CombinedTradeModalProps) {
  const { role } = useAuth();
  const { isDemoMode } = useDemo();
  const [splitting, setSplitting] = useState(false);

  if (!trade || !trade.combined_entries || trade.combined_entries.length === 0) {
    return null;
  }

  const handleUncombine = async () => {
    setSplitting(true);
    try {
      const { restoredTrades, originalCombinedId } = await uncombineTradeGroup(
        trade,
        isDomestic,
        isDemoMode || role === "admin"
      );
      onUncombined?.(restoredTrades, originalCombinedId);
      toast.success(`Split back into ${restoredTrades.length} individual trades!`);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to uncombine trade.");
    } finally {
      setSplitting(false);
    }
  };

  const currencySymbol = isDomestic ? "₹" : "$";
  const formatPrice = (val: number) =>
    isDomestic ? Number(val || 0).toFixed(2) : Number(val || 0).toFixed(5);
  const formatMoney = (val: number) =>
    `${currencySymbol}${Math.abs(val).toLocaleString(isDomestic ? "en-IN" : "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const totalNet = isDomestic
    ? (trade as any).net_pnl ?? trade.profit_loss ?? 0
    : (trade.profit_loss || 0) - (trade.commission || 0);
  const totalQty =
    (trade as any).units ??
    trade.quantity ??
    (trade as any).lots ??
    trade.lot_size ??
    0;

  return (
    <Portal>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-in fade-in"
        onClick={onClose}
      >
        <div
          className="w-full max-w-2xl rounded-2xl bg-surface border border-default shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-subtle flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-extrabold text-primary">
                  {trade.symbol}
                </h3>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                    trade.direction === "BUY"
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {trade.direction}
                </span>
                <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                  {trade.combined_entries.length} Combined Entries
                </span>
              </div>
              <p className="text-xs font-mono text-muted mt-1">
                {getLocalJsDate(trade.open_time)
                  ? `${formatTradeDate(trade.open_time)} → ${formatTradeDate(trade.close_time)}`
                  : formatTradeDate(trade.close_time)}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-base border border-default flex items-center justify-center text-secondary hover:text-primary cursor-pointer shrink-0"
              aria-label="Close modal"
            >
              <i className="las la-times" />
            </button>
          </div>

          {/* Combined Summary Bar */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3 p-4 bg-base/50 border-b border-subtle">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase text-muted block">
                Total {isDomestic ? "Qty" : "Lots"}
              </span>
              <span className="text-sm font-mono font-extrabold text-primary">
                {isDomestic ? totalQty : Number(totalQty).toFixed(2)}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase text-muted block">
                Weighted Avg
              </span>
              <span className="text-xs sm:text-sm font-mono font-bold text-primary block truncate">
                {formatPrice(trade.open_price)} → {formatPrice(trade.close_price)}
              </span>
            </div>
            <div className="text-right min-w-0">
              <span className="text-[10px] font-bold uppercase text-muted block">
                Combined Net P&amp;L
              </span>
              <span
                className={`text-sm sm:text-base font-mono font-extrabold ${
                  totalNet >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {totalNet >= 0 ? "+" : "-"}
                {formatMoney(totalNet)}
              </span>
            </div>
          </div>

          {/* Individual Pyramided Entries */}
          <div className="p-4 overflow-y-auto space-y-2.5">
            {trade.combined_entries.map((entry, idx) => {
              const entryNet = isDomestic
                ? entry.net_pnl ?? entry.profit_loss ?? 0
                : (entry.profit_loss || 0) - (entry.commission || 0);
              const isWin = entryNet >= 0;

              return (
                <div
                  key={`${entry.id}-${idx}`}
                  className="rounded-xl bg-base border border-subtle p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-md bg-surface border border-default text-[11px] font-mono font-bold text-primary">
                        Entry #{idx + 1}
                      </span>
                      <span className="text-xs font-mono text-secondary">
                        {isDomestic ? "Qty" : "Lots"}:{" "}
                        <strong className="text-primary">
                          {isDomestic ? entry.size : Number(entry.size).toFixed(2)}
                        </strong>
                      </span>
                    </div>
                    <span
                      className={`text-sm font-mono font-extrabold shrink-0 ${
                        isWin
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {isWin ? "+" : "-"}
                      {formatMoney(entryNet)}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] font-mono text-secondary">
                    {getLocalJsDate(entry.open_time) ? (
                      <>
                        <span>
                          <strong className="text-primary">Open:</strong>{" "}
                          {formatTradeDate(entry.open_time)}
                        </span>
                        <span>
                          <strong className="text-primary">Close:</strong>{" "}
                          {formatTradeDate(entry.close_time)}
                        </span>
                      </>
                    ) : (
                      <span>
                        <strong className="text-primary">Time:</strong>{" "}
                        {formatTradeDate(entry.close_time)}
                      </span>
                    )}
                  </div>

                  <div className="text-[11px] font-mono text-secondary flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-subtle">
                    <span>
                      Price: <strong className="text-primary">{formatPrice(entry.open_price)}</strong> →{" "}
                      <strong className="text-primary">{formatPrice(entry.close_price)}</strong>
                    </span>
                    {entry.notes && (
                      <span className="text-muted truncate max-w-xs">{entry.notes}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer with Uncombine / Split Back */}
          <div className="p-4 border-t border-subtle flex flex-wrap items-center justify-between gap-2 bg-base/40">
            <span className="text-[11px] text-muted">
              Merged {trade.combined_entries.length} entries into 1 trade
            </span>
            <div className="flex items-center gap-2">
              {onUncombined && trade.combined_entries.length >= 2 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={splitting}
                  onClick={handleUncombine}
                  className="text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                >
                  {splitting ? "Splitting..." : "Uncombine / Split Back"}
                </Button>
              )}
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
