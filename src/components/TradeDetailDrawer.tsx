"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { TradeDoc } from '@/lib/firebase/schema';
import { TradingViewWidget } from '@/components/charts/TradingViewWidget';
import { TradeExecutionChart } from '@/components/charts/TradeExecutionChart';
import { MovableTradingViewWindow } from '@/components/charts/MovableTradingViewWindow';

interface TradeDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  trade: TradeDoc | null;
  currency: "USD" | "INR";
}

export const TradeDetailDrawer: React.FC<TradeDetailDrawerProps> = ({ isOpen, onClose, trade, currency }) => {
  const [chartView, setChartView] = useState<"replay" | "live">("replay");
  const [showChart, setShowChart] = useState<boolean>(true);
  const [isFloatingChart, setIsFloatingChart] = useState<boolean>(false);

  if (!isOpen || !trade) return null;

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(val);
  };

  const getExecutionColor = (score?: string) => {
    switch (score) {
      case "Perfect": return "text-emerald-400 bg-emerald-500/10 border-emerald-500/20";
      case "Early Entry":
      case "Late Exit": return "text-amber-400 bg-amber-500/10 border-amber-500/20";
      case "FOMO": return "text-rose-400 bg-rose-500/10 border-rose-500/20";
      default: return "text-secondary bg-neutral-800/50 border-strong";
    }
  };

  const pnl = trade.profit_loss - (trade.commission || 0);
  const isWin = pnl > 0;

  // Calculate duration
  const openTime = new Date(trade.open_time).getTime();
  const closeTime = new Date(trade.close_time).getTime();
  const diffMs = closeTime - openTime;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const durationStr = diffHours > 0 ? `${diffHours}h ${diffMins % 60}m` : `${diffMins}m`;

  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
      />

      {/* Drawer */}
      <div className={`fixed inset-y-0 right-0 z-[110] w-full max-w-md bg-surface border-l border-default shadow-2xl transform transition-transform duration-300 ease-in-out flex flex-col ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}>

        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-default bg-elevated/50">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <span className={`px-2 py-0.5 rounded text-[10px] font-black tracking-widest ${trade.direction === 'BUY' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                {trade.direction}
              </span>
              <h2 className="text-xl font-bold text-primary tracking-tight">{trade.symbol}</h2>
              {currency === "USD" && (
                <>
                  <Link
                    href={`/dashboard/charts?symbol=${encodeURIComponent(trade.symbol)}`}
                    className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 flex items-center gap-1 bg-blue-500/10 hover:bg-blue-500/20 px-2 py-0.5 rounded border border-blue-500/20 transition-colors"
                    title="Open full TradingView chart"
                  >
                    <i className="las la-chart-line"></i> Full Chart
                  </Link>
                  <button
                    type="button"
                    onClick={() => setIsFloatingChart(true)}
                    className="text-[10px] font-bold text-secondary hover:text-primary flex items-center gap-1 bg-elevated hover:bg-base px-2 py-0.5 rounded border border-default transition-colors"
                    title="Open in movable floating window"
                  >
                    <i className="las la-external-link-square-alt"></i> Float
                  </button>
                </>
              )}
            </div>
            <p className="text-xs text-secondary font-mono">{new Date(trade.open_time).toLocaleString()}</p>
          </div>
          <button onClick={onClose} className="p-2 text-secondary hover:text-primary bg-elevated border border-default rounded-full hover:bg-base transition-colors">
            <i className="las la-times text-xl"></i>
          </button>
        </div>

        {/* Content (Scrollable) */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8 no-scrollbar">

          {/* Hero PnL */}
          <div className="flex items-center justify-between bg-elevated border border-default p-5 rounded-xl">
            <div>
              <span className="block text-[10px] uppercase font-bold text-muted tracking-wider mb-1">Net P&L</span>
              <span className={`text-3xl font-black ${isWin ? 'text-emerald-400' : 'text-rose-400'}`}>
                {isWin ? '+' : ''}{formatMoney(pnl)}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-[10px] uppercase font-bold text-muted tracking-wider mb-1">Duration</span>
              <span className="text-lg font-bold text-primary">{durationStr}</span>
            </div>
          </div>

          {/* Core Metrics */}
          <div>
            <h3 className="text-xs font-bold text-muted uppercase tracking-widest mb-4 flex items-center gap-2">
              <i className="las la-crosshairs"></i> Trade Anatomy
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-elevated border border-default p-4 rounded-lg">
                <span className="block text-[10px] uppercase font-bold text-muted tracking-wider mb-1">Lot Size</span>
                <span className="text-sm font-bold text-primary">{(trade.lot_size || trade.quantity || 0).toFixed(2)}</span>
              </div>
              <div className="bg-elevated border border-default p-4 rounded-lg">
                <span className="block text-[10px] uppercase font-bold text-muted tracking-wider mb-1">Realized R:R</span>
                <span className="text-sm font-bold text-primary">{trade.risk_reward_ratio ? `1 : ${trade.risk_reward_ratio}` : 'N/A'}</span>
              </div>
              <div className="bg-elevated border border-default p-4 rounded-lg">
                <span className="block text-[10px] uppercase font-bold text-muted tracking-wider mb-1">Entry Price</span>
                <span className="text-sm font-mono text-neutral-300">{trade.open_price}</span>
              </div>
              <div className="bg-elevated border border-default p-4 rounded-lg">
                <span className="block text-[10px] uppercase font-bold text-muted tracking-wider mb-1">Exit Price</span>
                <span className="text-sm font-mono text-neutral-300">{trade.close_price}</span>
              </div>
              <div className="bg-elevated border border-default p-4 rounded-lg">
                <span className="block text-[10px] uppercase font-bold text-muted tracking-wider mb-1">Stop Loss</span>
                <span className="text-sm font-mono text-neutral-300">{trade.stop_loss_price || 'N/A'}</span>
              </div>
              <div className="bg-elevated border border-default p-4 rounded-lg">
                <span className="block text-[10px] uppercase font-bold text-muted tracking-wider mb-1">Take Profit</span>
                <span className="text-sm font-mono text-neutral-300">{trade.take_profit_price || 'N/A'}</span>
              </div>
            </div>
          </div>

          {/* Psychology & Execution */}
          <div>
            <h3 className="text-xs font-bold text-muted uppercase tracking-widest mb-4 flex items-center gap-2">
              <i className="las la-brain"></i> Psychology & Execution
            </h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between bg-elevated border border-default p-3 rounded-lg">
                <span className="text-sm font-semibold text-secondary">Execution Score</span>
                <span className={`px-2 py-1 rounded text-xs font-bold border ${getExecutionColor(trade.execution_score)}`}>
                  {trade.execution_score || 'None'}
                </span>
              </div>
              <div className="flex items-center justify-between bg-elevated border border-default p-3 rounded-lg">
                <span className="text-sm font-semibold text-secondary">Emotion</span>
                <span className="text-sm font-bold text-primary">{trade.emotion || 'Neutral'}</span>
              </div>
              <div className="flex items-center justify-between bg-elevated border border-default p-3 rounded-lg">
                <span className="text-sm font-semibold text-secondary">Setup Grade</span>
                <span className="text-sm font-bold text-primary">{trade.setup_grade || 'None'}</span>
              </div>
            </div>
          </div>

          {/* Chart Analysis for Global Trades */}
          {currency === "USD" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center border border-default rounded bg-elevated p-0.5">
                  <button
                    type="button"
                    onClick={() => setChartView("replay")}
                    className={`px-2.5 py-1 text-xs font-mono rounded transition-colors ${
                      chartView === "replay"
                        ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 font-semibold shadow-sm"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    Trade Replay
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartView("live")}
                    className={`px-2.5 py-1 text-xs font-mono rounded transition-colors ${
                      chartView === "live"
                        ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 font-semibold shadow-sm"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    Live Market
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono">
                  <Link
                    href={`/dashboard/charts?symbol=${encodeURIComponent(trade.symbol)}&tradeId=${encodeURIComponent(trade.id || "")}`}
                    className="text-blue-400 hover:text-blue-300 flex items-center gap-1 transition-colors"
                  >
                    <span>Full Chart</span>
                    <i className="las la-external-link-alt text-[10px]"></i>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setShowChart(!showChart)}
                    className="text-secondary hover:text-primary underline"
                  >
                    {showChart ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              {showChart && (
                <div>
                  {chartView === "replay" ? (
                    <TradeExecutionChart
                      trade={trade}
                      currency={currency}
                      height={300}
                    />
                  ) : (
                    <div className="h-72 w-full rounded-lg overflow-hidden border border-default bg-neutral-950">
                      <TradingViewWidget
                        symbol={trade.symbol}
                        interval="60"
                        autosize={true}
                        allowSymbolChange={false}
                        hideSideToolbar={true}
                        hideTopToolbar={false}
                        details={false}
                        calendar={false}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Charts */}
          {(trade.entry_chart_url || trade.exit_chart_url) && (
            <div>
              <h3 className="text-xs font-bold text-muted uppercase tracking-widest mb-4 flex items-center gap-2">
                <i className="las la-chart-area"></i> Chart Evidence
              </h3>
              <div className="space-y-4">
                {trade.entry_chart_url && (
                  <a href={trade.entry_chart_url} target="_blank" rel="noopener noreferrer" className="block bg-elevated border border-default hover:border-blue-500/50 p-4 rounded-lg transition-colors group">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-primary group-hover:text-blue-400 transition-colors">Entry Chart</span>
                      <i className="las la-external-link-alt text-muted group-hover:text-blue-400"></i>
                    </div>
                    {trade.entry_chart_url.match(/\.(jpeg|jpg|gif|png)$/) != null ? (
                      <div className="w-full h-32 bg-neutral-900 rounded border border-default overflow-hidden relative mt-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={trade.entry_chart_url} alt="Entry Chart" className="object-cover w-full h-full opacity-80 group-hover:opacity-100 transition-opacity" />
                      </div>
                    ) : (
                      <p className="text-xs text-muted truncate">{trade.entry_chart_url}</p>
                    )}
                  </a>
                )}
                {trade.exit_chart_url && (
                  <a href={trade.exit_chart_url} target="_blank" rel="noopener noreferrer" className="block bg-elevated border border-default hover:border-blue-500/50 p-4 rounded-lg transition-colors group">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-primary group-hover:text-blue-400 transition-colors">Exit Chart</span>
                      <i className="las la-external-link-alt text-muted group-hover:text-blue-400"></i>
                    </div>
                    {trade.exit_chart_url.match(/\.(jpeg|jpg|gif|png)$/) != null ? (
                      <div className="w-full h-32 bg-neutral-900 rounded border border-default overflow-hidden relative mt-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={trade.exit_chart_url} alt="Exit Chart" className="object-cover w-full h-full opacity-80 group-hover:opacity-100 transition-opacity" />
                      </div>
                    ) : (
                      <p className="text-xs text-muted truncate">{trade.exit_chart_url}</p>
                    )}
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Notes */}
          {trade.notes && trade.notes !== "Manual Entry" && (
            <div>
              <h3 className="text-xs font-bold text-muted uppercase tracking-widest mb-4 flex items-center gap-2">
                <i className="las la-sticky-note"></i> Trade Notes
              </h3>
              <div className="bg-elevated border border-default p-4 rounded-lg">
                <p className="text-sm text-neutral-300 whitespace-pre-wrap leading-relaxed">{trade.notes}</p>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Floating Movable TradingView Window */}
      {currency === "USD" && (
        <MovableTradingViewWindow
          isOpen={isFloatingChart}
          onClose={() => setIsFloatingChart(false)}
          defaultSymbol={trade.symbol}
        />
      )}
    </>
  );
};
