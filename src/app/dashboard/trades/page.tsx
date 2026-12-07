"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { useTierTheme } from "@/hooks/useTierTheme";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import toast from "react-hot-toast";
import { combineTradesGroup, findPyramidedTradeGroups } from "@/lib/tradeCombine";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent } from "@/components/ui/Card";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import { useDemo } from "@/lib/demoContext";
import { formatTradeDate, getLocalJsDate, getTradeDuration } from "@/lib/dateUtils";
import { useUiStore } from "@/store/useUiStore";
import ShareTradeModal from "@/components/dashboard/ShareTradeModal";
import CombinedTradeModal from "@/components/dashboard/CombinedTradeModal";
import { WorkspaceBadge } from "@/components/shared/WorkspaceBadge";
import { LIQUIDITY_SWEEP_OPTIONS } from "@/config/strategies";


export default function TradesPage() {
  const { user, tier, role } = useAuth();
  const { isDemoMode } = useDemo();
  const theme = useTierTheme();
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [accounts, setAccounts] = useState<AccountDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("ALL");
  const [includeIpos, setIncludeIpos] = useState(true);
  const [shareTrade, setShareTrade] = useState<TradeDoc | null>(null);
  const [inspectedCombinedTrade, setInspectedCombinedTrade] = useState<TradeDoc | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [combining, setCombining] = useState(false);
  const [dismissedClusters, setDismissedClusters] = useState<string[]>([]);
  const [sweepFilter, setSweepFilter] = useState<string>("ALL");
  const { activeWorkspace, setWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";
  const currencySymbol = isDomestic ? "₹" : "$";

  const getTradeNet = (trade: TradeDoc) =>
    isDomestic
      ? (trade as any).net_pnl ?? trade.profit_loss ?? 0
      : (trade.profit_loss || 0) - (trade.commission || 0);

  useEffect(() => {
    if (user || isDemoMode) {
      fetchGlobalTrades();
    }
  }, [user, role, isDemoMode]);

  const fetchGlobalTrades = async () => {
    try {
      setLoading(true);

      if (role === "admin") {
        setAccounts(DEMO_ACCOUNTS);
        const demoTrades: TradeDoc[] = [];
        for (const acc of DEMO_ACCOUNTS) {
          demoTrades.push(...generateTradesForAccount(acc.id, 0, 30, 0.55, 1.0));
        }
        demoTrades.sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime());
        setTrades(demoTrades);
        setLoading(false);
        return;
      }

      if (!user) return;


      // Fetch all accounts for user
      const accQuery = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
      const accSnap = await getDocs(accQuery);
      const accDocs = accSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as AccountDoc));
      setAccounts(accDocs);

      if (accDocs.length === 0) {
        setTrades([]);
        setLoading(false);
        return;
      }

      // Fetch trades for these accounts
      let allTrades: TradeDoc[] = [];
      for (const acc of accDocs) {
        const tQuery = query(collection(db, "trades"), where("account_id", "==", acc.id));
        const tSnap = await getDocs(tQuery);
        const tDocs = tSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as TradeDoc));
        allTrades = [...allTrades, ...tDocs];
      }
      
      // Sort by close_time descending
      allTrades.sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime());
      setTrades(allTrades);
    } catch (error) {
      console.error("Error fetching global trades:", error);
    } finally {
      setLoading(false);
    }
  };

  const filteredTrades = trades.filter(t => {
    // 1. Filter by workspace accounts
    const account = accounts.find(a => a.id === t.account_id);
    if (!account) return false;
    const isAccDomestic = account.market_type === "DOMESTIC";
    if (isDomestic && !isAccDomestic) return false;
    if (!isDomestic && isAccDomestic) return false;

    // 2. Filter by search term
    const matchesSearch = t.symbol.toLowerCase().includes(searchTerm.toLowerCase());
    
    // 3. Filter by selected account ID
    const matchesAccount = selectedAccountId === "ALL" || t.account_id === selectedAccountId;
    
    // 4. IPO filter
    if (isDomestic && !includeIpos) {
      if ((t as any).domestic_segment === "IPO") return false;
    }

    // 5. Liquidity Sweep filter
    if (sweepFilter !== "ALL") {
      if ((t.sweep_type || "NONE") !== sweepFilter) return false;
    }
    
    return matchesSearch && matchesAccount;
  });

  const workspaceAccounts = accounts.filter(a => 
    (isDomestic && a.market_type === "DOMESTIC") || 
    (!isDomestic && a.market_type !== "DOMESTIC")
  );

  const toggleSelectTrade = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCombineGroup = async (picked: TradeDoc[]) => {
    setCombining(true);
    try {
      const { updatedPrimary, deletedIds } = await combineTradesGroup(
        picked,
        isDomestic,
        isDemoMode || role === "admin"
      );
      const otherIds = new Set(deletedIds);
      setTrades((prev) =>
        prev
          .filter((t) => !otherIds.has(t.id))
          .map((t) => (t.id === updatedPrimary.id ? updatedPrimary : t))
      );
      setSelectedIds([]);
      toast.success(`Combined ${picked.length} pyramided trades into 1!`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to combine trades.");
    } finally {
      setCombining(false);
    }
  };

  const handleCombineTrades = async () => {
    const picked = trades.filter((t) => selectedIds.includes(t.id));
    await handleCombineGroup(picked);
  };

  const pyramidedClusters = useMemo(() => {
    return findPyramidedTradeGroups(filteredTrades).filter(
      (c) => !dismissedClusters.includes(c.key)
    );
  }, [filteredTrades, dismissedClusters]);

  const isProOrElite = tier === 'pro' || tier === 'elite';

  const handleExportCSV = () => {
    if (!isProOrElite) {
      import("react-hot-toast").then(mod => mod.toast.error("Exporting data is a Pro & Elite feature. Please upgrade your plan!"));
      return;
    }
    
    // Basic CSV generation
    if (filteredTrades.length === 0) {
      import("react-hot-toast").then(mod => mod.toast.error("No trades to export."));
      return;
    }

    const headers = ["Account", "Symbol", "Open Time", "Close Time", "Type", "Lots", "Open Price", "Close Price", "Profit/Loss", "Commission"];
    const csvContent = [
      headers.join(","),
      ...filteredTrades.map(t => {
        const accName = accounts.find(a => a.id === t.account_id)?.label || "Unknown";
        return `"${accName}","${t.symbol}","${new Date(t.open_time).toISOString()}","${new Date(t.close_time).toISOString()}","${t.direction}",${t.lot_size},${t.open_price},${t.close_price},${t.profit_loss},${t.commission}`;
      })
    ].join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `trading_history_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const summaryStats = (() => {
    let totalNet = 0;
    let wins = 0;
    filteredTrades.forEach((t) => {
      const n = getTradeNet(t);
      totalNet += n;
      if (n > 0) wins++;
    });
    const wr = filteredTrades.length > 0 ? (wins / filteredTrades.length) * 100 : 0;
    return { totalNet, wr };
  })();

  return (
    <div className="space-y-5 max-w-7xl mx-auto animate-in fade-in font-sans pb-10">
      {/* Cockpit Hero Card */}
      <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
        <div className={`h-1 w-full ${isDomestic ? "bg-emerald-600" : "bg-blue-600"}`} />
        <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
              <i className="las la-book-open text-2xl" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
                {isDomestic ? "Domestic" : "Global"} Trade Ledger
              </h1>
              <p className="text-secondary text-xs sm:text-sm mt-0.5">
                Inspect, filter, and share individual trades across your {isDomestic ? "Domestic (INR)" : "Global (USD)"} accounts.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center bg-base border border-default rounded-xl p-0.5">
              <button
                type="button"
                onClick={() => setWorkspace("GLOBAL")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  !isDomestic ? "bg-blue-600 text-white" : "text-secondary hover:text-primary"
                }`}
              >
                Global (USD)
              </button>
              <button
                type="button"
                onClick={() => setWorkspace("DOMESTIC")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  isDomestic ? "bg-emerald-600 text-white" : "text-secondary hover:text-primary"
                }`}
              >
                Domestic (INR)
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCSV}
              className={!isProOrElite ? "opacity-70" : ""}
              leftIcon={<i className={`las ${isProOrElite ? "la-download" : "la-lock"} text-base`} />}
            >
              Export CSV
            </Button>
          </div>
        </div>
      </div>

      {/* Summary KPI Strip + Filter Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-5 grid grid-cols-3 gap-3">
          <div className="rounded-xl bg-surface border border-default p-3.5">
            <span className="text-[10px] font-bold uppercase text-muted block">Trades</span>
            <span className="text-lg font-mono font-extrabold text-primary mt-0.5 block">
              {filteredTrades.length}
            </span>
          </div>
          <div className="rounded-xl bg-surface border border-default p-3.5 min-w-0">
            <span className="text-[10px] font-bold uppercase text-muted block">Net P&amp;L</span>
            <span
              className={`text-lg font-mono font-extrabold mt-0.5 block truncate ${
                summaryStats.totalNet >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {summaryStats.totalNet >= 0 ? "+" : "-"}
              {currencySymbol}
              {Math.abs(summaryStats.totalNet).toLocaleString(isDomestic ? "en-IN" : "en-US", {
                maximumFractionDigits: 0,
              })}
            </span>
          </div>
          <div className="rounded-xl bg-surface border border-default p-3.5">
            <span className="text-[10px] font-bold uppercase text-muted block">Win Rate</span>
            <span className="text-lg font-mono font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 block">
              {summaryStats.wr.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl bg-surface border border-default p-3 flex flex-wrap items-center gap-2.5">
          {isDomestic && (
            <button
              type="button"
              onClick={() => setIncludeIpos(!includeIpos)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                includeIpos
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-base text-secondary border-default"
              }`}
            >
              {includeIpos ? "IPOs Included" : "Trades Only"}
            </button>
          )}
          <div className="flex-1 min-w-[160px]">
            <Input
              placeholder="Search symbols..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<i className="las la-search text-base" />}
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              options={[
                { value: "ALL", label: `All ${isDomestic ? "Domestic" : "Global"} Accounts` },
                ...workspaceAccounts.map((a) => ({ value: a.id, label: a.label })),
              ]}
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
            />
          </div>
          <div className="w-full sm:w-44">
            <Select
              options={[
                { value: "ALL", label: "All Sweep Types" },
                ...LIQUIDITY_SWEEP_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.shortLabel,
                })),
              ]}
              value={sweepFilter}
              onChange={(e) => setSweepFilter(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Auto-Detected Pyramided Trades Banner */}
      {pyramidedClusters.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <i className="las la-layer-group text-amber-600 dark:text-amber-400 text-lg shrink-0" />
              <span className="text-xs sm:text-sm font-bold text-primary">
                Pyramided Trades Detected ({pyramidedClusters.length} group{pyramidedClusters.length > 1 ? "s" : ""})
              </span>
            </div>
            <span className="text-[11px] text-secondary hidden sm:inline">
              Same symbol &amp; direction opened within 30m
            </span>
          </div>
          <div className="flex flex-col gap-2">
            {pyramidedClusters.slice(0, 3).map((cluster) => (
              <div
                key={cluster.key}
                className="rounded-xl bg-surface border border-default px-3 py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-bold text-primary">{cluster.symbol}</span>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      cluster.direction === "BUY"
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {cluster.direction}
                  </span>
                  <span className="text-xs font-mono text-secondary">
                    {cluster.trades.length} entries
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={combining}
                    onClick={() => handleCombineGroup(cluster.trades)}
                  >
                    Combine {cluster.trades.length} into 1
                  </Button>
                  <button
                    type="button"
                    onClick={() => setDismissedClusters((prev) => [...prev, cluster.key])}
                    className="w-7 h-7 rounded-lg bg-base border border-default text-muted hover:text-primary flex items-center justify-center cursor-pointer"
                    title="Dismiss suggestion"
                  >
                    <i className="las la-times text-xs" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Combine Pyramided Trades Bar */}
      {selectedIds.length > 0 && (
        <div className="rounded-2xl bg-surface border border-blue-500/40 p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-blue-600 text-white text-xs font-mono font-bold flex items-center justify-center">
              {selectedIds.length}
            </span>
            <div>
              <p className="text-xs sm:text-sm font-bold text-primary">
                {selectedIds.length === 1
                  ? "Select 1+ more pyramided entry (same symbol & direction) to combine"
                  : `${selectedIds.length} pyramided trades selected`}
              </p>
              <p className="text-[11px] text-muted">
                Merges size, P&amp;L, fees, and calculates weighted-average entry/exit price into 1 trade.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSelectedIds([])}
            >
              Clear
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={selectedIds.length < 2 || combining}
              onClick={handleCombineTrades}
            >
              {combining ? "Combining..." : `Combine ${selectedIds.length} into 1`}
            </Button>
          </div>
        </div>
      )}

      {/* Mobile Card List (md:hidden) */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="rounded-2xl bg-surface border border-default p-8 flex justify-center">
            <LoadingSpinner />
          </div>
        ) : filteredTrades.length === 0 ? (
          <div className="rounded-2xl bg-surface border border-dashed border-default p-8 text-center text-sm text-secondary">
            No trades found.
          </div>
        ) : (
          filteredTrades.map((trade) => {
            const netPnL = getTradeNet(trade);
            const account = accounts.find((a) => a.id === trade.account_id);
            const qty = (trade as any).units ?? trade.quantity ?? (trade as any).lots ?? trade.lot_size ?? 0;
            const isWin = netPnL >= 0;

            return (
              <div
                key={trade.id}
                onClick={() => {
                  if (trade.combined_entries && trade.combined_entries.length > 1) {
                    setInspectedCombinedTrade(trade);
                  }
                }}
                className={`rounded-2xl bg-surface border border-default p-4 space-y-3 relative overflow-hidden ${
                  trade.combined_entries && trade.combined_entries.length > 1 ? "cursor-pointer" : ""
                }`}
              >
                <div className={`absolute top-0 left-0 w-1 h-full ${isWin ? "bg-emerald-500" : "bg-rose-500"}`} />
                <div className="flex items-start justify-between gap-2 pl-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(trade.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelectTrade(trade.id)}
                      className="mt-1 rounded border-default text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                      aria-label={`Select ${trade.symbol} trade`}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-base text-primary truncate">{trade.symbol}</span>
                        <Badge variant={trade.direction === "BUY" ? "info" : "danger"} size="sm">
                          {trade.direction}
                        </Badge>
                        {trade.combined_entries && trade.combined_entries.length > 1 && (
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                            Combined ({trade.combined_entries.length})
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-muted mt-0.5">
                        {account?.label || "Account"}
                      </p>
                      {getLocalJsDate(trade.open_time) ? (
                        <>
                          <p className="text-[11px] font-mono text-secondary mt-0.5">
                            Open: {formatTradeDate(trade.open_time)}
                          </p>
                          <p className="text-[11px] font-mono text-secondary">
                            Close: {formatTradeDate(trade.close_time || (trade as any).trade_date)}
                          </p>
                        </>
                      ) : (
                        <p className="text-[11px] font-mono text-secondary mt-0.5">
                          Time: {formatTradeDate(trade.close_time || (trade as any).trade_date)}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`text-base font-mono font-extrabold shrink-0 ${
                      isWin ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {isWin ? "+" : "-"}
                    {currencySymbol}
                    {Math.abs(netPnL).toLocaleString(isDomestic ? "en-IN" : "en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pl-2 pt-2 border-t border-subtle text-xs font-mono text-secondary">
                  <span>
                    {isDomestic ? "Qty" : "Lots"}: <strong className="text-primary">{isDomestic ? qty : Number(qty).toFixed(2)}</strong>
                  </span>
                  <span>
                    {isDomestic ? trade.open_price.toFixed(2) : trade.open_price.toFixed(5)} →{" "}
                    {isDomestic ? trade.close_price.toFixed(2) : trade.close_price.toFixed(5)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={`/trade/${trade.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="px-2.5 py-1 rounded-lg bg-base border border-default text-secondary hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1"
                    >
                      <i className="las la-play-circle text-sm" />
                      <span>Replay</span>
                    </Link>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShareTrade(trade);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-base border border-default text-secondary hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1 cursor-pointer"
                    >
                      <i className="las la-share-alt text-sm" />
                      <span>Share</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table (hidden md:block) */}
      <Card className="hidden md:block overflow-hidden rounded-2xl border-default">
        <div className="overflow-x-auto pb-2">
          <table className="w-full text-sm text-left">
            <thead className="bg-elevated text-xs uppercase text-secondary font-bold tracking-wider border-b border-subtle">
              <tr>
                <th className="pl-5 pr-2 py-4 w-10">
                  <span className="sr-only">Select</span>
                </th>
                <th className="px-6 py-4 hidden md:table-cell">Account</th>
                <th className="px-6 py-4 hidden sm:table-cell">Open Date & Time</th>
                <th className="px-6 py-4">Close Date & Time</th>
                <th className="px-6 py-4 hidden lg:table-cell">Duration</th>
                <th className="px-6 py-4">Symbol</th>
                <th className="px-6 py-4">Type</th>
                <th className="px-6 py-4 text-right hidden sm:table-cell">{isDomestic ? 'Qty' : 'Lots'}</th>
                <th className="px-6 py-4 text-right hidden lg:table-cell">Open / Close</th>
                <th className="px-6 py-4 text-right">Net PnL</th>
                <th className="px-4 py-4 text-right">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-6 py-12"><LoadingSpinner /></td>
                </tr>
              ) : filteredTrades.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-6 py-12 text-center text-secondary font-medium">No trades found.</td>
                </tr>
              ) : (
                filteredTrades.map((trade) => {
                  const netPnL = getTradeNet(trade);
                  const account = accounts.find(a => a.id === trade.account_id);
                  const qty = (trade as any).units ?? trade.quantity ?? (trade as any).lots ?? trade.lot_size ?? 0;
                  
                  return (
                    <tr
                      key={trade.id}
                      onClick={() => {
                        if (trade.combined_entries && trade.combined_entries.length > 1) {
                          setInspectedCombinedTrade(trade);
                        }
                      }}
                      className={`hover:bg-elevated transition-colors group ${
                        trade.combined_entries && trade.combined_entries.length > 1 ? "cursor-pointer" : ""
                      }`}
                    >
                      <td className="pl-5 pr-2 py-4 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(trade.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelectTrade(trade.id)}
                          className="rounded border-default text-blue-600 focus:ring-blue-500 cursor-pointer"
                          aria-label={`Select ${trade.symbol} trade`}
                        />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap hidden md:table-cell">
                        <div className="flex items-center gap-2">
                          <div className={`w-2 h-2 rounded-full ${account?.account_type === 'real' ? 'bg-success' : 'bg-info'}`}></div>
                          <span className="text-primary font-semibold text-xs">{account?.label || "Unknown"}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap hidden sm:table-cell">
                        <div className="text-primary font-medium">
                          {formatTradeDate(
                            getLocalJsDate(trade.open_time)
                              ? trade.open_time
                              : trade.close_time || (trade as any).trade_date
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-primary font-medium">
                          {formatTradeDate(trade.close_time || (trade as any).trade_date)}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap hidden lg:table-cell">
                        <div className="text-secondary font-medium">{getTradeDuration(trade.open_time, trade.close_time)}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-normal break-words min-w-[140px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-primary tracking-tight">{trade.symbol}</span>
                          {trade.combined_entries && trade.combined_entries.length > 1 && (
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                              Combined ({trade.combined_entries.length})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <Badge variant={trade.direction === 'BUY' ? 'info' : 'danger'} size="sm">
                          <i className={trade.direction === 'BUY' ? "las la-arrow-up mr-1" : "las la-arrow-down mr-1"}></i>
                          {trade.direction}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right font-mono text-primary font-semibold hidden sm:table-cell">
                        {isDomestic ? qty : Number(qty).toFixed(2)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right font-mono hidden lg:table-cell">
                        <div className="text-primary font-semibold">{isDomestic ? trade.open_price.toFixed(2) : trade.open_price.toFixed(5)}</div>
                        <div className="text-xs text-muted">→ {isDomestic ? trade.close_price.toFixed(2) : trade.close_price.toFixed(5)}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <span className={`text-base font-bold tracking-tight ${netPnL > 0 ? 'text-success' : 'text-danger'}`}>
                          {netPnL > 0 ? '+' : ''}{currencySymbol}{Math.abs(netPnL).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/trade/${trade.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="w-8 h-8 rounded-lg bg-base border border-subtle hover:border-blue-500/40 text-secondary hover:text-blue-600 dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors"
                            title="Replay trade"
                          >
                            <i className="las la-play-circle text-sm" />
                          </Link>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShareTrade(trade);
                            }}
                            className="w-8 h-8 rounded-lg bg-base border border-subtle hover:border-blue-500/40 text-secondary hover:text-blue-600 dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors cursor-pointer"
                            title="Share trade"
                          >
                            <i className="las la-share-alt text-sm" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <ShareTradeModal
        isOpen={!!shareTrade}
        onClose={() => setShareTrade(null)}
        trade={shareTrade}
        currency={isDomestic ? "INR" : "USD"}
        onUpdated={(tradeId, isPublic) => {
          setTrades((prev) =>
            prev.map((t) => (t.id === tradeId ? { ...t, is_public: isPublic } : t))
          );
        }}
      />

      <CombinedTradeModal
        trade={inspectedCombinedTrade}
        isDomestic={isDomestic}
        onClose={() => setInspectedCombinedTrade(null)}
        onUpdated={(updatedTrade) => {
          setTrades((prev) =>
            prev.map((t) => (t.id === updatedTrade.id ? updatedTrade : t))
          );
          setInspectedCombinedTrade(updatedTrade);
        }}
        onUncombined={(restoredTrades, originalCombinedId) => {
          setTrades((prev) => {
            const next = [...prev.filter((t) => t.id !== originalCombinedId), ...restoredTrades];
            next.sort(
              (a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime()
            );
            return next;
          });
        }}
      />
    </div>
  );
}
