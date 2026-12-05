"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { TradeDoc } from "@/lib/firebase/schema";
import { Button } from "@/components/ui/Button";
import { formatTradeDate, getTradeDuration } from "@/lib/dateUtils";
import toast from "react-hot-toast";

interface ShareTradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  trade: TradeDoc | null;
  currency: "USD" | "INR";
  onUpdated?: (tradeId: string, isPublic: boolean) => void;
}

export default function ShareTradeModal({
  isOpen,
  onClose,
  trade,
  currency,
  onUpdated,
}: ShareTradeModalProps) {
  const [mounted, setMounted] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Automatically ensure the trade is marked public whenever opened for sharing
  useEffect(() => {
    if (!isOpen || !trade) return;
    setCopied(false);
    if (!trade.is_public) {
      setPublishing(true);
      updateDoc(doc(db, "trades", trade.id), {
        is_public: true,
        shared_currency: currency,
        shared_at: new Date().toISOString(),
      })
        .then(() => {
          onUpdated?.(trade.id, true);
        })
        .catch((err) => {
          console.error("Failed to publish trade link:", err);
        })
        .finally(() => setPublishing(false));
    }
  }, [isOpen, trade?.id]);

  if (!isOpen || !trade || !mounted || typeof document === "undefined") return null;

  const isDomestic = currency === "INR" || Boolean(trade.domestic_segment);
  const symbol = isDomestic ? "₹" : "$";
  const netPnl = isDomestic
    ? trade.net_pnl ?? trade.profit_loss ?? 0
    : (trade.profit_loss || 0) - (trade.commission || 0);
  const grossPnl = isDomestic
    ? trade.gross_pnl ?? trade.profit_loss ?? 0
    : trade.profit_loss ?? 0;
  const fees = isDomestic ? trade.total_taxes ?? 0 : trade.commission ?? 0;
  const qty = trade.units ?? trade.quantity ?? trade.lots ?? trade.lot_size ?? 0;
  const isWin = netPnl >= 0;

  const shareUrl =
    typeof window !== "undefined" ? `${window.location.origin}/trade/${trade.id}` : "";

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    toast.success("Trade link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !navigator.share) return handleCopy();
    try {
      await navigator.share({
        title: `${trade.symbol} (${trade.direction}) — ProfitPulse`,
        text: `${trade.symbol} ${trade.direction} • Net P&L: ${
          isWin ? "+" : "-"
        }${symbol}${Math.abs(netPnl).toFixed(2)}`,
        url: shareUrl,
      });
    } catch {
      // cancelled
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface border border-default rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent */}
        <div className={`h-1.5 w-full ${isWin ? "bg-emerald-500" : "bg-rose-500"}`} />

        {/* Header */}
        <div className="px-5 py-4 border-b border-subtle flex items-center justify-between bg-elevated/40 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <i className="las la-share-alt text-lg" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-primary truncate">
                Share Trade Card
              </h2>
              <p className="text-xs text-muted font-mono truncate">
                {publishing ? "Preparing public link..." : "Public link ready"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-secondary hover:text-primary hover:bg-elevated flex items-center justify-center cursor-pointer shrink-0"
          >
            <i className="las la-times text-lg" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Detailed Trade Card Preview */}
          <div className="rounded-xl bg-base border border-default p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base sm:text-lg font-extrabold text-primary truncate">
                    {trade.symbol}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      trade.direction === "BUY"
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {trade.direction}
                  </span>
                  {trade.setup_grade && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                      {trade.setup_grade}
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-mono text-muted mt-1">
                  {formatTradeDate(trade.open_time)} → {formatTradeDate(trade.close_time)} ·{" "}
                  {getTradeDuration(trade.open_time, trade.close_time)}
                </p>
              </div>

              <div className="text-right shrink-0">
                <span className="text-[10px] font-bold uppercase text-muted block">
                  Net P&amp;L
                </span>
                <span
                  className={`text-lg sm:text-xl font-mono font-extrabold ${
                    isWin
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {isWin ? "+" : "-"}
                  {symbol}
                  {Math.abs(netPnl).toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-subtle text-xs">
              <div>
                <span className="text-[10px] text-muted uppercase font-semibold block">
                  Entry
                </span>
                <span className="font-mono font-bold text-primary">
                  {symbol}
                  {Number(trade.open_price || 0).toFixed(isDomestic ? 2 : 5)}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-muted uppercase font-semibold block">
                  Exit
                </span>
                <span className="font-mono font-bold text-primary">
                  {symbol}
                  {Number(trade.close_price || 0).toFixed(isDomestic ? 2 : 5)}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-muted uppercase font-semibold block">
                  {isDomestic ? "Qty" : "Lots"}
                </span>
                <span className="font-mono font-bold text-primary">{qty}</span>
              </div>
              <div>
                <span className="text-[10px] text-muted uppercase font-semibold block">
                  {isDomestic ? "Gross / Tax" : "Gross / Fee"}
                </span>
                <span className="font-mono font-semibold text-secondary">
                  {symbol}
                  {Math.abs(grossPnl).toFixed(2)} / {symbol}
                  {Number(fees).toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Share URL & Actions */}
          <div className="rounded-xl bg-base border border-default p-4 space-y-3">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-muted">
              Public Trade URL
            </label>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={shareUrl}
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 bg-surface border border-default rounded-lg px-3 py-2 text-xs font-mono text-primary outline-none"
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleCopy}
                className="shrink-0"
              >
                <i className={`las ${copied ? "la-check" : "la-copy"} text-base mr-1`} />
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <a
                href={`/trade/${trade.id}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
              >
                <span>Open Full Shared View</span>
                <i className="las la-external-link-alt text-sm" />
              </a>

              {typeof navigator !== "undefined" && "share" in navigator && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="text-xs font-semibold text-secondary hover:text-primary flex items-center gap-1 cursor-pointer"
                >
                  <i className="las la-share-square text-sm" />
                  Share via device
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
