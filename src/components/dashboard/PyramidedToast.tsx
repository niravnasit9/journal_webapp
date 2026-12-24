"use client";

import { useEffect, useState } from "react";
import { TradeDoc } from "@/lib/firebase/schema";

export interface PyramidedCluster {
  key: string;
  symbol: string;
  direction: "BUY" | "SELL" | string;
  trades: TradeDoc[];
}

interface PyramidedToastProps {
  clusters: PyramidedCluster[];
  combining: boolean;
  onCombine: (trades: TradeDoc[]) => void;
  onDismissCluster: (key: string) => void;
  durationMs?: number;
}

const SESSION_SEEN_KEY = "pyramided_toast_seen_v1";

/**
 * Floating notification toast for auto-detected pyramided trade groups.
 * Shows at most once per browser session and auto-hides after `durationMs` (default 5000ms).
 */
export default function PyramidedToast({
  clusters,
  combining,
  onCombine,
  onDismissCluster,
  durationMs = 5000,
}: PyramidedToastProps) {
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);

  const markSeenAndHide = () => {
    try {
      sessionStorage.setItem(SESSION_SEEN_KEY, "1");
    } catch {}
    setVisible(false);
  };

  useEffect(() => {
    if (clusters.length === 0) return;
    try {
      if (sessionStorage.getItem(SESSION_SEEN_KEY) === "1") return;
      sessionStorage.setItem(SESSION_SEEN_KEY, "1");
    } catch {}
    setVisible(true);
  }, [clusters.length]);

  useEffect(() => {
    if (!visible || paused || clusters.length === 0) return;
    const timer = setTimeout(() => {
      markSeenAndHide();
    }, durationMs);
    return () => clearTimeout(timer);
  }, [visible, paused, clusters.length, durationMs]);

  if (!visible || clusters.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="fixed top-3 right-3 left-3 sm:left-auto sm:top-5 sm:right-5 sm:w-[400px] z-50 rounded-2xl bg-surface/95 backdrop-blur-md border border-amber-500/40 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-3 duration-200"
    >
      <div className="p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center shrink-0">
              <i className="las la-layer-group text-base" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-primary truncate">
                Pyramided Trades Detected
              </p>
              <p className="text-[11px] text-secondary truncate">
                {clusters.length} group{clusters.length > 1 ? "s" : ""} can be merged into 1
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={markSeenAndHide}
            className="w-7 h-7 rounded-lg bg-base border border-default text-muted hover:text-primary flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Close notification"
          >
            <i className="las la-times text-xs" />
          </button>
        </div>

        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
          {clusters.slice(0, 3).map((cluster) => (
            <div
              key={cluster.key}
              className="rounded-xl bg-base/90 border border-default px-2.5 py-1.5 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-bold text-primary truncate">
                  {cluster.symbol}
                </span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                    cluster.direction === "BUY"
                      ? "bg-emerald-500/15 text-emerald-500"
                      : "bg-rose-500/15 text-rose-500"
                  }`}
                >
                  {cluster.direction}
                </span>
                <span className="text-[11px] font-mono text-secondary shrink-0">
                  {cluster.trades.length}x
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={combining}
                  onClick={() => onCombine(cluster.trades)}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 transition-colors"
                >
                  {combining ? "..." : `Combine ${cluster.trades.length}`}
                </button>
                <button
                  type="button"
                  onClick={() => onDismissCluster(cluster.key)}
                  className="w-6 h-6 rounded-lg bg-surface border border-default text-muted hover:text-primary flex items-center justify-center cursor-pointer"
                  title="Dismiss group"
                >
                  <i className="las la-times text-[10px]" />
                </button>
              </div>
            </div>
          ))}
          {clusters.length > 3 && (
            <p className="text-[10px] text-center text-muted font-medium pt-0.5">
              +{clusters.length - 3} more pyramided group{clusters.length - 3 > 1 ? "s" : ""}
            </p>
          )}
        </div>
      </div>

      {/* Auto-hide countdown bar */}
      <div className="h-0.5 w-full bg-amber-500/15 overflow-hidden">
        <div
          className={`h-full bg-amber-500 origin-left ${paused ? "" : "animate-pulse"}`}
          style={{ width: paused ? "100%" : "100%" }}
        />
      </div>
    </div>
  );
}
