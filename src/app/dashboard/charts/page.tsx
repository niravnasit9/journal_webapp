"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useUiStore } from "@/store/useUiStore";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { TradeDoc, AccountDoc } from "@/lib/firebase/schema";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import { TradingViewWidget } from "@/components/charts/TradingViewWidget";
import { TradeExecutionChart } from "@/components/charts/TradeExecutionChart";
import { MovableTradingViewWindow } from "@/components/charts/MovableTradingViewWindow";
import { 
  GLOBAL_WATCHLIST_GROUPS, 
  resolveGlobalTradingViewSymbol 
} from "@/lib/tradingViewUtils";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import LoadingSpinner from "@/components/ui/LoadingSpinner";

const TIMEFRAMES = [
  { label: "1m", value: "1" },
  { label: "5m", value: "5" },
  { label: "15m", value: "15" },
  { label: "1h", value: "60" },
  { label: "4h", value: "240" },
  { label: "1D", value: "D" },
  { label: "1W", value: "W" },
];

function ChartsContent() {
  const searchParams = useSearchParams();
  const symbolParam = searchParams.get("symbol");
  const tradeIdParam = searchParams.get("tradeId");
  
  const { activeWorkspace, setWorkspace } = useUiStore();
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();

  const [activeTab, setActiveTab] = useState<"live" | "replay">(tradeIdParam ? "replay" : "live");
  const [selectedSymbol, setSelectedSymbol] = useState<string>("OANDA:XAUUSD");
  const [activeInterval, setActiveInterval] = useState<string>("D");
  const [searchInput, setSearchInput] = useState<string>("");
  const [activeCategory, setActiveCategory] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isFloating, setIsFloating] = useState<boolean>(false);

  // Replay State
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [selectedTrade, setSelectedTrade] = useState<TradeDoc | null>(null);
  const [loadingTrades, setLoadingTrades] = useState<boolean>(false);

  // If a ?symbol= query parameter is passed
  useEffect(() => {
    if (symbolParam) {
      const resolved = resolveGlobalTradingViewSymbol(symbolParam);
      setSelectedSymbol(resolved);
    }
  }, [symbolParam]);

  // Load trades for execution replay
  useEffect(() => {
    const loadTrades = async () => {
      try {
        setLoadingTrades(true);
        let loadedTrades: TradeDoc[] = [];

        if (role === "admin" || isDemoMode) {
          for (const acc of DEMO_ACCOUNTS) {
            loadedTrades.push(...generateTradesForAccount(acc.id, 0, 20, 0.55, 1.0));
          }
        } else if (user) {
          const accQuery = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
          const accSnap = await getDocs(accQuery);
          const globalAccIds = accSnap.docs
            .map(d => ({ id: d.id, ...d.data() } as AccountDoc))
            .filter(a => a.market_type !== "DOMESTIC" && a.currency !== "INR")
            .map(a => a.id);

          for (const accId of globalAccIds) {
            const tQuery = query(collection(db, "trades"), where("account_id", "==", accId));
            const tSnap = await getDocs(tQuery);
            tSnap.docs.forEach(doc => {
              loadedTrades.push({ id: doc.id, ...doc.data() } as TradeDoc);
            });
          }
        }

        loadedTrades.sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime());
        setTrades(loadedTrades);

        // Auto select by query param or first trade
        if (tradeIdParam) {
          const matched = loadedTrades.find(t => t.id === tradeIdParam);
          if (matched) {
            setSelectedTrade(matched);
            setActiveTab("replay");
            return;
          }
        }

        if (loadedTrades.length > 0 && !selectedTrade) {
          setSelectedTrade(loadedTrades[0]);
        }
      } catch (err) {
        console.error("Failed to load trades for replay", err);
      } finally {
        setLoadingTrades(false);
      }
    };

    if (user || role === "admin" || isDemoMode) {
      loadTrades();
    }
  }, [user, role, isDemoMode, tradeIdParam]);

  const handleSelectSymbol = (tvSym: string) => {
    setSelectedSymbol(tvSym);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchInput.trim()) return;
    const resolved = resolveGlobalTradingViewSymbol(searchInput.trim());
    setSelectedSymbol(resolved);
    setSearchInput("");
  };

  const isDomestic = activeWorkspace === "DOMESTIC";

  return (
    <div className={`space-y-4 animate-in fade-in font-sans ${isFullscreen ? "fixed inset-0 z-50 bg-base p-4 flex flex-col h-screen" : ""}`}>
      
      {/* Domestic Notice Banner (If opened in Domestic workspace) */}
      {isDomestic && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 px-4 py-3 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <i className="las la-info-circle text-lg text-amber-500 shrink-0"></i>
            <div>
              <span className="font-semibold">TradingView Live Charts are exclusive to Global Markets</span>
              <p className="text-amber-700/80 dark:text-amber-400/70 text-[11px] mt-0.5">Switch to Global Workspace to analyze Forex, Metals, Indices, and Crypto.</p>
            </div>
          </div>
          <Button 
            size="sm" 
            variant="outline"
            onClick={() => setWorkspace("GLOBAL")}
            className="border-amber-500/40 text-amber-700 dark:text-amber-200 hover:bg-amber-500/10 whitespace-nowrap h-8 text-xs font-mono"
          >
            Switch to Global
          </Button>
        </div>
      )}

      {/* Primary Toolbar */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 bg-surface border border-default p-3 rounded-xl shadow-sm">
        {/* Left: View Mode Toggle */}
        <div className="flex items-center gap-3">
          <div className="flex items-center border border-default rounded-lg bg-base p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab("live")}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors ${
                activeTab === "live"
                  ? "bg-elevated text-primary font-semibold shadow-sm"
                  : "text-secondary hover:text-primary"
              }`}
            >
              Live Market
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("replay")}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors flex items-center gap-1.5 ${
                activeTab === "replay"
                  ? "bg-elevated text-primary font-semibold shadow-sm"
                  : "text-secondary hover:text-primary"
              }`}
            >
              <span>Trade Replay</span>
              {trades.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface border border-default text-secondary">
                  {trades.length}
                </span>
              )}
            </button>
          </div>

          <span className="text-[11px] font-mono text-muted hidden sm:inline">
            Global Markets
          </span>
        </div>

        {/* Right: Controls based on Active Tab */}
        {activeTab === "live" ? (
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            {/* Symbol Search */}
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-1 flex-1 sm:flex-initial min-w-[180px]">
              <div className="flex-1 sm:w-48">
                <Input
                  placeholder="Symbol (e.g. XAUUSD)"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  leftIcon={<i className="las la-search text-sm"></i>}
                  className="h-8 text-xs font-mono bg-base border-default"
                />
              </div>
              <Button type="submit" size="sm" variant="outline" className="h-8 px-2.5 text-xs font-mono border-default">
                Load
              </Button>
            </form>

            {/* Timeframe Selector */}
            <div className="flex items-center border border-default rounded-lg bg-base p-0.5 overflow-x-auto no-scrollbar max-w-full">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.value}
                  type="button"
                  onClick={() => setActiveInterval(tf.value)}
                  className={`px-2 py-1 text-[11px] font-mono font-medium rounded transition-colors ${
                    activeInterval === tf.value
                      ? "bg-elevated text-primary font-semibold shadow-sm"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {/* Fullscreen Button */}
            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              className="h-8 px-2.5 rounded-lg border border-default hover:border-strong text-secondary hover:text-primary bg-base transition-colors"
            >
              <i className={`las ${isFullscreen ? "la-compress" : "la-expand"} text-base`}></i>
            </button>

            {/* Float / Movable Window Button */}
            <button
              type="button"
              onClick={() => setIsFloating(!isFloating)}
              title="Pop out into Movable Floating Window"
              className={`h-8 px-2.5 rounded-lg border transition-colors flex items-center gap-1.5 text-xs font-mono ${
                isFloating
                  ? "bg-elevated border-strong text-primary"
                  : "border-default hover:border-strong text-secondary hover:text-primary bg-base"
              }`}
            >
              <i className="las la-external-link-square-alt text-sm"></i>
              <span className="hidden sm:inline">Float</span>
            </button>

            {/* TradingView External Link */}
            <a
              href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(selectedSymbol)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-2.5 rounded-lg border border-default hover:border-strong text-secondary hover:text-primary text-xs font-mono flex items-center gap-1 bg-base transition-colors"
            >
              <i className="las la-external-link-alt text-xs"></i>
              <span className="hidden sm:inline">TradingView</span>
            </a>
          </div>
        ) : (
          /* Replay Trade Selector Dropdown */
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <span className="text-xs font-mono text-secondary">Select Trade:</span>
            <select
              value={selectedTrade?.id || ""}
              onChange={(e) => {
                const found = trades.find(t => t.id === e.target.value);
                if (found) setSelectedTrade(found);
              }}
              className="h-8 px-2.5 text-xs font-mono bg-base border border-default rounded-lg text-primary focus:outline-none focus:border-blue-500 flex-1 sm:flex-initial sm:max-w-xs"
            >
              {trades.length === 0 ? (
                <option value="">No global trades recorded</option>
              ) : (
                trades.map((t) => {
                  const pnl = (t.profit_loss || 0) - (t.commission || 0);
                  const pnlStr = (pnl >= 0 ? "+" : "") + pnl.toFixed(2);
                  const dateStr = new Date(t.open_time).toLocaleDateString("en-US", { month: "short", day: "numeric" });
                  return (
                    <option key={t.id} value={t.id}>
                      {t.symbol} {t.direction} {pnlStr} ({dateStr})
                    </option>
                  );
                })
              )}
            </select>

            {/* Fullscreen Button */}
            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              className="h-8 px-2.5 rounded-lg border border-default hover:border-strong text-secondary hover:text-primary bg-base transition-colors"
            >
              <i className={`las ${isFullscreen ? "la-compress" : "la-expand"} text-base`}></i>
            </button>

            {/* Float / Movable Window Button */}
            <button
              type="button"
              onClick={() => setIsFloating(!isFloating)}
              title="Pop out into Movable Floating Window"
              className={`h-8 px-2.5 rounded-lg border transition-colors flex items-center gap-1.5 text-xs font-mono ${
                isFloating
                  ? "bg-elevated border-strong text-primary"
                  : "border-default hover:border-strong text-secondary hover:text-primary bg-base"
              }`}
            >
              <i className="las la-external-link-square-alt text-sm"></i>
              <span className="hidden sm:inline">Float</span>
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Live Market TradingView Embed */}
      {activeTab === "live" && (
        <div className="space-y-3">
          {/* Watchlist Categories & Quick Pills */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 border-b border-default pb-2 overflow-x-auto no-scrollbar">
              {GLOBAL_WATCHLIST_GROUPS.map((group, idx) => (
                <button
                  key={group.name}
                  type="button"
                  onClick={() => setActiveCategory(idx)}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition-colors whitespace-nowrap ${
                    activeCategory === idx
                      ? "bg-elevated text-primary font-semibold border border-strong"
                      : "bg-surface text-secondary hover:text-primary border border-default"
                  }`}
                >
                  <i className={`${group.icon} text-sm`}></i>
                  {group.name}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {GLOBAL_WATCHLIST_GROUPS[activeCategory]?.symbols.map((item) => {
                const isSelected = selectedSymbol === item.tvSymbol || selectedSymbol.includes(item.symbol);
                return (
                  <button
                    key={item.tvSymbol}
                    type="button"
                    onClick={() => handleSelectSymbol(item.tvSymbol)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono transition-colors flex items-center gap-1.5 whitespace-nowrap border ${
                      isSelected
                        ? "bg-elevated border-strong text-primary font-semibold"
                        : "bg-surface hover:bg-elevated border-default text-secondary hover:text-primary"
                    }`}
                  >
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Main Chart Container */}
          {isFloating ? (
            <div className="h-64 flex flex-col items-center justify-center border border-default rounded-xl bg-surface text-xs font-mono text-secondary gap-2.5 p-6 text-center">
              <i className="las la-window-restore text-3xl text-muted"></i>
              <div>
                <p className="font-semibold text-primary">Chart is active in Movable Floating Window</p>
                <p className="text-secondary text-[11px] mt-0.5">You can drag, resize, minimize, or move the window anywhere on your screen.</p>
              </div>
              <button
                type="button"
                onClick={() => setIsFloating(false)}
                className="mt-1 px-3 py-1.5 bg-elevated hover:bg-base text-primary rounded-lg text-xs transition-colors border border-default font-mono"
              >
                Dock Chart Back In
              </button>
            </div>
          ) : (
            <div className={`w-full ${isFullscreen ? "flex-1 min-h-0" : "h-[420px] sm:h-[540px] lg:h-[640px]"}`}>
              <TradingViewWidget
                key={`${selectedSymbol}-${activeInterval}`}
                symbol={selectedSymbol}
                interval={activeInterval}
                autosize={true}
                allowSymbolChange={true}
                hideSideToolbar={false}
                details={true}
                calendar={false}
                className="border-default"
              />
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Trade Execution Replay */}
      {activeTab === "replay" && (
        <div className="space-y-4">
          {loadingTrades ? (
            <div className="min-h-[360px] sm:min-h-[400px] flex items-center justify-center border border-default rounded-xl bg-surface">
              <LoadingSpinner />
            </div>
          ) : selectedTrade ? (
            <div className={`w-full ${isFullscreen ? "flex-1 min-h-0" : ""}`}>
              <TradeExecutionChart
                trade={selectedTrade}
                currency={(selectedTrade as any).currency === "INR" ? "INR" : "USD"}
                height={isFullscreen ? 560 : 480}
              />
            </div>
          ) : (
            <div className="min-h-[360px] sm:min-h-[400px] flex flex-col items-center justify-center border border-default rounded-xl bg-surface p-6 sm:p-8 text-center text-secondary font-mono text-xs">
              <i className="las la-book-open text-3xl mb-2 text-muted"></i>
              <p className="font-semibold text-primary">No Global Trades Found</p>
              <p className="mt-1 text-secondary max-w-sm">Execute or import global trades in your journal to inspect historical execution timing, price markers, and SL/TP lines.</p>
            </div>
          )}
        </div>
      )}

      {/* Movable Floating TradingView Window */}
      <MovableTradingViewWindow
        isOpen={isFloating}
        onClose={() => setIsFloating(false)}
        onDock={() => setIsFloating(false)}
        defaultSymbol={selectedSymbol}
      />

    </div>
  );
}

export default function ChartsPage() {
  return (
    <Suspense fallback={
      <div className="min-h-[500px] flex items-center justify-center font-mono text-xs text-slate-400">
        <LoadingSpinner />
      </div>
    }>
      <ChartsContent />
    </Suspense>
  );
}
