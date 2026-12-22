"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { TradeDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/ui/Logo";
import { formatTradeDate, getTradeDuration } from "@/lib/dateUtils";
import InteractiveTradeReplay from "@/components/trade/InteractiveTradeReplay";
import { PrivacyGuardWrapper } from "@/components/shared/PrivacyGuardWrapper";
import { FIB_ZONE_OPTIONS, LIQUIDITY_SWEEP_OPTIONS } from "@/config/strategies";
import toast from "react-hot-toast";

export default function PublicTradePage() {
  const params = useParams();
  const id = params.id as string;

  const [trade, setTrade] = useState<TradeDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!id) return;
    const loadTrade = async () => {
      try {
        const docSnap = await getDoc(doc(db, "trades", id));
        if (!docSnap.exists()) {
          setError("Trade not found.");
          return;
        }
        setTrade(docSnap.data() as TradeDoc);
      } catch (err: any) {
        console.error("Error fetching shared trade:", err);
        if (err?.code === "permission-denied") {
          setError("This trade has not been shared publicly yet.");
        } else {
          setError("Unable to load this shared trade.");
        }
      } finally {
        setLoading(false);
      }
    };
    loadTrade();
  }, [id]);

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    toast.success("Link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-base flex flex-col items-center justify-center p-6">
        <LoadingSpinner className="w-10 h-10 border-[3px]" />
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-secondary">
          Loading shared trade...
        </p>
      </div>
    );
  }

  if (error || !trade) {
    return (
      <div className="min-h-screen bg-base flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full rounded-2xl bg-surface border border-default p-8 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <i className="las la-lock text-3xl" />
          </div>
          <h1 className="text-xl font-bold text-primary">Trade Unavailable</h1>
          <p className="text-sm text-secondary leading-relaxed">
            {error || "This trade could not be loaded."}
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
          >
            Return to ProfitPulse
          </Link>
        </div>
      </div>
    );
  }

  const isDomestic =
    trade.shared_currency === "INR" || Boolean(trade.domestic_segment);
  const currencySymbol = isDomestic ? "₹" : "$";
  const grossPnl = isDomestic
    ? trade.gross_pnl ?? trade.profit_loss ?? 0
    : trade.profit_loss ?? 0;
  const fees = isDomestic ? trade.total_taxes ?? 0 : trade.commission ?? 0;
  const netPnl = isDomestic
    ? trade.net_pnl ?? trade.profit_loss ?? 0
    : (trade.profit_loss || 0) - (trade.commission || 0);
  const isWin = netPnl >= 0;
  const qty = trade.units ?? trade.quantity ?? trade.lots ?? trade.lot_size ?? 0;
  const priceDecimals = isDomestic ? 2 : 5;
  const assetTitle =
    isDomestic && trade.domestic_segment === "FNO_OPTIONS"
      ? `${trade.symbol} ${trade.strike_price || ""} ${trade.option_type || ""}`.trim()
      : trade.symbol;

  const openPrice = Number(trade.open_price || 0);
  const closePrice = Number(trade.close_price || 0);
  const priceDiff = closePrice - openPrice;
  const priceMovePct = openPrice > 0 ? (priceDiff / openPrice) * 100 : 0;
  const taxes = trade.tax_breakdown || {};

  const formatAmt = (val: number) =>
    `${currencySymbol}${Math.abs(val).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <div className="min-h-screen bg-base text-primary transition-colors pb-14">
      {/* Top Bar */}
      <header className="border-b border-default bg-surface/90 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-elevated border border-default text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <i className={`las ${copied ? "la-check text-emerald-500" : "la-link"} text-sm`} />
              <span>{copied ? "Copied" : "Copy Link"}</span>
            </button>
            <ThemeToggle variant="icon" />
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-5">
        {/* Hero Trade Receipt Card */}
        <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
          <div className={`h-1.5 w-full ${isWin ? "bg-emerald-500" : "bg-rose-500"}`} />
          <div className="p-5 sm:p-7 space-y-6">
            {/* Top Row: Identity + Net P&L */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
              <div className="space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                      isWin
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                        : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                    }`}
                  >
                    {isWin ? "Winning Trade" : "Loss Trade"}
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                      trade.direction === "BUY"
                        ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                        : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {trade.direction === "BUY" ? "LONG / BUY" : "SHORT / SELL"}
                  </span>
                  {trade.domestic_segment && (
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-elevated border border-subtle text-secondary">
                      {trade.domestic_segment}
                    </span>
                  )}
                  {trade.setup_grade && (
                    <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-elevated border border-default text-primary">
                      Grade {trade.setup_grade}
                    </span>
                  )}
                  {trade.sweep_type && trade.sweep_type !== "NONE" && (
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                      {LIQUIDITY_SWEEP_OPTIONS.find((o) => o.value === trade.sweep_type)?.shortLabel || trade.sweep_type}
                    </span>
                  )}
                  {trade.fib_zone && trade.fib_zone !== "NONE" && (
                    <span className="text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                      {FIB_ZONE_OPTIONS.find((o) => o.value === trade.fib_zone)?.label || trade.fib_zone}
                    </span>
                  )}
                  {trade.breakeven_c2c?.moved && (
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                      C2C Breakeven
                    </span>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl font-extrabold text-primary tracking-tight">
                  {assetTitle}
                </h1>

                <p className="text-xs font-mono text-secondary">
                  {formatTradeDate(trade.open_time)} → {formatTradeDate(trade.close_time)} ·{" "}
                  <strong className="text-primary">
                    {getTradeDuration(trade.open_time, trade.close_time)}
                  </strong>
                </p>
              </div>

              <div className="sm:text-right shrink-0 rounded-xl bg-base border border-subtle p-4 sm:min-w-[210px]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                  Net Realized P&amp;L
                </span>
                <span
                  className={`text-2xl sm:text-3xl font-mono tabular-nums font-extrabold mt-0.5 block ${
                    isWin
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  <PrivacyGuardWrapper
                    hideAmounts={Boolean(trade.hide_monetary_amounts)}
                    maskedPlaceholder={`${priceMovePct >= 0 ? "+" : ""}${priceMovePct.toFixed(2)}%`}
                  >
                    {isWin ? "+" : "-"}
                    {formatAmt(netPnl)}
                  </PrivacyGuardWrapper>
                </span>
                <span className="text-[11px] font-mono tabular-nums text-muted mt-1 block">
                  <PrivacyGuardWrapper
                    hideAmounts={Boolean(trade.hide_monetary_amounts)}
                    maskedPlaceholder="Monetary amounts hidden"
                  >
                    Gross {grossPnl >= 0 ? "+" : "-"}
                    {formatAmt(grossPnl)} − Fees {formatAmt(fees)}
                  </PrivacyGuardWrapper>
                </span>
              </div>
            </div>

            {/* Visual Entry -> Exit Price Strip */}
            <div className="rounded-xl bg-base border border-default p-4">
              <div className="grid grid-cols-3 items-center gap-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                    Entry Price
                  </span>
                  <span className="text-sm sm:text-base font-mono font-bold text-primary mt-0.5 block">
                    {currencySymbol}
                    {openPrice.toFixed(priceDecimals)}
                  </span>
                </div>

                <div className="flex flex-col items-center justify-center">
                  <span
                    className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md ${
                      priceDiff >= 0
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {priceMovePct >= 0 ? "+" : ""}
                    {priceMovePct.toFixed(2)}%
                  </span>
                  <div className="w-full flex items-center gap-1 mt-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                    <div className="h-0.5 flex-1 bg-border-default bg-elevated" />
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isWin ? "bg-emerald-500" : "bg-rose-500"
                      }`}
                    />
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                    Exit Price
                  </span>
                  <span className="text-sm sm:text-base font-mono font-bold text-primary mt-0.5 block">
                    {currencySymbol}
                    {closePrice.toFixed(priceDecimals)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Two-Column Detailed Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Left: Position & Risk Scorecard */}
          <div className="rounded-2xl bg-surface border border-default p-5 space-y-4">
            <h2 className="text-xs font-bold text-muted uppercase tracking-wider border-b border-subtle pb-2.5 flex items-center gap-2">
              <i className="las la-sliders-h text-base text-blue-600 dark:text-blue-400" />
              Position &amp; Risk Metrics
            </h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-muted block">
                  {isDomestic ? "Quantity" : "Lots / Size"}
                </span>
                <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                  {qty}
                </span>
              </div>
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-muted block">Duration</span>
                <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                  {getTradeDuration(trade.open_time, trade.close_time)}
                </span>
              </div>
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-muted block">Stop Loss</span>
                <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                  {trade.stop_loss_price
                    ? `${currencySymbol}${Number(trade.stop_loss_price).toFixed(priceDecimals)}`
                    : "—"}
                </span>
              </div>
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-muted block">Take Profit</span>
                <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                  {trade.take_profit_price
                    ? `${currencySymbol}${Number(trade.take_profit_price).toFixed(priceDecimals)}`
                    : "—"}
                </span>
              </div>
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-muted block">
                  {isDomestic ? "R:R Ratio" : "Pips / R:R"}
                </span>
                <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                  {isDomestic
                    ? trade.risk_reward_ratio
                      ? `1:${trade.risk_reward_ratio}`
                      : "—"
                    : `${trade.pips ? `${trade.pips.toFixed(1)}p` : "—"} · ${
                        trade.risk_reward_ratio ? `1:${trade.risk_reward_ratio}` : "—"
                      }`}
                </span>
              </div>
              <div className="rounded-xl bg-base border border-subtle p-3">
                <span className="text-muted block">Execution</span>
                <span className="font-semibold text-primary text-sm mt-0.5 block">
                  {trade.execution_score || "Logged"}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Charges & Psychology */}
          <div className="rounded-2xl bg-surface border border-default p-5 space-y-4">
            <h2 className="text-xs font-bold text-muted uppercase tracking-wider border-b border-subtle pb-2.5 flex items-center gap-2">
              <i className="las la-receipt text-base text-blue-600 dark:text-blue-400" />
              {isDomestic ? "Taxes & Charges" : "Fees & Execution Excursion"}
            </h2>
            {isDomestic ? (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-base border border-subtle p-3">
                  <span className="text-muted block">Brokerage</span>
                  <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                    ₹{Number(taxes.brokerage || 0).toFixed(2)}
                  </span>
                </div>
                <div className="rounded-xl bg-base border border-subtle p-3">
                  <span className="text-muted block">STT &amp; Exchange</span>
                  <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                    ₹{Number((taxes.stt || 0) + (taxes.transaction_charges || 0)).toFixed(2)}
                  </span>
                </div>
                <div className="rounded-xl bg-base border border-subtle p-3">
                  <span className="text-muted block">GST &amp; Stamp</span>
                  <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                    ₹{Number((taxes.gst || 0) + (taxes.stamp_duty || 0)).toFixed(2)}
                  </span>
                </div>
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 p-3">
                  <span className="text-rose-600 dark:text-rose-400 block">Total Charges</span>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400 text-sm mt-0.5 block">
                    ₹{Number(fees).toFixed(2)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-base border border-subtle p-3">
                  <span className="text-muted block">Commission</span>
                  <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                    ${Number(trade.commission || 0).toFixed(2)}
                  </span>
                </div>
                <div className="rounded-xl bg-base border border-subtle p-3">
                  <span className="text-muted block">Swap</span>
                  <span className="font-mono font-bold text-primary text-sm mt-0.5 block">
                    ${Number(trade.swap || 0).toFixed(2)}
                  </span>
                </div>
                <div className="rounded-xl bg-base border border-subtle p-3">
                  <span className="text-muted block">MFE (Best)</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm mt-0.5 block">
                    {trade.mfe_pips ? `+${trade.mfe_pips}p` : "—"}
                  </span>
                </div>
                <div className="rounded-xl bg-base border border-subtle p-3">
                  <span className="text-muted block">MAE (Drawdown)</span>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400 text-sm mt-0.5 block">
                    {trade.mae_pips ? `-${trade.mae_pips}p` : "—"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Interactive Trade Replay */}
        <InteractiveTradeReplay
          trade={trade}
          isDomestic={isDomestic}
          currencySymbol={currencySymbol}
        />

        {/* Notes & Psychology */}
        <div className="rounded-2xl bg-surface border border-default p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
            <h2 className="text-xs font-bold text-muted uppercase tracking-wider flex items-center gap-2">
              <i className="las la-brain text-base text-blue-600 dark:text-blue-400" />
              Journal Notes &amp; Mindset
            </h2>
            <div className="flex flex-wrap gap-1.5">
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-elevated border border-default text-primary">
                {trade.emotion || "Neutral"}
              </span>
              {trade.mistake_tags?.map((tag) => (
                <span
                  key={tag}
                  className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
          <p className="text-sm text-secondary leading-relaxed whitespace-pre-wrap">
            {trade.notes || "No post-trade notes were recorded for this execution."}
          </p>
        </div>

        {/* Screenshots */}
        {(trade.entry_chart_url ||
          trade.exit_chart_url ||
          trade.screenshot_url ||
          (trade.screenshot_urls && trade.screenshot_urls.length > 0)) && (
          <div className="rounded-2xl bg-surface border border-default p-5 space-y-4">
            <h2 className="text-xs font-bold text-muted uppercase tracking-wider">
              Chart Snapshots
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {Array.from(
                new Set(
                  [
                    ...(trade.screenshot_urls || []),
                    ...(trade.entry_chart_url ? [trade.entry_chart_url] : []),
                    ...(trade.exit_chart_url ? [trade.exit_chart_url] : []),
                    ...(trade.screenshot_url ? [trade.screenshot_url] : []),
                  ].filter(Boolean)
                )
              ).map((url, idx) => (
                <div key={`${url}-${idx}`} className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted block">
                    Snapshot #{idx + 1}
                  </span>
                  <img
                    src={url}
                    alt={`Chart snapshot ${idx + 1}`}
                    className="w-full rounded-xl border border-default object-cover"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer CTA */}
        <div className="rounded-2xl bg-surface border border-default p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-secondary">
            Logged and analyzed with <strong className="text-primary">ProfitPulse</strong>
          </p>
          <Link
            href="/register"
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
          >
            Start Your Free Journal
          </Link>
        </div>
      </main>
    </div>
  );
}
