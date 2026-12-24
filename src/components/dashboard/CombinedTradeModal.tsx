"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Portal from "@/components/ui/Portal";
import { Button } from "@/components/ui/Button";
import {
  BreakevenState,
  FibZone,
  LiquiditySweepType,
  StrategyDoc,
  TimeframeConfirmation,
  TradeDoc,
} from "@/lib/firebase/schema";
import { formatTradeDate, getLocalJsDate, getTradeDuration } from "@/lib/dateUtils";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { removeEntryFromCombinedTrade, uncombineTradeGroup } from "@/lib/tradeCombine";
import { deleteManualTradeClient } from "@/lib/tradeClientActions";
import { db } from "@/lib/firebase/config";
import { doc, setDoc } from "firebase/firestore";
import {
  FIB_ZONE_OPTIONS,
  LIQUIDITY_SWEEP_OPTIONS,
  TF_CONFIRMATION_OPTIONS,
} from "@/config/strategies";
import toast from "react-hot-toast";

interface CombinedTradeModalProps {
  trade: TradeDoc | null;
  isDomestic: boolean;
  accountLabel?: string;
  strategies?: StrategyDoc[];
  onClose: () => void;
  onUncombined?: (restoredTrades: TradeDoc[], originalCombinedId: string) => void;
  onUpdated?: (updatedTrade: TradeDoc) => void;
  onDeleted?: (deletedTradeId: string) => void;
  onShare?: (trade: TradeDoc) => void;
}

