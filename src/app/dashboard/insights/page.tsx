"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { TradeDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { DEMO_TRADES, DEMO_ACCOUNTS } from "@/lib/adminDemoData";
import { TiltAnalyzer } from "@/components/insights/TiltAnalyzer";
import { useUiStore } from "@/store/useUiStore";

import { AccountDoc } from "@/lib/firebase/schema";
import { useDemo } from "@/lib/demoContext";

export default function InsightsPage() {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";
  const currencySymbol = isDomestic ? "₹" : "$";

  useEffect(() => {
    if (user) fetchTrades();
  }, [user, role, isDemoMode, isDomestic]);

  const fetchTrades = async () => {
    if (!user) return;
    try {
      setLoading(true);

      if (role === "admin") {
        setTrades(DEMO_TRADES);
        setLoading(false);
        return;
      }

      // Fetch user accounts
      const accQuery = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
      const accSnap = await getDocs(accQuery);
      
      const accDocs = accSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as AccountDoc));
      const workspaceAccounts = accDocs.filter(a => 
        (isDomestic && a.market_type === "DOMESTIC") || 
        (!isDomestic && a.market_type !== "DOMESTIC")
      );
      
      let allTrades: TradeDoc[] = [];
      for (const acc of workspaceAccounts) {
        const tQuery = query(collection(db, "trades"), where("account_id", "==", acc.id));
        const tSnap = await getDocs(tQuery);
        const tDocs = tSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as TradeDoc));
        allTrades = [...allTrades, ...tDocs];
      }
      setTrades(allTrades);
    } catch (error) {
      console.error("Error fetching trades:", error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="w-full min-w-0 space-y-6 max-w-7xl mx-auto animate-pulse">
        <div className="h-14 w-72 rounded-xl bg-surface border border-default" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-surface border border-default" />
          ))}
        </div>
        <div className="h-80 rounded-2xl bg-surface border border-default" />
      </div>
    );
  }

  if (trades.length < 10) {
    return (
      <div className="w-full min-w-0 space-y-6 max-w-7xl mx-auto font-sans">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold text-primary tracking-tight flex items-center gap-2">
              <i className="las la-lightbulb text-3xl text-warning"></i>
              {isDomestic ? 'Domestic' : 'Global'} Trading Insights
            </h1>
            <p className="text-secondary text-sm mt-1">Data-driven analysis of your {isDomestic ? 'domestic' : 'global'} trading habits.</p>
          </div>
          
        </div>
        <Card className="p-12 flex flex-col items-center justify-center text-center">
          <div className="w-16 h-16 rounded-full bg-elevated flex items-center justify-center mb-4 border border-default">
            <i className="las la-chart-bar text-3xl text-muted"></i>
          </div>
          <h3 className="text-lg font-bold text-primary">Not Enough Data</h3>
          <p className="text-secondary text-sm mt-2 max-w-md">
            We need more trading data to generate accurate insights. Record at least 10 trades to unlock this feature.
          </p>
          <div className="mt-6 w-full max-w-xs space-y-2">
            <div className="flex justify-between text-xs font-mono tabular-nums font-bold text-primary">
              <span>Progress</span>
              <span>{trades.length} / 10 trades</span>
            </div>
            <div className="h-2 rounded-full bg-elevated overflow-hidden border border-subtle">
              <div
                className="h-full bg-blue-600 rounded-full transition-all"
                style={{ width: `${Math.min(100, (trades.length / 10) * 100)}%` }}
              />
            </div>
          </div>
          <Link
            href="/dashboard/accounts"
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
          >
            <i className="las la-plus-circle text-sm" />
            Import or Log Trades
          </Link>
        </Card>
      </div>
    );
  }

  const getInsightValue = (record: Record<string, number>, highest: boolean) => {
    let targetKey = "N/A";
    let targetVal = highest ? -Infinity : Infinity;
    
    for (const [key, val] of Object.entries(record)) {
      if (highest && val > targetVal) {
        targetVal = val;
        targetKey = key;
      } else if (!highest && val < targetVal) {
        targetVal = val;
        targetKey = key;
      }
    }
    return { key: targetKey, val: targetVal === -Infinity || targetVal === Infinity ? 0 : targetVal };
  };

  const instruments: Record<string, number> = {};
  const strategies: Record<string, number> = {};
  const sessions: Record<string, number> = {};
  const weekdays: Record<string, number> = {};
  const setups: Record<string, number> = {}; // using strategy_id + direction
  
  let totalWinPnL = 0;
  let totalWins = 0;
  let totalLossPnL = 0;
  let totalLosses = 0;

  trades.forEach(t => {
    const pnl = t.profit_loss - (t.commission || 0);
    const day = new Date(t.close_time).toLocaleDateString('en-US', { weekday: 'long' });
    
    instruments[t.symbol] = (instruments[t.symbol] || 0) + pnl;
    
    if (t.strategy_id) {
      strategies[t.strategy_id] = (strategies[t.strategy_id] || 0) + pnl;
      const setupKey = `${t.strategy_id} (${t.direction})`;
      setups[setupKey] = (setups[setupKey] || 0) + pnl;
    }
    
    weekdays[day] = (weekdays[day] || 0) + pnl;
    
    // Simplistic Session mapping based on UTC hour (just an example, normally would be saved explicitly)
    const hour = new Date(t.open_time).getUTCHours();
    let session = "Other";
    if (hour >= 1 && hour < 8) session = "Tokyo";
    else if (hour >= 8 && hour < 13) session = "London";
    else if (hour >= 13 && hour < 21) session = "New York";
    else if (hour >= 21 || hour < 1) session = "Sydney";
    
    sessions[session] = (sessions[session] || 0) + pnl;

    if (pnl > 0) {
      totalWinPnL += pnl;
      totalWins++;
    } else if (pnl < 0) {
      totalLossPnL += pnl;
      totalLosses++;
    }
  });

  const bestInst = getInsightValue(instruments, true);
  const worstInst = getInsightValue(instruments, false);
  const bestStrat = getInsightValue(strategies, true);
  const worstStrat = getInsightValue(strategies, false);
  const bestDay = getInsightValue(weekdays, true);
  const worstDay = getInsightValue(weekdays, false);
  const bestSession = getInsightValue(sessions, true);
  const worstSession = getInsightValue(sessions, false);
  const bestSetup = getInsightValue(setups, true);
  const worstSetup = getInsightValue(setups, false);

  const avgWin = totalWins > 0 ? totalWinPnL / totalWins : 0;
  const avgLoss = totalLosses > 0 ? Math.abs(totalLossPnL / totalLosses) : 0;

  return (
    <div className="space-y-6 max-w-7xl mx-auto font-sans">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary tracking-tight flex items-center gap-2">
            <i className="las la-lightbulb text-3xl text-warning"></i>
            {isDomestic ? 'Domestic' : 'Global'} Trading Insights
          </h1>
          <p className="text-secondary text-sm mt-1">Data-driven analysis of your trading habits across {trades.length} {isDomestic ? 'domestic' : 'global'} trades.</p>
        </div>
        
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        
        {/* Instruments */}
        <Card className="overflow-hidden border-default shadow-sm">
          <CardHeader className="border-b border-subtle bg-elevated/50 py-3">
            <CardTitle className="text-sm uppercase tracking-widest font-bold flex items-center gap-2">
              <i className="las la-chart-pie text-lg text-primary"></i>
              Instruments
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div>
              <div className="text-xs text-secondary font-medium mb-1">Best Performing</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary">{bestInst.key}</span>
                <span className="text-success font-bold">+{currencySymbol}{Math.abs(bestInst.val).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
            <div className="pt-3 border-t border-subtle">
              <div className="text-xs text-secondary font-medium mb-1">Worst Performing</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary">{worstInst.key}</span>
                <span className="text-danger font-bold">-{currencySymbol}{Math.abs(worstInst.val).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Strategies */}
        <Card className="overflow-hidden border-default shadow-sm">
          <CardHeader className="border-b border-subtle bg-elevated/50 py-3">
            <CardTitle className="text-sm uppercase tracking-widest font-bold flex items-center gap-2">
              <i className="las la-chess-knight text-lg text-primary"></i>
              Strategies
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div>
              <div className="text-xs text-secondary font-medium mb-1">Best Strategy</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary">{bestStrat.key}</span>
                <span className="text-success font-bold">+{currencySymbol}{bestStrat.val.toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
            <div className="pt-3 border-t border-subtle">
              <div className="text-xs text-secondary font-medium mb-1">Worst Strategy</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary">{worstStrat.key}</span>
                <span className="text-danger font-bold">-{currencySymbol}{Math.abs(worstStrat.val).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Sessions */}
        <Card className="overflow-hidden border-default shadow-sm">
          <CardHeader className="border-b border-subtle bg-elevated/50 py-3">
            <CardTitle className="text-sm uppercase tracking-widest font-bold flex items-center gap-2">
              <i className="las la-clock text-lg text-primary"></i>
              Sessions
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div>
              <div className="text-xs text-secondary font-medium mb-1">Most Profitable Session</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary">{bestSession.key}</span>
                <span className="text-success font-bold">+{currencySymbol}{bestSession.val.toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
            <div className="pt-3 border-t border-subtle">
              <div className="text-xs text-secondary font-medium mb-1">Most Costly Session</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary">{worstSession.key}</span>
                <span className="text-danger font-bold">-{currencySymbol}{Math.abs(worstSession.val).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Days of Week */}
        <Card className="overflow-hidden border-default shadow-sm">
          <CardHeader className="border-b border-subtle bg-elevated/50 py-3">
            <CardTitle className="text-sm uppercase tracking-widest font-bold flex items-center gap-2">
              <i className="las la-calendar-day text-lg text-primary"></i>
              Days of Week
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div>
              <div className="text-xs text-secondary font-medium mb-1">Best Day</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary">{bestDay.key}</span>
                <span className="text-success font-bold">+{currencySymbol}{bestDay.val.toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
            <div className="pt-3 border-t border-subtle">
              <div className="text-xs text-secondary font-medium mb-1">Worst Day</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary">{worstDay.key}</span>
                <span className="text-danger font-bold">-{currencySymbol}{Math.abs(worstDay.val).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Averages */}
        <Card className="overflow-hidden border-default shadow-sm">
          <CardHeader className="border-b border-subtle bg-elevated/50 py-3">
            <CardTitle className="text-sm uppercase tracking-widest font-bold flex items-center gap-2">
              <i className="las la-balance-scale text-lg text-primary"></i>
              Averages
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div>
              <div className="text-xs text-secondary font-medium mb-1">Average Winner</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-success">+{currencySymbol}{avgWin.toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
            <div className="pt-3 border-t border-subtle">
              <div className="text-xs text-secondary font-medium mb-1">Average Loser</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-danger">-{currencySymbol}{avgLoss.toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Specific Setups */}
        <Card className="overflow-hidden border-default shadow-sm">
          <CardHeader className="border-b border-subtle bg-elevated/50 py-3">
            <CardTitle className="text-sm uppercase tracking-widest font-bold flex items-center gap-2">
              <i className="las la-crosshairs text-lg text-primary"></i>
              Setups
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div>
              <div className="text-xs text-secondary font-medium mb-1">Most Profitable Setup</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary truncate max-w-[150px]">{bestSetup.key}</span>
                <span className="text-success font-bold">+{currencySymbol}{bestSetup.val.toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
            <div className="pt-3 border-t border-subtle">
              <div className="text-xs text-secondary font-medium mb-1">Most Common Losing Setup</div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-primary truncate max-w-[150px]">{worstSetup.key}</span>
                <span className="text-danger font-bold">-{currencySymbol}{Math.abs(worstSetup.val).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
          </CardContent>
        </Card>

      </div>

      {/* Advanced AI Tilt Analysis */}
      <div className="mt-8">
        <TiltAnalyzer trades={trades} />
      </div>
    </div>
  );
}
