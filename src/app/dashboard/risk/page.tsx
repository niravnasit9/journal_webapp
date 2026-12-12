"use client";

import { useState, useEffect, useMemo } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { useUiStore } from "@/store/useUiStore";
import { useDemo } from "@/lib/demoContext";
import { DEMO_ACCOUNTS, DEMO_TRADES } from "@/lib/adminDemoData";
import DrawdownRecoveryGuide from "@/components/risk/DrawdownRecoveryGuide";

export default function RiskCenterPage() {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();
  const [accounts, setAccounts] = useState<AccountDoc[]>([]);
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [loading, setLoading] = useState(true);

  // Position Size Calculator state
  const [riskMode, setRiskMode] = useState<"PCT" | "FIXED">("PCT");
  const [riskPercent, setRiskPercent] = useState<number>(1.0);
  const [fixedRiskAmt, setFixedRiskAmt] = useState<number>(25);
  const [stopLossPoints, setStopLossPoints] = useState<number>(10);
  const [tranches, setTranches] = useState<1 | 2 | 3>(1);

  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";
  const currencySymbol = isDomestic ? "₹" : "$";

  useEffect(() => {
    if (user) {
      fetchRiskData();
    }
  }, [user, role, isDemoMode]);

  const fetchRiskData = async () => {
    if (!user) return;
    try {
      setLoading(true);

      if (role === "admin") {
        setAccounts(DEMO_ACCOUNTS);
        setTrades(DEMO_TRADES);
        setLoading(false);
        return;
      }

      const accQuery = query(
        collection(db, "accounts"),
        where("owner_uid", "==", user.uid)
      );
      const accSnap = await getDocs(accQuery);
      const accDocs = accSnap.docs.map(
        (doc) => ({ id: doc.id, ...doc.data() } as AccountDoc)
      );
      setAccounts(accDocs);

      let allTrades: TradeDoc[] = [];
      for (const acc of accDocs) {
        const tSnap = await getDocs(
          query(collection(db, "trades"), where("account_id", "==", acc.id))
        );
        allTrades = [
          ...allTrades,
          ...tSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TradeDoc)),
        ];
      }
      setTrades(allTrades);
    } catch (error) {
      console.error("Error fetching risk data:", error);
    } finally {
      setLoading(false);
    }
  };

  const workspaceAccounts = useMemo(() => {
    return accounts.filter(
      (a) =>
        (isDomestic && a.market_type === "DOMESTIC") ||
        (!isDomestic && a.market_type !== "DOMESTIC")
    );
  }, [accounts, isDomestic]);

  const totalBalance = workspaceAccounts.reduce(
    (sum, acc) => sum + (acc.current_balance || 0),
    0
  );
  const calcBalance = totalBalance > 0 ? totalBalance : 10000;
  const riskAmount =
    riskMode === "FIXED" ? fixedRiskAmt : (calcBalance * riskPercent) / 100;
  const suggestedSize =
    stopLossPoints > 0 ? riskAmount / stopLossPoints : 0;
  const trancheWeights =
    tranches === 1 ? [1] : tranches === 2 ? [0.6, 0.4] : [0.5, 0.3, 0.2];

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto p-3.5 sm:p-4 md:p-8 space-y-6 animate-pulse">
        <div className="h-12 w-72 rounded-xl bg-surface border border-default" />
        <div className="h-64 rounded-2xl bg-surface border border-default" />
        <div className="h-72 rounded-2xl bg-surface border border-default" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto p-3.5 sm:p-4 md:p-8 animate-in fade-in font-sans pb-16 w-full overflow-x-hidden space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-primary tracking-tight flex items-center gap-2.5">
          <i className="las la-shield-alt text-blue-600 dark:text-blue-400" />
          {isDomestic ? "Domestic" : "Global"} Risk Centre
        </h1>
        <p className="text-xs sm:text-sm text-secondary mt-1 max-w-2xl">
          Live drawdown recovery, auto-de-risking sizing, and quick position size calculation.
        </p>
      </div>

      {/* 1. Live Drawdown Recovery & Auto-De-Risking Guide */}
      <DrawdownRecoveryGuide
        accounts={workspaceAccounts}
        trades={trades}
        isDomestic={isDomestic}
        currencySymbol={currencySymbol}
      />

      {/* 2. Clean Position Size Calculator */}
      <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
        <div className="p-4 sm:p-6 border-b border-subtle flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-primary flex items-center gap-2">
              <i className="las la-calculator text-blue-600 dark:text-blue-400 text-xl" />
              Position Size Calculator
            </h2>
            <p className="text-xs text-secondary mt-0.5">
              Calculate exact position size before entering a trade
            </p>
          </div>
          <span className="text-xs font-mono font-semibold px-3 py-1 rounded-full bg-base border border-default text-primary">
            Balance: {currencySymbol}
            {calcBalance.toLocaleString(isDomestic ? "en-IN" : "en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        </div>

        <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex bg-base p-1 rounded-xl border border-default text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setRiskMode("PCT")}
                  className={`px-3 py-1 rounded-lg cursor-pointer transition-colors ${
                    riskMode === "PCT"
                      ? "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  % of Balance
                </button>
                <button
                  type="button"
                  onClick={() => setRiskMode("FIXED")}
                  className={`px-3 py-1 rounded-lg cursor-pointer transition-colors ${
                    riskMode === "FIXED"
                      ? "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  Fixed {currencySymbol} Cap
                </button>
              </div>

              <div className="inline-flex bg-base p-1 rounded-xl border border-default text-xs font-mono font-bold">
                {([1, 2, 3] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTranches(t)}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                      tranches === t
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    {t} {t === 1 ? "Entry" : "Tranches"}
                  </button>
                ))}
              </div>
            </div>

            {riskMode === "PCT" ? (
              <div>
                <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-primary mb-2">
                  <span>Risk Per Trade (%)</span>
                  <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                    {riskPercent.toFixed(1)}% ({currencySymbol}
                    {riskAmount.toLocaleString(isDomestic ? "en-IN" : "en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    )
                  </span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="5"
                  step="0.1"
                  value={riskPercent}
                  onChange={(e) => setRiskPercent(parseFloat(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs sm:text-sm font-bold text-primary mb-1.5">
                  Fixed Risk Cap Per Trade ({currencySymbol})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={fixedRiskAmt}
                  onChange={(e) => setFixedRiskAmt(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm font-mono tabular-nums font-semibold text-primary focus:outline-none focus:border-blue-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs sm:text-sm font-bold text-primary mb-1.5">
                Stop Loss Distance ({isDomestic ? "Points / ₹" : "Pips / Points"})
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                value={stopLossPoints}
                onChange={(e) => setStopLossPoints(Math.max(0, Number(e.target.value)))}
                className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm font-mono tabular-nums font-semibold text-primary focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-base border border-default p-5 text-center space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
              Recommended Total Position Size
            </span>
            <p className="text-2xl sm:text-3xl font-mono tabular-nums font-extrabold text-blue-600 dark:text-blue-400">
              {isDomestic
                ? Math.floor(suggestedSize).toLocaleString("en-IN")
                : suggestedSize.toFixed(2)}{" "}
              <span className="text-sm font-sans font-bold text-secondary">
                {isDomestic ? "Qty / Units" : "Units / Lots"}
              </span>
            </p>
            <p className="text-xs font-mono tabular-nums text-secondary">
              Max Combined Risk: {currencySymbol}
              {riskAmount.toLocaleString(isDomestic ? "en-IN" : "en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </p>
            {tranches > 1 && (
              <div className="pt-2 border-t border-subtle grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                {trancheWeights.map((w, idx) => {
                  const tSize = suggestedSize * w;
                  return (
                    <div key={idx} className="rounded-lg bg-surface border border-subtle p-2">
                      <span className="text-[10px] text-muted block">
                        Leg #{idx + 1} ({Math.round(w * 100)}%)
                      </span>
                      <span className="font-bold text-primary">
                        {isDomestic ? Math.floor(tSize) : tSize.toFixed(2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
