"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { useAuth } from "@/lib/firebase/authContext";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { useDemo } from "@/lib/demoContext";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { InteractiveEquityCurve } from "@/components/analytics/InteractiveEquityCurve";
import { AdvancedMetrics } from "@/components/analytics/AdvancedMetrics";
import { MaeMfeScatter } from "@/components/analytics/MaeMfeScatter";
import { MonteCarloSimulator } from "@/components/analytics/MonteCarloSimulator";
import { DrawdownProfile } from "@/components/analytics/DrawdownProfile";
import { SessionHeatmap } from "@/components/analytics/SessionHeatmap";
import { VolumeCorrelation } from "@/components/analytics/VolumeCorrelation";
import { useUiStore } from "@/store/useUiStore";

export default function AnalyticsOverview() {
  const { user } = useAuth();
  const { isDemoMode } = useDemo();
  const router = useRouter();

  const [accounts, setAccounts] = useState<AccountDoc[]>([]);
  const [allTrades, setAllTrades] = useState<TradeDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<"performance" | "risk" | "execution" | "sessions">("performance");

  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  useEffect(() => {
    if (!user) {
      window.location.href = "/login";
      return;
    }

    const fetchData = async () => {
      try {
        setLoading(true);
        if (isDemoMode) {
          setAccounts(DEMO_ACCOUNTS);
          const demoTrades: TradeDoc[] = [];
          for (const acc of DEMO_ACCOUNTS) {
            demoTrades.push(...generateTradesForAccount(acc.id, 0, 30, 0.55, 1.0));
          }
          setAllTrades(demoTrades);
          return;
        }

        // 1. Fetch Accounts
        const accQ = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
        const accSnap = await getDocs(accQ);
        const fetchedAccounts = accSnap.docs.map(d => ({ id: d.id, ...d.data() } as AccountDoc));
        setAccounts(fetchedAccounts);

        // 2. Fetch Trades for these accounts
        const fetchedTrades: TradeDoc[] = [];
        for (const acc of fetchedAccounts) {
          const tQ = query(collection(db, "trades"), where("account_id", "==", acc.id));
          const tSnap = await getDocs(tQ);
          fetchedTrades.push(...tSnap.docs.map(d => ({ id: d.id, ...d.data() } as TradeDoc)));
        }
        setAllTrades(fetchedTrades);

      } catch (error) {
        console.error("Error fetching analytics data:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [user, router, isDemoMode]);

  const workspaceTrades = useMemo(() => {
    return allTrades.filter(t => {
      const acc = accounts.find(a => a.id === t.account_id);
      if (!acc) return false;
      return (isDomestic && acc.market_type === "DOMESTIC") || (!isDomestic && acc.market_type !== "DOMESTIC");
    });
  }, [allTrades, accounts, isDomestic]);

  const activeTrades = useMemo(() => {
    if (selectedAccountId === "ALL") return workspaceTrades;
    return workspaceTrades.filter(t => t.account_id === selectedAccountId);
  }, [workspaceTrades, selectedAccountId]);

  const workspaceAccounts = useMemo(() => {
    return accounts.filter(a => 
      (isDomestic && a.market_type === "DOMESTIC") || 
      (!isDomestic && a.market_type !== "DOMESTIC")
    );
  }, [accounts, isDomestic]);

  const activeAccount = useMemo(() => {
    if (selectedAccountId !== "ALL") {
      return workspaceAccounts.find(a => a.id === selectedAccountId) || workspaceAccounts[0];
    }
    const totalBalance = workspaceAccounts.reduce((sum, a) => sum + (a.initial_balance || 0), 0);
    return {
      id: "ALL",
      owner_uid: user?.uid || "",
      label: `All ${isDomestic ? 'Domestic' : 'Global'} Accounts`,
      broker: "Aggregated",
      account_type: "Aggregated",
      currency: isDomestic ? "INR" : "USD",
      initial_balance: totalBalance,
      current_balance: totalBalance,
      created_at: new Date()
    } as AccountDoc;
  }, [accounts, selectedAccountId, user, isDomestic, workspaceAccounts]);

  const stats = useMemo(() => {
    let wins = 0;
    let winProfit = 0;
    let losses = 0;
    let lossProfit = 0;
    let pnl = 0;
    let largestWin = 0;
    let largestLoss = 0;
    let longCount = 0;
    let shortCount = 0;
    let longWins = 0;
    let shortWins = 0;

    activeTrades.forEach(t => {
      const net = isDomestic ? ((t as any).net_pnl || 0) : (t.profit_loss - (t.commission || 0));
      pnl += net;

      if (t.direction === "BUY") {
        longCount++;
        if (net > 0) longWins++;
      } else {
        shortCount++;
        if (net > 0) shortWins++;
      }

      if (net > 0) {
        wins++;
        winProfit += net;
        if (net > largestWin) largestWin = net;
      } else if (net < 0) {
        losses++;
        lossProfit += Math.abs(net);
        if (Math.abs(net) > largestLoss) largestLoss = Math.abs(net);
      }
    });

    const total = wins + losses;
    const wr = total > 0 ? (wins / total) * 100 : 0;
    const pf = lossProfit > 0 ? winProfit / lossProfit : (winProfit > 0 ? 99 : 0);
    const avgWin = wins > 0 ? winProfit / wins : 0;
    const avgLoss = losses > 0 ? lossProfit / losses : 0;
    const winLossRatio = avgLoss > 0 ? avgWin / avgLoss : 0;
    const expectancy = total > 0 ? (pnl / total) : 0;

    return {
      totalPnl: pnl,
      winRate: wr,
      profitFactor: pf,
      totalTrades: total,
      wins,
      losses,
      avgWin,
      avgLoss,
      largestWin,
      largestLoss,
      winLossRatio,
      expectancy,
      longWinRate: longCount > 0 ? (longWins / longCount) * 100 : 0,
      shortWinRate: shortCount > 0 ? (shortWins / shortCount) * 100 : 0,
    };
  }, [activeTrades, isDomestic]);

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat(isDomestic ? 'en-IN' : 'en-US', { 
      style: 'currency', 
      currency: isDomestic ? 'INR' : 'USD', 
      minimumFractionDigits: 2 
    }).format(val);
  };

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[50vh]">
        <LoadingSpinner className="w-8 h-8" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in font-sans">
      
      {/* Top Header & Context Bar */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-surface border border-default p-4 rounded-xl shadow-sm">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-primary font-mono tracking-tight flex items-center gap-2">
              <i className="las la-chart-bar text-secondary"></i> Analytics Overview
            </h1>
            <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-elevated text-secondary border border-default">
              {isDomestic ? "Domestic Market" : "Global Markets"}
            </span>
          </div>
          <p className="text-xs text-secondary font-mono mt-0.5">
            Institutional performance analysis, expectancy diagnostics, and risk telemetry
          </p>
        </div>
        
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Ask AI Analyst Quick Link */}
          <Link
            href="/dashboard/ask-ai"
            className="h-9 px-3.5 bg-elevated hover:bg-base text-primary font-mono text-xs rounded-lg border border-default flex items-center gap-1.5 transition-colors"
          >
            <i className="las la-robot text-base text-blue-500"></i>
            <span>Ask AI Analyst</span>
          </Link>

          {/* Account Selector */}
          <select 
            className="bg-base border border-default text-primary font-mono text-xs rounded-lg px-3 h-9 outline-none focus:border-blue-500 w-full sm:w-auto sm:min-w-[180px]"
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
          >
            <option value="ALL">All {isDomestic ? 'Domestic' : 'Global'} Accounts</option>
            {workspaceAccounts.map(acc => (
              <option key={acc.id} value={acc.id}>{acc.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Primary KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-surface border border-default p-4 rounded-xl shadow-sm">
          <span className="block text-[11px] font-mono text-muted uppercase tracking-wider mb-1">Net P&L</span>
          <span className={`text-2xl font-bold font-mono ${stats.totalPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {stats.totalPnl >= 0 ? '+' : ''}{formatMoney(stats.totalPnl)}
          </span>
          <span className="block text-[10px] font-mono text-secondary mt-1">
            Expectancy: {stats.expectancy >= 0 ? '+' : ''}{formatMoney(stats.expectancy)} / trade
          </span>
        </div>

        <div className="bg-surface border border-default p-4 rounded-xl shadow-sm">
          <span className="block text-[11px] font-mono text-muted uppercase tracking-wider mb-1">Win Rate</span>
          <span className="text-2xl font-bold font-mono text-primary">
            {stats.winRate.toFixed(1)}%
          </span>
          <span className="block text-[10px] font-mono text-secondary mt-1">
            {stats.wins} Wins • {stats.losses} Losses ({stats.totalTrades} Total)
          </span>
        </div>

        <div className="bg-surface border border-default p-4 rounded-xl shadow-sm">
          <span className="block text-[11px] font-mono text-muted uppercase tracking-wider mb-1">Profit Factor</span>
          <span className={`text-2xl font-bold font-mono ${stats.profitFactor >= 1.5 ? 'text-emerald-600 dark:text-emerald-400' : 'text-primary'}`}>
            {stats.profitFactor.toFixed(2)}
          </span>
          <span className="block text-[10px] font-mono text-secondary mt-1">
            Win/Loss Ratio: {stats.winLossRatio.toFixed(2)}
          </span>
        </div>

        <div className="bg-surface border border-default p-4 rounded-xl shadow-sm">
          <span className="block text-[11px] font-mono text-muted uppercase tracking-wider mb-1">Average Win / Loss</span>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400">+{formatMoney(stats.avgWin)}</span>
            <span className="text-xs text-muted">/</span>
            <span className="text-sm font-bold font-mono text-rose-600 dark:text-rose-400">-{formatMoney(stats.avgLoss)}</span>
          </div>
          <span className="block text-[10px] font-mono text-secondary mt-1">
            Max Win: +{formatMoney(stats.largestWin)}
          </span>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center border-b border-default gap-1 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveTab("performance")}
          className={`px-4 py-2 text-xs font-mono border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "performance"
              ? "border-blue-500 text-primary font-semibold"
              : "border-transparent text-secondary hover:text-primary"
          }`}
        >
          Performance & Equity
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("risk")}
          className={`px-4 py-2 text-xs font-mono border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "risk"
              ? "border-blue-500 text-primary font-semibold"
              : "border-transparent text-secondary hover:text-primary"
          }`}
        >
          Risk & Drawdown
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("execution")}
          className={`px-4 py-2 text-xs font-mono border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "execution"
              ? "border-blue-500 text-primary font-semibold"
              : "border-transparent text-secondary hover:text-primary"
          }`}
        >
          Execution Quality (MAE / MFE)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("sessions")}
          className={`px-4 py-2 text-xs font-mono border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "sessions"
              ? "border-blue-500 text-primary font-semibold"
              : "border-transparent text-secondary hover:text-primary"
          }`}
        >
          Session & Time Distribution
        </button>
      </div>

      {/* Tab 1: Performance & Equity */}
      {activeTab === "performance" && (
        <div className="space-y-6">
          <InteractiveEquityCurve trades={activeTrades} currency={isDomestic ? "INR" : "USD"} isDomestic={isDomestic} />
          <AdvancedMetrics trades={activeTrades} isDomestic={isDomestic} />
        </div>
      )}

      {/* Tab 2: Risk & Drawdown */}
      {activeTab === "risk" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <DrawdownProfile trades={activeTrades} isDomestic={isDomestic} />
          <MonteCarloSimulator trades={activeTrades} account={activeAccount} isDomestic={isDomestic} />
        </div>
      )}

      {/* Tab 3: Execution Quality (MAE / MFE) */}
      {activeTab === "execution" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <MaeMfeScatter trades={activeTrades} isDomestic={isDomestic} />
          <VolumeCorrelation trades={activeTrades} isDomestic={isDomestic} />
        </div>
      )}

      {/* Tab 4: Session & Time Distribution */}
      {activeTab === "sessions" && (
        <div className="space-y-4">
          <SessionHeatmap trades={activeTrades} isDomestic={isDomestic} />
        </div>
      )}

    </div>
  );
}
