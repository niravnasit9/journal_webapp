"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, doc, getDoc, setDoc } from "firebase/firestore";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import { useUiStore } from "@/store/useUiStore";
import { resolveGlobalTradingViewSymbol } from "@/lib/tradingViewUtils";
import { TradingViewWidget } from "@/components/charts/TradingViewWidget";
import { TradeExecutionChart } from "@/components/charts/TradeExecutionChart";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { Button } from "@/components/ui/Button";

const TV_INDICATORS = [
  { id: "MASimple@tv-basicstudies", label: "Moving Average (SMA)" },
  { id: "MAExp@tv-basicstudies", label: "Moving Average (EMA)" },
  { id: "RSI@tv-basicstudies", label: "RSI" },
  { id: "MACD@tv-basicstudies", label: "MACD" },
  { id: "BB@tv-basicstudies", label: "Bollinger Bands" },
  { id: "VWAP@tv-basicstudies", label: "VWAP" },
  { id: "Stochastic@tv-basicstudies", label: "Stochastic" },
];

const VALID_TV_STUDY_IDS = new Set(TV_INDICATORS.map((i) => i.id));

const LIVE_TIMEFRAMES = [
  { label: "1m", value: "1" },
  { label: "5m", value: "5" },
  { label: "15m", value: "15" },
  { label: "30m", value: "30" },
  { label: "1h", value: "60" },
  { label: "4h", value: "240" },
  { label: "D", value: "D" },
];
function ChartsContent() {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();
  const { activeWorkspace, setWorkspace } = useUiStore();
  const searchParams = useSearchParams();

  const symbolParam = searchParams.get("symbol");
  const tradeIdParam = searchParams.get("tradeId");

  const [activeTab, setActiveTab] = useState<"live" | "replay">(tradeIdParam ? "replay" : "live");
  const [selectedSymbol, setSelectedSymbol] = useState<string>("OANDA:XAUUSD");
  const [activeInterval, setActiveInterval] = useState<string>("15");
  const [liveStudies, setLiveStudies] = useState<string[]>(["MAExp@tv-basicstudies"]);
  const [showStudiesMenu, setShowStudiesMenu] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [liveCountdown, setLiveCountdown] = useState<string>("");

  useEffect(() => {
    const mins = activeInterval === "D" ? 1440 : activeInterval === "W" ? 10080 : parseInt(activeInterval, 10) || 15;
    const tick = () => {
      const periodSec = Math.max(60, mins * 60);
      const nowSec = Math.floor(Date.now() / 1000);
      const rem = periodSec - (nowSec % periodSec);
      const hrs = Math.floor(rem / 3600);
      const m = Math.floor((rem % 3600) / 60);
      const s = rem % 60;
      const mm = String(m).padStart(2, "0");
      const ss = String(s).padStart(2, "0");
      setLiveCountdown(hrs > 0 ? `${String(hrs).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeInterval]);

  // Replay State (grouped by Symbol so all trades of the same symbol show on one chart)
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [selectedReplaySymbol, setSelectedReplaySymbol] = useState<string>("");
  const [loadingTrades, setLoadingTrades] = useState<boolean>(false);

  const replaySymbols = Array.from(
    trades.reduce((map, t) => {
      const sym = (t.symbol || "").toUpperCase();
      if (!sym) return map;
      map.set(sym, (map.get(sym) || 0) + 1);
      return map;
    }, new Map<string, number>())
  ).sort((a, b) => b[1] - a[1]);

  const symbolReplayTrades = trades.filter(
    (t) => (t.symbol || "").toUpperCase() === selectedReplaySymbol
  );

  // Load saved Live Chart settings (localStorage + Firestore), filtering out legacy study IDs
  useEffect(() => {
    const sanitizeStudies = (arr: any): string[] =>
      Array.isArray(arr) ? arr.filter((id) => VALID_TV_STUDY_IDS.has(id)) : [];

    try {
      const cached = localStorage.getItem("live_chart_settings");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.symbol && !symbolParam) setSelectedSymbol(parsed.symbol);
        if (parsed.interval) setActiveInterval(String(parsed.interval));
        if (Array.isArray(parsed.studies)) setLiveStudies(sanitizeStudies(parsed.studies));
      }
    } catch {}

    if (!user) return;
    getDoc(doc(db, "users", user.uid))
      .then((snap) => {
        const saved = snap.data()?.chart_settings?.live;
        if (saved) {
          if (saved.symbol && !symbolParam) setSelectedSymbol(saved.symbol);
          if (saved.interval) setActiveInterval(String(saved.interval));
          if (Array.isArray(saved.studies)) {
            const clean = sanitizeStudies(saved.studies);
            setLiveStudies(clean);
            localStorage.setItem("live_chart_settings", JSON.stringify({ ...saved, studies: clean }));
          }
        }
      })
      .catch(() => {});
  }, [user, symbolParam]);

  useEffect(() => {
    if (symbolParam) {
      setSelectedSymbol(resolveGlobalTradingViewSymbol(symbolParam));
    }
  }, [symbolParam]);

  const persistLiveSettings = (nextSymbol: string, nextInterval: string, nextStudies: string[]) => {
    const payload = { symbol: nextSymbol, interval: nextInterval, studies: nextStudies };
    try {
      localStorage.setItem("live_chart_settings", JSON.stringify(payload));
    } catch {}
    if (user) {
      setDoc(
        doc(db, "users", user.uid),
        { chart_settings: { live: payload } },
        { merge: true }
      ).catch(() => {});
    }
  };

  const toggleLiveStudy = (id: string) => {
    const next = liveStudies.includes(id)
      ? liveStudies.filter((s) => s !== id)
      : [...liveStudies, id];
    setLiveStudies(next);
    persistLiveSettings(selectedSymbol, activeInterval, next);
  };

  const handleLiveIntervalChange = (nextInterval: string) => {
    setActiveInterval(nextInterval);
    persistLiveSettings(selectedSymbol, nextInterval, liveStudies);
  };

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
            .map((d) => ({ id: d.id, ...d.data() } as AccountDoc))
            .filter((a) => a.market_type !== "DOMESTIC" && a.currency !== "INR")
            .map((a) => a.id);

          for (const accId of globalAccIds) {
            const tQuery = query(collection(db, "trades"), where("account_id", "==", accId));
            const tSnap = await getDocs(tQuery);
            tSnap.docs.forEach((docSnap) => {
              loadedTrades.push({ id: docSnap.id, ...docSnap.data() } as TradeDoc);
            });
          }
        }

        loadedTrades.sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime());
        setTrades(loadedTrades);

        if (tradeIdParam) {
          const matched = loadedTrades.find((t) => t.id === tradeIdParam);
          if (matched) {
            setSelectedReplaySymbol((matched.symbol || "").toUpperCase());
            setActiveTab("replay");
            return;
          }
        }

        if (loadedTrades.length > 0 && !selectedReplaySymbol) {
          setSelectedReplaySymbol((loadedTrades[0].symbol || "").toUpperCase());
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

  const isDomestic = activeWorkspace === "DOMESTIC";

  return (
    <div
      className={`space-y-3 animate-in fade-in font-sans ${
        isFullscreen ? "fixed inset-0 z-50 bg-base p-3 flex flex-col h-screen" : ""
      }`}
    >
      {isDomestic && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 px-4 py-2.5 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs">
          <span>TradingView Live Charts are available in Global Markets.</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setWorkspace("GLOBAL")}
            className="border-amber-500/40 text-amber-700 dark:text-amber-200 hover:bg-amber-500/10 h-7 text-xs font-mono"
          >
            Switch to Global
          </Button>
        </div>
      )}

      {/* Slim Single-Row Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-default px-3 py-2 rounded-xl shadow-sm">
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
              <span className="text-[10px] px-1.5 rounded bg-surface border border-default text-secondary">
                {trades.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === "live" ? (
            <>
              <select
                aria-label="Timeframe"
                value={activeInterval}
                onChange={(e) => handleLiveIntervalChange(e.target.value)}
                className="h-8 px-2 text-xs font-mono bg-base border border-default rounded-lg text-primary focus:outline-none focus:border-blue-500"
              >
                {LIVE_TIMEFRAMES.map((tf) => (
                  <option key={tf.value} value={tf.value}>
                    {tf.label}
                  </option>
                ))}
              </select>
              {liveCountdown && (
                <span
                  title="Time remaining in current candle"
                  className="h-8 px-2.5 rounded-lg border border-default bg-base text-xs font-mono text-secondary flex items-center gap-1"
                >
                  <i className="las la-clock text-sm text-blue-500"></i>
                  <span>{liveCountdown}</span>
                </span>
              )}
              <div className="relative">
              <button
                type="button"
                onClick={() => setShowStudiesMenu(!showStudiesMenu)}
                className="h-8 px-3 rounded-lg border border-default bg-base hover:bg-elevated text-xs font-mono text-primary flex items-center gap-1.5 transition-colors"
              >
                <i className="las la-sliders-h text-sm text-blue-500"></i>
                <span>Indicators ({liveStudies.length})</span>
              </button>
              {showStudiesMenu && (
                <div className="absolute right-0 mt-1.5 w-48 bg-surface border border-default rounded-xl shadow-lg p-2 z-30 space-y-1">
                  {TV_INDICATORS.map((ind) => {
                    const checked = liveStudies.includes(ind.id);
                    return (
                      <label
                        key={ind.id}
                        className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-elevated cursor-pointer text-xs"
                      >
                        <span className="text-primary font-medium">{ind.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLiveStudy(ind.id)}
                          className="rounded border-default text-blue-600 focus:ring-blue-500"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
              </div>
            </>
          ) : (
            <select
              value={selectedReplaySymbol}
              onChange={(e) => setSelectedReplaySymbol(e.target.value)}
              className="h-8 px-2.5 text-xs font-mono bg-base border border-default rounded-lg text-primary focus:outline-none focus:border-blue-500"
            >
              {replaySymbols.length === 0 ? (
                <option value="">No global trades</option>
              ) : (
                replaySymbols.map(([sym, count]) => (
                  <option key={sym} value={sym}>
                    {sym} ({count})
                  </option>
                ))
              )}
            </select>
          )}

          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            className="h-8 px-2.5 rounded-lg border border-default hover:border-strong text-secondary hover:text-primary bg-base transition-colors"
          >
            <i className={`las ${isFullscreen ? "la-compress" : "la-expand"} text-base`}></i>
          </button>
        </div>
      </div>

      {/* Tab 1: Live Market (Maximum Chart Space) */}
      {activeTab === "live" && (
        <div
          className={`w-full ${
            isFullscreen ? "flex-1 min-h-0" : "h-[calc(100dvh-165px)] min-h-[380px] sm:min-h-[540px]"
          }`}
        >
          <TradingViewWidget
            key={`${selectedSymbol}-${activeInterval}-${liveStudies.join(",")}`}
            symbol={selectedSymbol}
            interval={activeInterval}
            studies={liveStudies}
            autosize={true}
            allowSymbolChange={true}
            hideSideToolbar={false}
            details={true}
            calendar={false}
            className="border-default"
          />
        </div>
      )}

      {/* Tab 2: Trade Execution Replay */}
      {activeTab === "replay" && (
        <div className="space-y-4">
          {loadingTrades ? (
            <div className="min-h-[420px] flex items-center justify-center border border-default rounded-xl bg-surface">
              <LoadingSpinner />
            </div>
          ) : symbolReplayTrades.length > 0 ? (
            <div className={`w-full ${isFullscreen ? "flex-1 min-h-0" : ""}`}>
              <TradeExecutionChart
                trades={symbolReplayTrades}
                currency={(symbolReplayTrades[0] as any).currency === "INR" ? "INR" : "USD"}
                height={isFullscreen ? 580 : 520}
              />
            </div>
          ) : (
            <div className="min-h-[420px] flex flex-col items-center justify-center border border-default rounded-xl bg-surface p-8 text-center text-secondary font-mono text-xs">
              <i className="las la-book-open text-3xl mb-2 text-muted"></i>
              <p className="font-semibold text-primary">No Global Trades Found</p>
              <p className="mt-1 text-secondary max-w-sm">
                Log or import global trades in your account to view them plotted on the symbol chart.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChartsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[500px] flex items-center justify-center font-mono text-xs text-secondary">
          <LoadingSpinner />
        </div>
      }
    >
      <ChartsContent />
    </Suspense>
  );
}
