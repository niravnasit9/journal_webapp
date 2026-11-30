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
    <div className={`space-y-4 animate-in fade-in font-sans ${isFullscreen ? "fixed inset-0 z-50 bg-[#090d16] p-4 flex flex-col h-screen" : ""}`}>
      
      {/* Domestic Notice Banner (If opened in Domestic workspace) */}
      {isDomestic && (
        <div className="bg-amber-950/20 border border-amber-900/40 text-amber-200 px-4 py-3 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <i className="las la-info-circle text-lg text-amber-400"></i>
            <div>
              <span className="font-semibold">TradingView Live Charts are exclusive to Global Markets</span>
              <p className="text-amber-400/70 text-[11px] mt-0.5">Switch to Global Workspace to analyze Forex, Metals, Indices, and Crypto.</p>
            </div>
          </div>
          <Button 
            size="sm" 
            variant="outline"
            onClick={() => setWorkspace("GLOBAL")}
            className="border-amber-700/50 text-amber-200 hover:bg-amber-900/30 whitespace-nowrap h-8 text-xs font-mono"
          >
            Switch to Global
          </Button>
        </div>
      )}

      {/* Primary Toolbar */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 bg-[#0c121e] border border-slate-800 p-3 rounded-lg">
        {/* Left: View Mode Toggle */}
        <div className="flex items-center gap-3">
          <div className="flex items-center border border-slate-800 rounded bg-[#090d16] p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab("live")}
              className={`px-3 py-1.5 text-xs font-mono rounded transition-colors ${
                activeTab === "live"
                  ? "bg-slate-700 text-slate-100 font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Live Market
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("replay")}
              className={`px-3 py-1.5 text-xs font-mono rounded transition-colors flex items-center gap-1.5 ${
                activeTab === "replay"
                  ? "bg-slate-700 text-slate-100 font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <span>Trade Replay</span>
              {trades.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300">
                  {trades.length}
                </span>
              )}
            </button>
          </div>

          <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
            Global Markets
          </span>
        </div>

        {/* Right: Controls based on Active Tab */}
        {activeTab === "live" ? (
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            {/* Symbol Search */}
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-1 flex-1 sm:flex-initial">
              <div className="w-44 sm:w-48">
                <Input
                  placeholder="Symbol (e.g. XAUUSD)"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  leftIcon={<i className="las la-search text-sm"></i>}
                  className="h-8 text-xs font-mono bg-[#090d16] border-slate-800"
                />
              </div>
              <Button type="submit" size="sm" variant="outline" className="h-8 px-2.5 text-xs font-mono border-slate-800">
                Load
              </Button>
            </form>

            {/* Timeframe Selector */}
            <div className="flex items-center border border-slate-800 rounded bg-[#090d16] p-0.5">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.value}
                  type="button"
                  onClick={() => setActiveInterval(tf.value)}
                  className={`px-2 py-1 text-[11px] font-mono font-medium rounded transition-colors ${
                    activeInterval === tf.value
                      ? "bg-slate-700 text-slate-100 font-semibold"
                      : "text-slate-400 hover:text-slate-200"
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
              className="h-8 px-2.5 rounded border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white bg-[#090d16] transition-colors"
            >
              <i className={`las ${isFullscreen ? "la-compress" : "la-expand"} text-base`}></i>
            </button>

            {/* Float / Movable Window Button */}
            <button
              type="button"
              onClick={() => setIsFloating(!isFloating)}
              title="Pop out into Movable Floating Window"
              className={`h-8 px-2.5 rounded border transition-colors flex items-center gap-1.5 text-xs font-mono ${
                isFloating
                  ? "bg-slate-700 border-slate-600 text-white"
                  : "border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white bg-[#090d16]"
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
              className="h-8 px-2.5 rounded border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white text-xs font-mono flex items-center gap-1 bg-[#090d16] transition-colors"
            >
              <i className="las la-external-link-alt text-xs"></i>
              <span className="hidden sm:inline">TradingView</span>
            </a>
          </div>
        ) : (
          /* Replay Trade Selector Dropdown */
          <div className="flex items-center gap-2 w-full lg:w-auto">
            <span className="text-xs font-mono text-slate-400">Select Trade:</span>
            <select
              value={selectedTrade?.id || ""}
              onChange={(e) => {
                const found = trades.find(t => t.id === e.target.value);
                if (found) setSelectedTrade(found);
              }}
              className="h-8 px-2.5 text-xs font-mono bg-[#090d16] border border-slate-800 rounded text-slate-200 focus:outline-none focus:border-slate-700 max-w-xs"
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
              className="h-8 px-2.5 rounded border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white bg-[#090d16] transition-colors"
            >
              <i className={`las ${isFullscreen ? "la-compress" : "la-expand"} text-base`}></i>
            </button>

            {/* Float / Movable Window Button */}
            <button
              type="button"
              onClick={() => setIsFloating(!isFloating)}
              title="Pop out into Movable Floating Window"
              className={`h-8 px-2.5 rounded border transition-colors flex items-center gap-1.5 text-xs font-mono ${
                isFloating
                  ? "bg-slate-700 border-slate-600 text-white"
                  : "border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white bg-[#090d16]"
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
            <div className="flex items-center gap-1.5 border-b border-slate-800 pb-2 overflow-x-auto no-scrollbar">
              {GLOBAL_WATCHLIST_GROUPS.map((group, idx) => (
                <button
                  key={group.name}
                  type="button"
                  onClick={() => setActiveCategory(idx)}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-mono transition-colors whitespace-nowrap ${
                    activeCategory === idx
                      ? "bg-slate-800 text-slate-100 font-semibold border border-slate-700"
                      : "bg-[#090d16] text-slate-400 hover:text-slate-200 border border-slate-800"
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
                    className={`px-2.5 py-1 rounded text-xs font-mono transition-colors flex items-center gap-1.5 whitespace-nowrap border ${
                      isSelected
                        ? "bg-slate-800 border-slate-600 text-slate-100 font-semibold"
                        : "bg-[#090d16] hover:bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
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
            <div className="h-64 flex flex-col items-center justify-center border border-slate-800 rounded-lg bg-[#090d16] text-xs font-mono text-slate-400 gap-2.5 p-6 text-center">
              <i className="las la-window-restore text-3xl text-slate-500"></i>
              <div>
                <p className="font-semibold text-slate-300">Chart is active in Movable Floating Window</p>
                <p className="text-slate-500 text-[11px] mt-0.5">You can drag, resize, minimize, or move the window anywhere on your screen.</p>
              </div>
              <button
                type="button"
                onClick={() => setIsFloating(false)}
                className="mt-1 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs transition-colors border border-slate-700 font-mono"
              >
                Dock Chart Back In
              </button>
            </div>
          ) : (
            <div className={`w-full ${isFullscreen ? "flex-1 min-h-0" : "h-[640px]"}`}>
              <TradingViewWidget
                key={`${selectedSymbol}-${activeInterval}`}
                symbol={selectedSymbol}
                interval={activeInterval}
                autosize={true}
                allowSymbolChange={true}
                hideSideToolbar={false}
                details={true}
                calendar={false}
                className="border-slate-800"
              />
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Trade Execution Replay */}
      {activeTab === "replay" && (
        <div className="space-y-4">
          {loadingTrades ? (
            <div className="min-h-[400px] flex items-center justify-center border border-slate-800 rounded-lg bg-[#090d16]">
              <LoadingSpinner />
            </div>
          ) : selectedTrade ? (
            <div className={`w-full ${isFullscreen ? "flex-1 min-h-0" : ""}`}>
              <TradeExecutionChart
                trade={selectedTrade}
                currency={(selectedTrade as any).currency === "INR" ? "INR" : "USD"}
                height={isFullscreen ? 560 : 540}
              />
            </div>
          ) : (
            <div className="min-h-[400px] flex flex-col items-center justify-center border border-slate-800 rounded-lg bg-[#090d16] p-8 text-center text-slate-400 font-mono text-xs">
              <i className="las la-book-open text-3xl mb-2 text-slate-600"></i>
              <p className="font-semibold text-slate-300">No Global Trades Found</p>
              <p className="mt-1 text-slate-500 max-w-sm">Execute or import global trades in your journal to inspect historical execution timing, price markers, and SL/TP lines.</p>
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
