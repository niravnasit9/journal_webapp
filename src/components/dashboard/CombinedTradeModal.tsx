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
  const [modalTab, setModalTab] = useState<"chart" | "entries" | "tags">("chart");
  const [activeShotIdx, setActiveShotIdx] = useState(0);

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
      setActiveShotIdx(0);
      setModalTab("chart");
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
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in"
        onClick={onClose}
      >
        <div
          className="w-full sm:max-w-3xl rounded-t-3xl sm:rounded-2xl bg-surface border border-default shadow-2xl overflow-hidden h-[94dvh] sm:h-auto sm:max-h-[92vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-subtle flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg sm:text-xl font-extrabold text-primary tracking-tight">
                  {trade.symbol}
                </h3>
                <span
                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded uppercase ${
                    trade.direction === "BUY"
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {trade.direction}
                </span>
                {isCombined && (
                  <span className="text-[11px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                    {trade.combined_entries!.length} Entries
                  </span>
                )}
                {activeStrategy && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                    {activeStrategy.name}
                  </span>
                )}
                {accountLabel && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-base border border-default text-secondary">
                    {accountLabel}
                  </span>
                )}
              </div>
              <p className="text-xs font-mono tabular-nums text-secondary mt-1">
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

          {/* Clean Summary Strip (Full prices, zero truncation) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-3 bg-base/60 border-b border-subtle">
            <div>
              <span className="text-[10px] font-bold uppercase text-muted block">
                {isCombined ? "Total " : ""}{isDomestic ? "Qty" : "Lots"}
              </span>
              <span className="text-sm font-mono tabular-nums font-extrabold text-primary">
                {isDomestic ? totalQty : Number(totalQty).toFixed(2)}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-muted block">
                Entry Price
              </span>
              <span className="text-xs sm:text-sm font-mono tabular-nums font-bold text-primary">
                {formatPrice(trade.open_price)}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-muted block">
                Exit Price
              </span>
              <span className="text-xs sm:text-sm font-mono tabular-nums font-bold text-primary">
                {formatPrice(trade.close_price)}
              </span>
            </div>
            <div className="sm:text-right">
              <span className="text-[10px] font-bold uppercase text-muted block">
                Net P&amp;L
              </span>
              <span
                className={`text-base font-mono tabular-nums font-extrabold ${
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

          {/* Simple 3-Tab Switcher */}
          <div className="px-4 pt-2.5 border-b border-subtle bg-elevated/40 flex items-center gap-1 overflow-x-auto no-scrollbar">
            {[
              { id: "chart", label: `Chart & Notes${screenshots.length > 0 ? ` (${screenshots.length})` : ""}`, icon: "la-image" },
              { id: "entries", label: isCombined ? `Entries (${trade.combined_entries!.length})` : "Details", icon: "la-list-ul" },
              { id: "tags", label: "Strategy & Tags", icon: "la-tags" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setModalTab(tab.id as any)}
                className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                  modalTab === tab.id
                    ? "border-blue-500 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-secondary hover:text-primary"
                }`}
              >
                <i className={`las ${tab.icon} text-sm`} />
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Tab Content */}
          <div className="p-4 overflow-y-auto space-y-4 flex-1">
            {modalTab === "chart" && (
              <div className="space-y-4">
                {/* Large Chart Viewer */}
                <div className="rounded-xl bg-base border border-default p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                      <i className="las la-chart-area text-blue-500 text-base" />
                      Trade Chart / Screenshots ({screenshots.length})
                    </span>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition-colors">
                      <i className={`las ${uploadingShots ? "la-spinner la-spin" : "la-camera"} text-sm`} />
                      <span>{uploadingShots ? "Uploading..." : "+ Add Screenshot"}</span>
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

                  {screenshots.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-default bg-surface py-10 px-4 text-center space-y-2">
                      <i className="las la-image text-3xl text-muted block" />
                      <p className="text-xs font-semibold text-secondary">
                        No chart screenshot added yet
                      </p>
                      <p className="text-[11px] text-muted">
                        Tap &ldquo;+ Add Screenshot&rdquo; above to attach one or multiple charts for this trade.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {(() => {
                        const safeIdx = Math.min(activeShotIdx, screenshots.length - 1);
                        const activeUrl = screenshots[safeIdx];
                        return (
                          <div className="relative rounded-xl overflow-hidden border border-default bg-slate-950 flex items-center justify-center min-h-[220px] sm:min-h-[300px]">
                            <img
                              src={activeUrl}
                              alt={`Chart screenshot ${safeIdx + 1}`}
                              onClick={() => setLightboxUrl(activeUrl)}
                              className="w-full max-h-[46dvh] sm:max-h-[380px] object-contain cursor-zoom-in"
                            />
                            {screenshots.length > 1 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveShotIdx(
                                      (safeIdx - 1 + screenshots.length) % screenshots.length
                                    )
                                  }
                                  aria-label="Previous screenshot"
                                  className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center cursor-pointer"
                                >
                                  <i className="las la-angle-left text-base" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveShotIdx((safeIdx + 1) % screenshots.length)
                                  }
                                  aria-label="Next screenshot"
                                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center cursor-pointer"
                                >
                                  <i className="las la-angle-right text-base" />
                                </button>
                              </>
                            )}
                            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setLightboxUrl(activeUrl)}
                                title="Zoom full screen"
                                className="px-2.5 py-1.5 rounded-lg bg-black/75 hover:bg-black text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <i className="las la-expand text-xs" />
                                <span>Zoom</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleRemoveScreenshot(activeUrl);
                                  setActiveShotIdx(0);
                                }}
                                title="Remove screenshot"
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <i className="las la-trash text-xs" />
                                <span className="hidden sm:inline">Remove</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()}

                      {screenshots.length > 1 && (
                        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                          {screenshots.map((url, idx) => (
                            <button
                              key={`${url}-${idx}`}
                              type="button"
                              onClick={() => setActiveShotIdx(idx)}
                              className={`relative w-20 h-14 rounded-lg overflow-hidden border-2 shrink-0 bg-slate-950 cursor-pointer transition-all ${
                                idx === Math.min(activeShotIdx, screenshots.length - 1)
                                  ? "border-blue-500 scale-[1.02]"
                                  : "border-default opacity-70 hover:opacity-100"
                              }`}
                            >
                              <img
                                src={url}
                                alt={`Thumbnail ${idx + 1}`}
                                className="w-full h-full object-contain"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Notes Card */}
                <div className="rounded-xl bg-base border border-default p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-primary">
                      Trade Notes
                    </label>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={savingMeta}
                      onClick={handleSaveTelemetry}
                    >
                      {savingMeta ? "Saving..." : "Save Notes"}
                    </Button>
                  </div>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Write why you took this trade, what worked, or any mistake..."
                    className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-xs sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-blue-500 resize-none"
                  />
                </div>
              </div>
            )}

            {modalTab === "tags" && (
              <div className="rounded-xl bg-base border border-default p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-primary">
                      Strategy &amp; Setup Tags
                    </h4>
                    <p className="text-[11px] text-secondary">
                      Tag your setup so Analytics can track what works best.
                    </p>
                  </div>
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-secondary mb-1">
                      Strategy
                    </label>
                    <select
                      value={strategyId}
                      onChange={(e) => setStrategyId(e.target.value)}
                      className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500"
                    >
                      <option value="">No Strategy Assigned</option>
                      {strategies.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-secondary mb-1">
                      Liquidity Sweep
                    </label>
                    <select
                      value={sweepType}
                      onChange={(e) => setSweepType(e.target.value as LiquiditySweepType)}
                      className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500"
                    >
                      {LIQUIDITY_SWEEP_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-secondary mb-1">
                      Fibonacci Zone
                    </label>
                    <select
                      value={fibZone}
                      onChange={(e) => setFibZone(e.target.value as FibZone)}
                      className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500"
                    >
                      {FIB_ZONE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-secondary mb-1">
                      Timeframe Confirmation
                    </label>
                    <select
                      value={tfConfirm}
                      onChange={(e) => setTfConfirm(e.target.value as TimeframeConfirmation)}
                      className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500"
                    >
                      {TF_CONFIRMATION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-subtle">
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
                      className="bg-surface border border-default rounded-lg px-2.5 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 focus:outline-none focus:border-blue-500"
                    >
                      <option value="BEFORE_SWEEP">Before Sweep</option>
                      <option value="AFTER_SWEEP">After Sweep</option>
                      <option value="AT_1R">At 1R</option>
                      <option value="AT_TARGET">Near Target</option>
                    </select>
                  )}
                </div>
              </div>
            )}

            {modalTab === "entries" && (
              <div className="space-y-3">
                {/* Single Trade Execution Breakdown */}
                {!isCombined && (
                  <div className="rounded-xl bg-base border border-subtle p-4 space-y-3">
                    <span className="text-xs font-bold text-primary block">
                      Trade Execution Breakdown
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <span className="text-[10px] text-muted uppercase block">Gross P&amp;L</span>
                        <span className={`font-mono tabular-nums font-bold ${(trade.profit_loss || 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                          {(trade.profit_loss || 0) >= 0 ? "+" : "-"}{formatMoney(trade.profit_loss || 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-muted uppercase block">Fees &amp; Swap</span>
                        <span className="font-mono tabular-nums font-semibold text-secondary">
                          {formatMoney((trade.commission || 0) + Math.abs(trade.swap || 0))}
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
                            className="w-7 h-7 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/25 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <i className={`las ${deletingEntryIdx === idx ? "la-spinner la-spin" : "la-trash"} text-sm`} />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono text-secondary pt-1 border-t border-subtle">
                        <span>
                          {getLocalJsDate(entry.open_time)
                            ? `${formatTradeDate(entry.open_time)} → ${formatTradeDate(entry.close_time)}`
                            : formatTradeDate(entry.close_time)}
                        </span>
                        <span>
                          <strong className="text-primary">{formatPrice(entry.open_price)}</strong> →{" "}
                          <strong className="text-primary">{formatPrice(entry.close_price)}</strong>
                        </span>
                      </div>
                      {entry.notes && (
                        <p className="text-[11px] text-muted truncate">{entry.notes}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Compact Single-Row Footer */}
          <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 border-t border-subtle flex items-center justify-between gap-2 bg-base/60 pb-[max(0.65rem,env(safe-area-inset-bottom))]">
            <span className="text-[11px] text-muted hidden sm:inline">
              {isCombined
                ? `Merged ${trade.combined_entries!.length} entries into 1 trade`
                : `Trade ID: ${trade.id.slice(0, 12)}`}
            </span>
            <div className="flex items-center justify-between sm:justify-end gap-1.5 w-full sm:w-auto">
              <Link
                href={`/trade/${trade.id}`}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
              >
                <i className="las la-play-circle text-sm" />
                <span>Replay</span>
              </Link>
              {onShare && (
                <button
                  type="button"
                  onClick={() => onShare(trade)}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-lg bg-surface border border-default hover:border-blue-500/40 text-primary text-xs font-semibold cursor-pointer"
                >
                  <i className="las la-share-alt text-sm" />
                  <span>Share</span>
                </button>
              )}
              {onUncombined && isCombined && (
                <button
                  type="button"
                  disabled={splitting}
                  onClick={handleUncombine}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <i className="las la-unlink text-sm" />
                  <span>{splitting ? "..." : "Split"}</span>
                </button>
              )}
              <button
                type="button"
                disabled={deletingTrade}
                onClick={handleDeleteWholeTrade}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer disabled:opacity-50"
                title="Delete trade"
              >
                <i className={`las ${deletingTrade ? "la-spinner la-spin" : "la-trash"} text-sm`} />
                <span>{deletingTrade ? "..." : "Delete"}</span>
              </button>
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
