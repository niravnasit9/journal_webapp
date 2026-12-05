"use client";

import { useState } from "react";
import { useUiStore } from "@/store/useUiStore";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { Area, AreaChart, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from "recharts";

interface AccountOverviewProps {
  account: AccountDoc;
  trades: TradeDoc[];
}

export default function AccountOverview({ account, trades }: AccountOverviewProps) {
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  const [includeIpo, setIncludeIpo] = useState(false);
  const [chartMode, setChartMode] = useState<"pnl" | "equity">("pnl");

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: isDomestic ? 'INR' : 'USD'
    }).format(val);
  };

  // Compute breakdown across ALL trades regardless of toggle
  let actualTradePnl = 0;
  let actualIpoPnl = 0;
  trades.forEach(t => {
    const pnl = isDomestic
      ? ((t as any).net_pnl ?? t.profit_loss ?? 0)
      : ((t.profit_loss || 0) - (t.commission || 0));
    if ((t as any).domestic_segment === 'IPO') {
      actualIpoPnl += pnl;
    } else {
      actualTradePnl += pnl;
    }
  });

  // Filter trades based on toggle
  const filteredTrades = includeIpo 
    ? trades 
    : trades.filter(t => (t as any).domestic_segment !== 'IPO');

  // Ensure trades are sorted chronologically for equity curve
  const chronoTrades = [...filteredTrades].sort((a, b) => new Date(a.close_time).getTime() - new Date(b.close_time).getTime());

  let currentEquity = account.initial_balance;
  let peakEquity = account.initial_balance;
  let maxDrawdownValue = 0;
  let maxDrawdownPct = 0;

  let totalWins = 0;
  let totalLosses = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let ipoPnl = 0;
  let tradePnl = 0;

  const equityCurve = [{ tradeIndex: 0, label: 'Start', equity: account.initial_balance, netPnl: 0, tradePnl: 0 }];

  chronoTrades.forEach((t, i) => {
    const pnl = isDomestic
      ? ((t as any).net_pnl ?? t.profit_loss ?? 0)
      : ((t.profit_loss || 0) - (t.commission || 0));
    currentEquity += pnl;

    if (pnl > 0) {
      totalWins++;
      grossProfit += pnl;
    } else if (pnl < 0) {
      totalLosses++;
      grossLoss += Math.abs(pnl);
    }

    if (currentEquity > peakEquity) {
      peakEquity = currentEquity;
    }

    const drawdown = peakEquity - currentEquity;
    const drawdownPct = peakEquity > 0 ? (drawdown / peakEquity) * 100 : 0;

    if (drawdown > maxDrawdownValue) maxDrawdownValue = drawdown;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;

    equityCurve.push({
      tradeIndex: i + 1,
      label: new Date(t.close_time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      equity: currentEquity,
      netPnl: currentEquity - account.initial_balance,
      tradePnl: pnl,
    });
  });

  const baseline = chartMode === "pnl" ? 0 : account.initial_balance;
  const chartValues = equityCurve.map((d) => (chartMode === "pnl" ? d.netPnl : d.equity));
  const dataMax = Math.max(...chartValues);
  const dataMin = Math.min(...chartValues);
  const splitOffset =
    dataMax <= baseline
      ? 0
      : dataMin >= baseline
      ? 1
      : (dataMax - baseline) / (dataMax - dataMin);

  const totalTrades = totalWins + totalLosses;
  const winRate = totalTrades > 0 ? (totalWins / totalTrades) * 100 : 0;
  const profitFactor = grossLoss > 0 ? (grossProfit / grossLoss) : (grossProfit > 0 ? 999 : 0);
  const netPnl = currentEquity - account.initial_balance;
  const netPnlPct = account.initial_balance > 0 ? (netPnl / account.initial_balance) * 100 : 0;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-bold text-primary tracking-tight">Account Overview</h2>
        {isDomestic && (
          <button 
            onClick={() => setIncludeIpo(!includeIpo)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border cursor-pointer ${
              includeIpo 
                ? 'bg-blue-500/10 border-blue-500/40 text-blue-600 dark:text-blue-400' 
                : 'bg-elevated border-default text-secondary hover:text-primary'
            }`}
            title="Toggle Combined IPO + Trading"
          >
            <i className={`las ${includeIpo ? 'la-compress-arrows-alt' : 'la-expand-arrows-alt'} text-base`}></i>
            {includeIpo ? 'Combined View' : 'Trading Only'}
          </button>
        )}
      </div>

      {/* Top Metrics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Starting Balance & Current Equity */}
        <div className="lg:col-span-2 bg-surface/50 border border-default rounded-xl p-6 flex flex-col justify-between group transition-all duration-300 hover:border-primary/20 hover:shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold text-secondary uppercase tracking-widest">Starting Balance</p>
              <p className="text-xl font-bold text-primary mt-1">{formatCurrency(account.initial_balance)}</p>
            </div>
            <div className="hidden sm:block h-10 w-px bg-subtle mx-4"></div>
            <div className="sm:text-right">
              <p className="text-[11px] font-bold text-secondary uppercase tracking-widest">Current Equity</p>
              <p className="text-3xl font-black text-primary tracking-tight mt-1">{formatCurrency(currentEquity)}</p>
            </div>
          </div>
        </div>

        {/* Net PnL */}
        <div className="bg-surface/50 border border-default rounded-xl p-6 flex flex-col justify-between group transition-all duration-300 hover:border-primary/20 hover:shadow-sm">
          <div>
            <p className="text-[11px] font-bold text-secondary uppercase tracking-widest">Net Return</p>
            <div className="mt-1 flex items-baseline gap-2">
              <p className={`text-3xl font-black tracking-tight ${netPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                {netPnl > 0 ? '+' : ''}{formatCurrency(netPnl)}
              </p>
            </div>
            <div className="mt-2 inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-elevated border border-default">
              <i className={`las ${netPnl >= 0 ? 'la-arrow-up text-emerald-500' : 'la-arrow-down text-rose-500'} mr-1`}></i>
              <span className={netPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}>{Math.abs(netPnlPct).toFixed(2)}%</span>
            </div>

            {/* P&L Breakdown */}
            {isDomestic && (
              <div className="mt-5 pt-4 border-t border-subtle grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-[10px] text-secondary uppercase font-bold tracking-widest block mb-1">Trades P&amp;L</span>
                  <span className={`font-bold ${actualTradePnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                    {actualTradePnl > 0 ? '+' : ''}{formatCurrency(actualTradePnl)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-secondary uppercase font-bold tracking-widest block mb-1">IPO P&amp;L</span>
                  <span className={`font-bold ${actualIpoPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                    {actualIpoPnl > 0 ? '+' : ''}{formatCurrency(actualIpoPnl)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Max Drawdown */}
        <div className="bg-surface/50 border border-default rounded-xl p-6 flex flex-col justify-between group transition-all duration-300 hover:border-primary/20 hover:shadow-sm">
          <div>
            <p className="text-[11px] font-bold text-secondary uppercase tracking-widest">Max Drawdown</p>
            <p className="text-3xl font-black text-rose-500 tracking-tight mt-1">
              -{formatCurrency(maxDrawdownValue)}
            </p>
            <div className="mt-2 inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-elevated border border-default">
              <span className="text-rose-500">-{maxDrawdownPct.toFixed(2)}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Equity Curve & Secondary Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Chart */}
        <div className="lg:col-span-2 bg-surface border border-default rounded-2xl p-5 sm:p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-sm font-bold text-primary uppercase tracking-wider flex items-center gap-2">
                {chartMode === "pnl" ? "Cumulative Profit / Loss" : "Account Equity Curve"}
                {includeIpo && isDomestic && (
                  <span className="text-blue-600 dark:text-blue-400 text-xs font-semibold">(Combined)</span>
                )}
              </h3>
              <p className="text-xs text-secondary mt-0.5">
                Green above {chartMode === "pnl" ? "breakeven" : "starting balance"}, rose below
              </p>
            </div>

            <div className="flex items-center bg-base border border-default rounded-xl p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setChartMode("pnl")}
                className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                  chartMode === "pnl"
                    ? "bg-blue-600 text-white"
                    : "text-secondary hover:text-primary"
                }`}
              >
                Net P&amp;L
              </button>
              <button
                type="button"
                onClick={() => setChartMode("equity")}
                className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                  chartMode === "equity"
                    ? "bg-blue-600 text-white"
                    : "text-secondary hover:text-primary"
                }`}
              >
                Equity
              </button>
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={equityCurve} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="splitStroke" x1="0" y1="0" x2="0" y2="1">
                    <stop offset={splitOffset} stopColor="#10b981" stopOpacity={1} />
                    <stop offset={splitOffset} stopColor="#f43f5e" stopOpacity={1} />
                  </linearGradient>
                  <linearGradient id="splitFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={0.28} />
                    <stop offset={splitOffset} stopColor="#10b981" stopOpacity={0.04} />
                    <stop offset={splitOffset} stopColor="#f43f5e" stopOpacity={0.04} />
                    <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.28} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                <XAxis
                  dataKey="tradeIndex"
                  stroke="var(--text-muted)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={12}
                  tickFormatter={(val) => (val === 0 ? "Start" : `T${val}`)}
                />
                <YAxis
                  stroke="var(--text-muted)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => {
                    const sym = isDomestic ? "₹" : "$";
                    const sign = val < 0 ? "-" : "";
                    const abs = Math.abs(val);
                    return abs >= 1000 ? `${sign}${sym}${(abs / 1000).toFixed(1)}k` : `${sign}${sym}${abs}`;
                  }}
                  domain={["auto", "auto"]}
                />
                <ReferenceLine
                  y={baseline}
                  stroke="var(--text-muted)"
                  strokeDasharray="4 4"
                  strokeOpacity={0.6}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload;
                    const isPos = pt.netPnl >= 0;
                    const isTradeWin = pt.tradePnl >= 0;
                    return (
                      <div className="rounded-xl bg-surface border border-default shadow-lg p-3 text-xs space-y-1.5 min-w-[170px]">
                        <div className="font-bold text-primary border-b border-subtle pb-1">
                          {pt.tradeIndex === 0 ? "Starting Balance" : `Trade #${pt.tradeIndex} · ${pt.label}`}
                        </div>
                        {pt.tradeIndex > 0 && (
                          <div className="flex justify-between gap-4">
                            <span className="text-muted">Trade P&amp;L</span>
                            <span className={`font-mono font-bold ${isTradeWin ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                              {isTradeWin ? "+" : ""}{formatCurrency(pt.tradePnl)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between gap-4">
                          <span className="text-muted">Net P&amp;L</span>
                          <span className={`font-mono font-bold ${isPos ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                            {isPos ? "+" : ""}{formatCurrency(pt.netPnl)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="text-muted">Equity</span>
                          <span className="font-mono font-bold text-primary">
                            {formatCurrency(pt.equity)}
                          </span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey={chartMode === "pnl" ? "netPnl" : "equity"}
                  stroke="url(#splitStroke)"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#splitFill)"
                  animationDuration={900}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Extra Stats */}
        <div className="grid grid-rows-3 gap-4">
          <div className="bg-surface/50 border border-default rounded-xl p-5 flex items-center justify-between group transition-all hover:border-primary/20">
             <div>
               <p className="text-[11px] font-bold text-secondary uppercase tracking-widest">Win Rate</p>
               <p className="text-2xl font-black tracking-tight text-primary mt-1">{winRate.toFixed(1)}%</p>
             </div>
             <div className="w-12 h-12 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-500">
               <i className="las la-trophy text-2xl"></i>
             </div>
          </div>
          
          <div className="bg-surface/50 border border-default rounded-xl p-5 flex items-center justify-between group transition-all hover:border-primary/20">
             <div>
               <p className="text-[11px] font-bold text-secondary uppercase tracking-widest">Profit Factor</p>
               <p className="text-2xl font-black tracking-tight text-primary mt-1">{profitFactor.toFixed(2)}</p>
             </div>
             <div className="w-12 h-12 rounded-xl bg-teal-500/10 flex items-center justify-center text-teal-500">
               <i className="las la-balance-scale text-2xl"></i>
             </div>
          </div>

          <div className="bg-surface/50 border border-default rounded-xl p-5 flex items-center justify-between group transition-all hover:border-primary/20">
             <div>
               <p className="text-[11px] font-bold text-secondary uppercase tracking-widest">Total Trades</p>
               <p className="text-2xl font-black tracking-tight text-primary mt-1">{totalTrades}</p>
             </div>
             <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-500">
               <i className="las la-exchange-alt text-2xl"></i>
             </div>
          </div>
        </div>
      </div>
    </div>
  );
}