export default function CombinedTradeModal({
  trade,
  isDomestic,
  accountLabel,
  strategies = [],
  onClose,
  onUncombined,
  onUpdated,
  onDeleted,
  onShare,
}: CombinedTradeModalProps) {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();
  const [splitting, setSplitting] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [deletingTrade, setDeletingTrade] = useState(false);
  const [deletingEntryIdx, setDeletingEntryIdx] = useState<number | null>(null);
  const [uploadingShots, setUploadingShots] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [strategyId, setStrategyId] = useState("");
  const [sweepType, setSweepType] = useState<LiquiditySweepType>("NONE");
  const [fibZone, setFibZone] = useState<FibZone>("NONE");
  const [tfConfirm, setTfConfirm] = useState<TimeframeConfirmation>("NONE");
  const [c2cMoved, setC2cMoved] = useState(false);
  const [c2cTiming, setC2cTiming] = useState<NonNullable<BreakevenState["timing"]>>("AT_1R");
  const [notes, setNotes] = useState("");
  const [screenshots, setScreenshots] = useState<string[]>([]);

  useEffect(() => {
    if (trade) {
      setStrategyId(trade.strategy_id || "");
      setSweepType(trade.sweep_type || "NONE");
      setFibZone(trade.fib_zone || "NONE");
      setTfConfirm(trade.tf_confirmation || "NONE");
      setC2cMoved(Boolean(trade.breakeven_c2c?.moved));
      setC2cTiming(trade.breakeven_c2c?.timing || "AT_1R");
      setNotes(trade.notes || "");
      const merged = Array.from(
        new Set(
          [
            ...(trade.screenshot_urls || []),
            ...(trade.screenshot_url ? [trade.screenshot_url] : []),
            ...(trade.entry_chart_url ? [trade.entry_chart_url] : []),
            ...(trade.exit_chart_url ? [trade.exit_chart_url] : []),
          ].filter(Boolean)
        )
      );
      setScreenshots(merged);
    }
  }, [trade]);

  if (!trade) {
    return null;
  }

  const isCombined = Boolean(trade.combined_entries && trade.combined_entries.length > 1);
  const activeStrategy = strategies.find((s) => s.id === strategyId);

  const compressImageToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.onload = () => {
        const rawUrl = String(reader.result || "");
        // Keep GIFs or small files (< 1.5MB) untouched
        if (file.type === "image/gif" || file.size <= 1.5 * 1024 * 1024) {
          resolve(rawUrl);
          return;
        }
        const img = new Image();
        img.onerror = () => resolve(rawUrl);
        img.onload = () => {
          const maxDim = 1600;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", 0.85));
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });

  const handleUploadScreenshots = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    if (!user) {
      toast.error("Please login to upload screenshots.");
      return;
    }

    setUploadingShots(true);
    try {
      const idToken = await user.getIdToken();
      const uploadedUrls: string[] = [];

      for (const file of files) {
        if (file.size > 15 * 1024 * 1024) {
          toast.error(`${file.name} is larger than 15MB`);
          continue;
        }
        const dataUrl = await compressImageToDataUrl(file);

        const res = await fetch("/api/upload", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ image: dataUrl }),
        });
        const text = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          // non-JSON response (e.g. 413 Payload Too Large)
        }
        if (!res.ok || !json?.url) {
          throw new Error(json?.error || `Upload failed (${res.status}) for ${file.name}`);
        }
        uploadedUrls.push(json.url);
      }

      if (uploadedUrls.length > 0) {
        const nextShots = Array.from(new Set([...screenshots, ...uploadedUrls]));
        setScreenshots(nextShots);
        const patch: Partial<TradeDoc> = {
          screenshot_urls: nextShots,
          screenshot_url: nextShots[0] || "",
        };
        if (!(isDemoMode || role === "admin")) {
          await setDoc(doc(db, "trades", trade.id), patch, { merge: true });
        }
        onUpdated?.({ ...trade, ...patch });
        toast.success(`Uploaded ${uploadedUrls.length} screenshot${uploadedUrls.length > 1 ? "s" : ""}!`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload screenshots");
    } finally {
      setUploadingShots(false);
    }
  };

  const handleRemoveScreenshot = async (urlToRemove: string) => {
    const nextShots = screenshots.filter((u) => u !== urlToRemove);
    setScreenshots(nextShots);
    const patch: Partial<TradeDoc> = {
      screenshot_urls: nextShots,
      screenshot_url: nextShots[0] || "",
    };
    try {
      if (!(isDemoMode || role === "admin")) {
        await setDoc(doc(db, "trades", trade.id), patch, { merge: true });
      }
      onUpdated?.({ ...trade, ...patch });
      toast.success("Screenshot removed");
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove screenshot");
    }
  };

  const handleSaveTelemetry = async () => {
    setSavingMeta(true);
    const patch: Partial<TradeDoc> = {
      strategy_id: strategyId,
      sweep_type: sweepType,
      fib_zone: fibZone,
      tf_confirmation: tfConfirm,
      notes: notes.trim(),
      screenshot_urls: screenshots,
      screenshot_url: screenshots[0] || "",
      breakeven_c2c: c2cMoved
        ? {
            moved: true,
            timing: c2cTiming,
            moved_price: trade.open_price ?? 0,
          }
        : {
            moved: false,
          },
    };
    try {
      if (!(isDemoMode || role === "admin")) {
        await setDoc(doc(db, "trades", trade.id), patch, { merge: true });
      }
      onUpdated?.({ ...trade, ...patch });
      toast.success("Execution telemetry saved!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to save telemetry.");
    } finally {
      setSavingMeta(false);
    }
  };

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

  const handleDeleteWholeTrade = async () => {
    if (!window.confirm("Delete this trade entry permanently?")) return;
    setDeletingTrade(true);
    try {
      if (!(isDemoMode || role === "admin")) {
        const res = await deleteManualTradeClient(trade.id, trade.account_id);
        if (!res.success) throw new Error(res.error || "Failed to delete trade");
      }
      toast.success("Trade deleted");
      onDeleted?.(trade.id);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete trade");
    } finally {
      setDeletingTrade(false);
    }
  };

  const handleDeleteCombinedEntry = async (entryIndex: number) => {
    if (!window.confirm(`Delete Entry #${entryIndex + 1} from this combined trade?`)) return;
    setDeletingEntryIdx(entryIndex);
    try {
      const updated = await removeEntryFromCombinedTrade(
        trade,
        entryIndex,
        isDomestic,
        isDemoMode || role === "admin"
      );
      onUpdated?.(updated);
      toast.success(`Entry #${entryIndex + 1} removed`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove entry");
    } finally {
      setDeletingEntryIdx(null);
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
                {isCombined && (
                  <span className="text-[11px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                    {trade.combined_entries!.length} Combined Entries
                  </span>
                )}
                {activeStrategy && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                    {activeStrategy.name}
                  </span>
                )}
                {accountLabel && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-base border border-default text-secondary">
                    {accountLabel}
                  </span>
                )}
              </div>
              <p className="text-xs font-mono tabular-nums text-muted mt-1">
                {getLocalJsDate(trade.open_time)
                  ? `${formatTradeDate(trade.open_time)} → ${formatTradeDate(trade.close_time)} · ${getTradeDuration(trade.open_time, trade.close_time)}`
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

          {/* Summary Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-base/50 border-b border-subtle">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase text-muted block">
                {isCombined ? "Total " : ""}{isDomestic ? "Qty" : "Lots"}
              </span>
              <span className="text-sm font-mono tabular-nums font-extrabold text-primary">
                {isDomestic ? totalQty : Number(totalQty).toFixed(2)}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase text-muted block">
                {isCombined ? "Weighted Avg" : "Entry → Exit"}
              </span>
              <span className="text-xs sm:text-sm font-mono tabular-nums font-bold text-primary block truncate">
                {formatPrice(trade.open_price)} → {formatPrice(trade.close_price)}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase text-muted block">
                Fees &amp; Swap
              </span>
              <span className="text-xs sm:text-sm font-mono tabular-nums font-semibold text-secondary block">
                {formatMoney((trade.commission || 0) + Math.abs(trade.swap || 0))}
              </span>
            </div>
            <div className="text-right min-w-0">
              <span className="text-[10px] font-bold uppercase text-muted block">
                {isCombined ? "Combined Net P&L" : "Net P&L"}
              </span>
              <span
                className={`text-sm sm:text-base font-mono tabular-nums font-extrabold ${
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

          {/* Individual Pyramided Entries + Execution Telemetry */}
          <div className="p-4 overflow-y-auto space-y-3">
            {/* Liquidity Sweep, Fib Zone & C2C Breakeven Telemetry */}
            <div className="rounded-xl bg-base border border-subtle p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                  Setup &amp; Breakeven (C2C) Telemetry
                </span>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={savingMeta}
                  onClick={handleSaveTelemetry}
                >
                  {savingMeta ? "Saving..." : "Save Tags"}
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={strategyId}
                  onChange={(e) => setStrategyId(e.target.value)}
                  className="bg-surface border border-default rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500"
                  aria-label="Strategy / Setup"
                >
                  <option value="">Strategy: No Strategy Assigned</option>
                  {strategies.map((s) => (
                    <option key={s.id} value={s.id}>
                      Strategy: {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={sweepType}
                  onChange={(e) => setSweepType(e.target.value as LiquiditySweepType)}
                  className="bg-surface border border-default rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500"
                >
                  {LIQUIDITY_SWEEP_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      Sweep: {o.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={fibZone}
                  onChange={(e) => setFibZone(e.target.value as FibZone)}
                  className="bg-surface border border-default rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500"
                >
                  {FIB_ZONE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      Fib: {o.label}
                    </option>
                  ))}
                </select>
                <select
                  value={tfConfirm}
                  onChange={(e) => setTfConfirm(e.target.value as TimeframeConfirmation)}
                  className="bg-surface border border-default rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500"
                >
                  {TF_CONFIRMATION_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      TF: {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={c2cMoved}
                    onChange={(e) => setC2cMoved(e.target.checked)}
                    className="rounded border-default text-blue-600 focus:ring-blue-500"
                  />
                  Moved SL to Breakeven (C2C)
                </label>
                {c2cMoved && (
                  <select
                    value={c2cTiming}
                    onChange={(e) =>
                      setC2cTiming(e.target.value as NonNullable<BreakevenState["timing"]>)
                    }
                    className="bg-surface border border-default rounded-lg px-2.5 py-1 text-xs font-semibold text-amber-600 dark:text-amber-400 focus:outline-none focus:border-blue-500"
                  >
                    <option value="BEFORE_SWEEP">Before Sweep</option>
                    <option value="AFTER_SWEEP">After Sweep</option>
                    <option value="AT_1R">At 1R</option>
                    <option value="AT_TARGET">Near Target</option>
                  </select>
                )}
              </div>

              <div className="pt-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted mb-1">
                  Execution Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add execution notes, emotions, or post-trade review..."
                  className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-xs text-primary placeholder:text-muted focus:outline-none focus:border-blue-500 resize-none"
                />
              </div>

              {/* Multiple Trade Screenshots */}
              <div className="pt-2 border-t border-subtle space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Trade Screenshots ({screenshots.length})
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer transition-colors">
                    <i className={`las ${uploadingShots ? "la-spinner la-spin" : "la-camera"} text-sm`} />
                    <span>{uploadingShots ? "Uploading..." : "+ Add Screenshots"}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      disabled={uploadingShots}
                      onChange={handleUploadScreenshots}
                      className="hidden"
                    />
                  </label>
                </div>

                {screenshots.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {screenshots.map((url, idx) => (
                      <div
                        key={`${url}-${idx}`}
                        className="relative group rounded-xl overflow-hidden border border-default bg-slate-950/80 aspect-video"
                      >
                        <img
                          src={url}
                          alt={`Trade screenshot ${idx + 1}`}
                          onClick={() => setLightboxUrl(url)}
                          className="w-full h-full object-contain cursor-pointer hover:opacity-90 transition-opacity"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveScreenshot(url);
                          }}
                          title="Remove screenshot"
                          aria-label="Remove screenshot"
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/75 hover:bg-rose-600 text-white flex items-center justify-center text-xs cursor-pointer transition-colors"
                        >
                          <i className="las la-times" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Single Trade Execution Breakdown */}
            {!isCombined && (
              <div className="rounded-xl bg-base border border-subtle p-3.5 space-y-2.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                  Execution Breakdown
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-muted uppercase block">Gross P&amp;L</span>
                    <span className={`font-mono tabular-nums font-bold ${(trade.profit_loss || 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                      {(trade.profit_loss || 0) >= 0 ? "+" : "-"}{formatMoney(trade.profit_loss || 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted uppercase block">Duration</span>
                    <span className="font-mono tabular-nums font-semibold text-primary">
                      {getTradeDuration(trade.open_time, trade.close_time)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted uppercase block">Pips / Points</span>
                    <span className="font-mono tabular-nums font-semibold text-primary">
                      {trade.pips ? `${trade.pips > 0 ? "+" : ""}${trade.pips}` : "—"}
                    </span>
                  </div>
                </div>
                {trade.mistake_tags && trade.mistake_tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-subtle">
                    <span className="text-[10px] font-bold uppercase text-muted mr-1">Mistakes:</span>
                    {trade.mistake_tags.map((m, i) => (
                      <span key={i} className="text-[10px] font-semibold px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                        {m}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(trade.combined_entries || []).map((entry, idx) => {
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
                    <div className="flex items-center gap-2 shrink-0">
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
                      <button
                        type="button"
                        disabled={deletingEntryIdx === idx}
                        onClick={() => handleDeleteCombinedEntry(idx)}
                        title={`Delete Entry #${idx + 1}`}
                        aria-label={`Delete Entry #${idx + 1}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <i className={`las ${deletingEntryIdx === idx ? "la-spinner la-spin" : "la-trash"} text-base`} />
                      </button>
                    </div>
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

          {/* Footer with Replay, Share & Uncombine */}
          <div className="p-4 border-t border-subtle flex flex-wrap items-center justify-between gap-2 bg-base/40">
            <span className="text-[11px] text-muted">
              {isCombined
                ? `Merged ${trade.combined_entries!.length} entries into 1 trade`
                : `Trade ID: ${trade.id.slice(0, 12)}`}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/trade/${trade.id}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
              >
                <i className="las la-play-circle text-sm" />
                Replay
              </Link>
              {onShare && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onShare(trade)}
                  leftIcon={<i className="las la-share-alt text-sm" />}
                >
                  Share
                </Button>
              )}
              {onUncombined && isCombined && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={splitting}
                  onClick={handleUncombine}
                  className="text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/10"
                >
                  {splitting ? "Splitting..." : "Uncombine"}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={deletingTrade}
                onClick={handleDeleteWholeTrade}
                className="text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                leftIcon={<i className="las la-trash text-sm" />}
              >
                {deletingTrade ? "Deleting..." : "Delete"}
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        </div>
      </div>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[10000] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-xl cursor-pointer"
            aria-label="Close preview"
          >
            <i className="las la-times" />
          </button>
          <img
            src={lightboxUrl}
            alt="Screenshot preview"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-xl shadow-2xl object-contain"
          />
        </div>
      )}
    </Portal>
  );
}
