"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { useTierTheme } from "@/hooks/useTierTheme";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import toast from "react-hot-toast";
import { combineTradesGroup, findPyramidedTradeGroups } from "@/lib/tradeCombine";
import { AccountDoc, StrategyDoc, TradeDoc } from "@/lib/firebase/schema";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent } from "@/components/ui/Card";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { DEMO_ACCOUNTS, DEMO_STRATEGIES, generateTradesForAccount } from "@/lib/adminDemoData";
import { useDemo } from "@/lib/demoContext";
import { formatTradeDate, getLocalJsDate, getTradeDuration } from "@/lib/dateUtils";
import { useUiStore } from "@/store/useUiStore";
import ShareTradeModal from "@/components/dashboard/ShareTradeModal";
import CombinedTradeModal from "@/components/dashboard/CombinedTradeModal";
import PyramidedToast from "@/components/dashboard/PyramidedToast";
import { WorkspaceBadge } from "@/components/shared/WorkspaceBadge";
import { LIQUIDITY_SWEEP_OPTIONS } from "@/config/strategies";
import { deleteManualTradeClient } from "@/lib/tradeClientActions";


export default function TradesPage() {
  const { user, tier, role } = useAuth();
  const { isDemoMode } = useDemo();
  const theme = useTierTheme();
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [accounts, setAccounts] = useState<AccountDoc[]>([]);
  const [strategies, setStrategies] = useState<StrategyDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("ALL");
  const [strategyFilter, setStrategyFilter] = useState("ALL");
  const [includeIpos, setIncludeIpos] = useState(true);
  const [shareTrade, setShareTrade] = useState<TradeDoc | null>(null);
  const [inspectedCombinedTrade, setInspectedCombinedTrade] = useState<TradeDoc | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [combining, setCombining] = useState(false);
  const [deletingTradeId, setDeletingTradeId] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileSelectMode, setMobileSelectMode] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const handleDeleteTrade = async (trade: TradeDoc) => {
    if (!window.confirm(`Delete ${trade.symbol} (${trade.direction}) trade permanently?`)) return;
    setDeletingTradeId(trade.id);
    try {
      if (!(isDemoMode || role === "admin")) {
        const res = await deleteManualTradeClient(trade.id, trade.account_id);
        if (!res.success) throw new Error(res.error || "Failed to delete trade");
      }
      setTrades((prev) => prev.filter((t) => t.id !== trade.id));
      toast.success("Trade deleted");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete trade");
    } finally {
      setDeletingTradeId(null);
    }
  };
  const [dismissedClusters, setDismissedClusters] = useState<string[]>([]);
  const [sweepFilter, setSweepFilter] = useState<string>("ALL");
  const [directionFilter, setDirectionFilter] = useState<"ALL" | "BUY" | "SELL">("ALL");
  const [outcomeFilter, setOutcomeFilter] = useState<"ALL" | "WIN" | "LOSS">("ALL");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "pnl_high" | "pnl_low">("newest");
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);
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

  const handleBulkDeleteSelected = async () => {
    const picked = trades.filter((t) => selectedIds.includes(t.id));
    if (picked.length === 0) return;
    if (!window.confirm(`Delete ${picked.length} selected trade${picked.length > 1 ? "s" : ""} permanently?`)) return;
    setBulkDeleting(true);
    try {
      if (!(isDemoMode || role === "admin")) {
        for (const t of picked) {
          const res = await deleteManualTradeClient(t.id, t.account_id);
          if (!res.success) throw new Error(res.error || "Failed to delete trade");
        }
      }
      const delSet = new Set(selectedIds);
      setTrades((prev) => prev.filter((t) => !delSet.has(t.id)));
      setSelectedIds([]);
      toast.success(`Deleted ${picked.length} trade${picked.length > 1 ? "s" : ""}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete selected trades");
    } finally {
      setBulkDeleting(false);
    }
  };

  const fetchGlobalTrades = async () => {
    try {
      setLoading(true);

      if (role === "admin") {
        setAccounts(DEMO_ACCOUNTS);
        setStrategies(DEMO_STRATEGIES);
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


      // Fetch all accounts & strategies for user
      const accQuery = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
      const stratQuery = query(collection(db, "strategies"), where("owner_uid", "==", user.uid));
      const [accSnap, stratSnap] = await Promise.all([getDocs(accQuery), getDocs(stratQuery)]);
      const accDocs = accSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as AccountDoc));
      const stratDocs = stratSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as StrategyDoc));
      setAccounts(accDocs);
      setStrategies(stratDocs);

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

  const filteredTrades = useMemo(() => {
    const list = trades.filter((t) => {
      // 1. Filter by workspace accounts
      const account = accounts.find((a) => a.id === t.account_id);
      if (!account) return false;
      const isAccDomestic = account.market_type === "DOMESTIC";
      if (isDomestic && !isAccDomestic) return false;
      if (!isDomestic && isAccDomestic) return false;

      // 2. Filter by search term (symbol or account label)
      const q = searchTerm.trim().toLowerCase();
      if (q) {
        const matchesSymbol = t.symbol.toLowerCase().includes(q);
        const matchesAccountLabel = (account.label || "").toLowerCase().includes(q);
        if (!matchesSymbol && !matchesAccountLabel) return false;
      }

      // 3. Filter by selected account ID
      if (selectedAccountId !== "ALL" && t.account_id !== selectedAccountId) return false;

      // 4. IPO filter
      if (isDomestic && !includeIpos && (t as any).domestic_segment === "IPO") {
        return false;
      }

      // 5. Liquidity Sweep filter
      if (sweepFilter !== "ALL" && (t.sweep_type || "NONE") !== sweepFilter) {
        return false;
      }

      // 6. Direction filter
      if (directionFilter !== "ALL" && t.direction !== directionFilter) {
        return false;
      }

      // 7. Outcome filter
      if (outcomeFilter !== "ALL") {
        const net = getTradeNet(t);
        if (outcomeFilter === "WIN" && net <= 0) return false;
        if (outcomeFilter === "LOSS" && net >= 0) return false;
      }

      // 8. Strategy filter
      if (strategyFilter === "UNTAGGED") {
        if (t.strategy_id) return false;
      } else if (strategyFilter !== "ALL") {
        if (t.strategy_id !== strategyFilter) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "newest") {
        return new Date(b.close_time || (b as any).trade_date).getTime() - new Date(a.close_time || (a as any).trade_date).getTime();
      }
      if (sortBy === "oldest") {
        return new Date(a.close_time || (a as any).trade_date).getTime() - new Date(b.close_time || (b as any).trade_date).getTime();
      }
      if (sortBy === "pnl_high") {
        return getTradeNet(b) - getTradeNet(a);
      }
      return getTradeNet(a) - getTradeNet(b);
    });
  }, [
    trades,
    accounts,
    isDomestic,
    searchTerm,
    selectedAccountId,
    includeIpos,
    sweepFilter,
    directionFilter,
    outcomeFilter,
    strategyFilter,
    sortBy,
  ]);

  // Reset to page 1 when filters/workspace change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedAccountId, includeIpos, sweepFilter, directionFilter, outcomeFilter, strategyFilter, sortBy, activeWorkspace, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredTrades.length / pageSize));
  const paginatedTrades = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTrades.slice(start, start + pageSize);
  }, [filteredTrades, currentPage, pageSize]);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    selectedAccountId !== "ALL" ||
    sweepFilter !== "ALL" ||
    directionFilter !== "ALL" ||
    outcomeFilter !== "ALL" ||
    strategyFilter !== "ALL" ||
    (isDomestic && !includeIpos);

  const clearAllFilters = () => {
    setSearchTerm("");
    setSelectedAccountId("ALL");
    setSweepFilter("ALL");
    setDirectionFilter("ALL");
    setOutcomeFilter("ALL");
    setStrategyFilter("ALL");
    setIncludeIpos(true);
    setSortBy("newest");
  };

  const workspaceAccounts = accounts.filter(a => 
    (isDomestic && a.market_type === "DOMESTIC") || 
    (!isDomestic && a.market_type !== "DOMESTIC")
  );

  const toggleSelectTrade = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allVisibleSelected =
    paginatedTrades.length > 0 && paginatedTrades.every((t) => selectedIds.includes(t.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(paginatedTrades.map((t) => t.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...paginatedTrades.map((t) => t.id)]);
      setSelectedIds(Array.from(merged));
    }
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

  const summaryStats = useMemo(() => {
    let totalNet = 0;
    let totalFees = 0;
    let grossWin = 0;
    let grossLoss = 0;
    let wins = 0;
    let losses = 0;
    filteredTrades.forEach((t) => {
      const n = getTradeNet(t);
      totalNet += n;
      totalFees += t.commission || 0;
      if (n > 0) {
        wins++;
        grossWin += n;
      } else if (n < 0) {
        losses++;
        grossLoss += Math.abs(n);
      }
    });
    const wr = filteredTrades.length > 0 ? (wins / filteredTrades.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0;
    const avgWin = wins > 0 ? grossWin / wins : 0;
    const avgLoss = losses > 0 ? grossLoss / losses : 0;
    return { totalNet, totalFees, wr, wins, losses, profitFactor, avgWin, avgLoss };
  }, [filteredTrades, isDomestic]);

  const activeAdvancedFilterCount =
    (selectedAccountId !== "ALL" ? 1 : 0) +
    (strategyFilter !== "ALL" ? 1 : 0) +
    (sweepFilter !== "ALL" ? 1 : 0) +
    (sortBy !== "newest" ? 1 : 0) +
    (isDomestic && !includeIpos ? 1 : 0);

  return (
    <div className="w-full min-w-0 space-y-4 max-w-7xl mx-auto animate-in fade-in font-sans pb-24 sm:pb-12">
      {/* Floating Pyramided Trades Notification (auto-hides after 5s) */}
      <PyramidedToast
        clusters={pyramidedClusters}
        combining={combining}
        onCombine={handleCombineGroup}
        onDismissCluster={(key) => setDismissedClusters((prev) => [...prev, key])}
      />

      {/* Sleek Minimal Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight truncate">
                {isDomestic ? "Domestic" : "Global"} Trades
              </h1>
              <span className="text-xs font-mono tabular-nums font-bold px-2.5 py-0.5 rounded-full bg-surface border border-default text-secondary shrink-0">
                {filteredTrades.length}
              </span>
            </div>
            <p className="text-xs text-muted mt-0.5 truncate">
              Tap any execution to inspect charts, notes, or entries
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2">
          <div className="grid grid-cols-2 sm:flex items-center bg-surface border border-default rounded-xl p-1 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={() => setWorkspace("GLOBAL")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer text-center ${
                !isDomestic ? "bg-blue-600 text-white shadow-sm" : "text-secondary hover:text-primary"
              }`}
            >
              Global
            </button>
            <button
              type="button"
              onClick={() => setWorkspace("DOMESTIC")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer text-center ${
                isDomestic ? "bg-emerald-600 text-white shadow-sm" : "text-secondary hover:text-primary"
              }`}
            >
              Domestic
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCSV}
            title="Export CSV"
            className={`h-9 px-3 rounded-xl bg-surface border border-default hover:border-strong text-xs font-bold text-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
              !isProOrElite ? "opacity-75" : ""
            }`}
          >
            <i className={`las ${isProOrElite ? "la-download" : "la-lock"} text-base`} />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </div>

      {/* Unified Performance Summary Strip */}
      <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5 shadow-sm">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6 items-center">
          <div className="col-span-2 lg:col-span-1 flex items-center justify-between lg:block pb-3 lg:pb-0 border-b lg:border-b-0 lg:border-r border-subtle lg:pr-5">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                Net Performance
              </span>
              <span
                className={`text-2xl sm:text-3xl font-mono tabular-nums font-black tracking-tight mt-0.5 block ${
                  summaryStats.totalNet >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {summaryStats.totalNet >= 0 ? "+" : "-"}
                {currencySymbol}
                {Math.abs(summaryStats.totalNet).toLocaleString(isDomestic ? "en-IN" : "en-US", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>
            {summaryStats.totalFees > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-muted lg:mt-1 block">
                Fees: {currencySymbol}
                {summaryStats.totalFees.toLocaleString(isDomestic ? "en-IN" : "en-US", {
                  maximumFractionDigits: 2,
                })}
              </span>
            )}
          </div>

          <div className="lg:border-r border-subtle lg:pr-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted">Win Rate</span>
              <span className="text-[11px] font-mono tabular-nums text-secondary">
                {summaryStats.wins}W · {summaryStats.losses}L
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2.5">
              <span className="text-lg sm:text-xl font-mono tabular-nums font-extrabold text-primary">
                {summaryStats.wr.toFixed(1)}%
              </span>
              <div className="flex-1 h-2 rounded-full bg-rose-500/20 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, summaryStats.wr))}%` }}
                />
              </div>
            </div>
          </div>

          <div className="lg:border-r border-subtle lg:pr-5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
              Profit Factor
            </span>
            <span
              className={`text-lg sm:text-xl font-mono tabular-nums font-extrabold mt-1 block ${
                summaryStats.profitFactor >= 1.5
                  ? "text-emerald-600 dark:text-emerald-400"
                  : summaryStats.profitFactor >= 1
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {summaryStats.profitFactor === Infinity ? "∞" : summaryStats.profitFactor.toFixed(2)}
            </span>
          </div>

          <div className="col-span-2 lg:col-span-1 flex items-center justify-between lg:block pt-2 lg:pt-0 border-t lg:border-t-0 border-subtle">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
              Avg Win / Avg Loss
            </span>
            <div className="text-xs sm:text-sm font-mono tabular-nums font-bold mt-1 flex items-center gap-2">
              <span className="text-emerald-600 dark:text-emerald-400">
                +{currencySymbol}{summaryStats.avgWin.toFixed(2)}
              </span>
              <span className="text-muted">/</span>
              <span className="text-rose-600 dark:text-rose-400">
                -{currencySymbol}{summaryStats.avgLoss.toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Search + Quick Chips + Filter Drawer */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <Input
              placeholder="Search symbol or account..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<i className="las la-search text-base" />}
            />
          </div>

          <button
            type="button"
            onClick={() => setMobileFiltersOpen((v) => !v)}
            className={`h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
              mobileFiltersOpen || activeAdvancedFilterCount > 0
                ? "bg-blue-600/10 border-blue-500/40 text-blue-600 dark:text-blue-400"
                : "bg-surface border-default text-primary hover:border-strong"
            }`}
          >
            <i className="las la-sliders-h text-base" />
            <span>Filters</span>
            {activeAdvancedFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-mono flex items-center justify-center">
                {activeAdvancedFilterCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSelectMode((v) => {
                if (v) setSelectedIds([]);
                return !v;
              });
            }}
            className={`md:hidden h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
              mobileSelectMode || selectedIds.length > 0
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-surface border-default text-secondary"
            }`}
          >
            <i className="las la-check-square text-base" />
            <span>{mobileSelectMode ? "Done" : "Select"}</span>
          </button>
        </div>

        {/* Horizontal 1-Tap Quick Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {[
            { label: "All", active: outcomeFilter === "ALL" && directionFilter === "ALL", onClick: () => { setOutcomeFilter("ALL"); setDirectionFilter("ALL"); } },
            { label: "Winners", active: outcomeFilter === "WIN", onClick: () => setOutcomeFilter(outcomeFilter === "WIN" ? "ALL" : "WIN") },
            { label: "Losers", active: outcomeFilter === "LOSS", onClick: () => setOutcomeFilter(outcomeFilter === "LOSS" ? "ALL" : "LOSS") },
            { label: "Buy", active: directionFilter === "BUY", onClick: () => setDirectionFilter(directionFilter === "BUY" ? "ALL" : "BUY") },
            { label: "Sell", active: directionFilter === "SELL", onClick: () => setDirectionFilter(directionFilter === "SELL" ? "ALL" : "SELL") },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.onClick}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                chip.active
                  ? "bg-primary text-base border-primary shadow-sm"
                  : "bg-surface border-default text-secondary hover:text-primary"
              }`}
            >
              {chip.label}
            </button>
          ))}

          {isDomestic && (
            <button
              type="button"
              onClick={() => setIncludeIpos(!includeIpos)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                includeIpos
                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                  : "bg-surface border-default text-secondary"
              }`}
            >
              {includeIpos ? "IPOs Included" : "Trades Only"}
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/20 cursor-pointer shrink-0"
            >
              Reset
            </button>
          )}
        </div>

        {/* Expandable Advanced Filters Panel */}
        {mobileFiltersOpen && (
          <div className="rounded-2xl bg-surface border border-default p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 animate-in fade-in slide-in-from-top-1">
            <Select
              options={[
                { value: "ALL", label: `All ${isDomestic ? "Domestic" : "Global"} Accounts` },
                ...workspaceAccounts.map((a) => ({ value: a.id, label: a.label })),
              ]}
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
            />
            <Select
              options={[
                { value: "ALL", label: "All Strategies" },
                { value: "UNTAGGED", label: "No Strategy" },
                ...strategies.map((s) => ({
                  value: s.id,
                  label: s.name,
                })),
              ]}
              value={strategyFilter}
              onChange={(e) => setStrategyFilter(e.target.value)}
            />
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
            <Select
              options={[
                { value: "newest", label: "Newest First" },
                { value: "oldest", label: "Oldest First" },
                { value: "pnl_high", label: "Highest P&L" },
                { value: "pnl_low", label: "Lowest P&L" },
              ]}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
            />
          </div>
        )}
      </div>

      {/* Floating Bulk Action Dock */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-lg rounded-2xl bg-surface/95 backdrop-blur-md border border-blue-500/40 px-3.5 py-2.5 shadow-2xl flex items-center justify-between gap-2 animate-in fade-in slide-in-from-bottom-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-xl bg-blue-600 text-white text-xs font-mono font-bold flex items-center justify-center shrink-0">
              {selectedIds.length}
            </span>
            <span className="text-xs font-bold text-primary truncate">Selected</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setSelectedIds([]);
                setMobileSelectMode(false);
              }}
            >
              Clear
            </Button>
            {selectedIds.length >= 2 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={combining}
                onClick={handleCombineTrades}
              >
                {combining ? "..." : "Combine"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={bulkDeleting}
              onClick={handleBulkDeleteSelected}
              className="text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
            >
              {bulkDeleting ? "..." : "Delete"}
            </Button>
          </div>
        </div>
      )}

      {/* Mobile Card List (md:hidden) */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="rounded-2xl bg-surface border border-default p-4 space-y-3 animate-pulse">
                <div className="flex justify-between">
                  <div className="h-5 w-28 bg-elevated rounded" />
                  <div className="h-5 w-20 bg-elevated rounded" />
                </div>
                <div className="h-3 w-44 bg-elevated rounded" />
                <div className="h-3 w-full bg-elevated rounded" />
              </div>
            ))}
          </div>
        ) : paginatedTrades.length === 0 ? (
          <div className="rounded-2xl bg-surface border border-dashed border-default p-8 text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-base border border-default flex items-center justify-center mx-auto text-muted">
              <i className="las la-inbox text-xl" />
            </div>
            <div>
              <p className="text-sm font-semibold text-primary">No matching trades</p>
              <p className="text-xs text-secondary mt-0.5">
                {hasActiveFilters
                  ? "Try clearing or adjusting your active filters."
                  : `No trades logged in your ${isDomestic ? "Domestic" : "Global"} workspace yet.`}
              </p>
            </div>
            {hasActiveFilters ? (
              <Button type="button" variant="outline" size="sm" onClick={clearAllFilters}>
                Reset Filters
              </Button>
            ) : (
              <Link href="/dashboard/accounts">
                <Button type="button" variant="primary" size="sm">
                  Go to Accounts
                </Button>
              </Link>
            )}
          </div>
        ) : (
          paginatedTrades.map((trade) => {
            const netPnL = getTradeNet(trade);
            const account = accounts.find((a) => a.id === trade.account_id);
            const qty = (trade as any).units ?? trade.quantity ?? (trade as any).lots ?? trade.lot_size ?? 0;
            const isWin = netPnL >= 0;
            const isSelected = selectedIds.includes(trade.id);
            const sweepOpt = LIQUIDITY_SWEEP_OPTIONS.find((o) => o.value === trade.sweep_type);
            const strategyObj = strategies.find((s) => s.id === trade.strategy_id);

            const shotCount = Array.from(
              new Set(
                [
                  ...(trade.screenshot_urls || []),
                  ...(trade.screenshot_url ? [trade.screenshot_url] : []),
                  ...(trade.entry_chart_url ? [trade.entry_chart_url] : []),
                  ...(trade.exit_chart_url ? [trade.exit_chart_url] : []),
                ].filter(Boolean)
              )
            ).length;

            return (
              <div
                key={trade.id}
                onClick={() => {
                  if (mobileSelectMode) {
                    toggleSelectTrade(trade.id);
                  } else {
                    setInspectedCombinedTrade(trade);
                  }
                }}
                className={`rounded-2xl bg-surface border p-3.5 space-y-2.5 relative overflow-hidden transition-colors cursor-pointer ${
                  isSelected ? "border-blue-500/50 bg-blue-500/[0.04]" : "border-default hover:border-strong"
                }`}
              >
                <div className={`absolute top-0 left-0 w-1 h-full ${isWin ? "bg-emerald-500" : "bg-rose-500"}`} />
                <div className="flex items-start justify-between gap-2 pl-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {mobileSelectMode && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelectTrade(trade.id)}
                        className="mt-1 rounded border-default text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                        aria-label={`Select ${trade.symbol} trade`}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-base text-primary truncate">{trade.symbol}</span>
                        <Badge variant={trade.direction === "BUY" ? "info" : "danger"} size="sm">
                          {trade.direction}
                        </Badge>
                        {trade.combined_entries && trade.combined_entries.length > 1 && (
                          <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                            {trade.combined_entries.length}x
                          </span>
                        )}
                        {shotCount > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 inline-flex items-center gap-1">
                            <i className="las la-camera text-xs" />
                            {shotCount}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[11px] font-medium text-muted">
                          {account?.label || "Account"}
                        </span>
                        <span className="text-muted text-[10px]">·</span>
                        <span className="text-[11px] font-mono tabular-nums text-secondary">
                          {getTradeDuration(trade.open_time, trade.close_time)}
                        </span>
                      </div>
                      {(strategyObj || (sweepOpt && sweepOpt.value !== "NONE") || (trade.fib_zone && trade.fib_zone !== "NONE") || trade.breakeven_c2c?.moved) && (
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          {strategyObj && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                              {strategyObj.name}
                            </span>
                          )}
                          {sweepOpt && sweepOpt.value !== "NONE" && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                              {sweepOpt.shortLabel}
                            </span>
                          )}
                          {trade.fib_zone && trade.fib_zone !== "NONE" && (
                            <span className="text-[10px] font-mono tabular-nums font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                              Fib {trade.fib_zone}
                            </span>
                          )}
                          {trade.breakeven_c2c?.moved && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              C2C BE
                            </span>
                          )}
                        </div>
                      )}
                      <p className="text-[11px] font-mono tabular-nums text-secondary mt-1">
                        {formatTradeDate(trade.close_time || (trade as any).trade_date)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-base font-mono tabular-nums font-extrabold shrink-0 ${
                      isWin ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {netPnL >= 0 ? "+" : "-"}
                    {currencySymbol}
                    {Math.abs(netPnL).toLocaleString(isDomestic ? "en-IN" : "en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>

                <div className="pl-2 pt-2 border-t border-subtle space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-secondary">
                    <span>
                      {isDomestic ? "Qty" : "Lots"}:{" "}
                      <strong className="text-primary">
                        {isDomestic ? qty : Number(qty).toFixed(2)}
                      </strong>
                    </span>
                    <span className="truncate">
                      {isDomestic ? trade.open_price.toFixed(2) : trade.open_price.toFixed(5)} →{" "}
                      {isDomestic ? trade.close_price.toFixed(2) : trade.close_price.toFixed(5)}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 font-sans">
                    <Link
                      href={`/trade/${trade.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="py-2 px-2 rounded-xl bg-base border border-default text-secondary hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center gap-1.5 text-xs font-semibold"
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
                      className="py-2 px-2 rounded-xl bg-base border border-default text-secondary hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <i className="las la-share-alt text-sm" />
                      <span>Share</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingTradeId === trade.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteTrade(trade);
                      }}
                      className="py-2 px-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
                      title="Delete trade"
                    >
                      <i className={`las ${deletingTradeId === trade.id ? "la-spinner la-spin" : "la-trash"} text-sm`} />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop High-Density Table (hidden md:block) */}
      <Card className="hidden md:block overflow-hidden rounded-2xl border-default shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-elevated text-[11px] uppercase text-secondary font-bold tracking-wider border-b border-subtle">
              <tr>
                <th className="pl-4 pr-2 py-3.5 w-10">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="rounded border-default text-blue-600 focus:ring-blue-500 cursor-pointer"
                    aria-label="Select all visible trades"
                  />
                </th>
                <th className="px-4 py-3.5">Symbol &amp; Account</th>
                <th className="px-3 py-3.5">Side</th>
                <th className="px-4 py-3.5">Closed &amp; Duration</th>
                <th className="px-4 py-3.5 text-right">{isDomestic ? "Qty" : "Lots"}</th>
                <th className="px-4 py-3.5 text-right">Entry → Exit</th>
                <th className="px-4 py-3.5 text-right">Net P&amp;L</th>
                <th className="pl-3 pr-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {loading ? (
                [1, 2, 3, 4, 5, 6].map((i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="pl-4 pr-2 py-3.5"><div className="w-4 h-4 bg-elevated rounded" /></td>
                    <td className="px-4 py-3.5"><div className="h-4 w-28 bg-elevated rounded mb-1.5" /><div className="h-3 w-20 bg-elevated rounded" /></td>
                    <td className="px-3 py-3.5"><div className="h-5 w-14 bg-elevated rounded-full" /></td>
                    <td className="px-4 py-3.5"><div className="h-4 w-32 bg-elevated rounded mb-1.5" /><div className="h-3 w-20 bg-elevated rounded" /></td>
                    <td className="px-4 py-3.5"><div className="h-4 w-12 bg-elevated rounded ml-auto" /></td>
                    <td className="px-4 py-3.5"><div className="h-4 w-20 bg-elevated rounded ml-auto mb-1.5" /><div className="h-3 w-20 bg-elevated rounded ml-auto" /></td>
                    <td className="px-4 py-3.5"><div className="h-5 w-20 bg-elevated rounded ml-auto" /></td>
                    <td className="pl-3 pr-4 py-3.5"><div className="h-7 w-16 bg-elevated rounded ml-auto" /></td>
                  </tr>
                ))
              ) : paginatedTrades.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-14 text-center">
                    <div className="max-w-sm mx-auto space-y-3">
                      <div className="w-11 h-11 rounded-full bg-base border border-default flex items-center justify-center mx-auto text-muted">
                        <i className="las la-inbox text-2xl" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-primary">No trades found</p>
                        <p className="text-xs text-secondary mt-1">
                          {hasActiveFilters
                            ? "No executions match your current filters. Clear filters to view all trades."
                            : `No trades logged in your ${isDomestic ? "Domestic" : "Global"} workspace yet.`}
                        </p>
                      </div>
                      {hasActiveFilters ? (
                        <Button type="button" variant="outline" size="sm" onClick={clearAllFilters}>
                          Reset All Filters
                        </Button>
                      ) : (
                        <Link href="/dashboard/accounts" className="inline-block">
                          <Button type="button" variant="primary" size="sm">
                            Import or Add Trades
                          </Button>
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedTrades.map((trade) => {
                  const netPnL = getTradeNet(trade);
                  const account = accounts.find((a) => a.id === trade.account_id);
                  const qty = (trade as any).units ?? trade.quantity ?? (trade as any).lots ?? trade.lot_size ?? 0;
                  const isWin = netPnL >= 0;
                  const isSelected = selectedIds.includes(trade.id);
                  const isCombined = Boolean(trade.combined_entries && trade.combined_entries.length > 1);
                  const sweepOpt = LIQUIDITY_SWEEP_OPTIONS.find((o) => o.value === trade.sweep_type);
                  const strategyObj = strategies.find((s) => s.id === trade.strategy_id);

                  return (
                    <tr
                      key={trade.id}
                      onClick={() => setInspectedCombinedTrade(trade)}
                      className={`transition-colors group border-l-2 cursor-pointer ${
                        isWin ? "border-l-emerald-500/70" : "border-l-rose-500/70"
                      } ${isSelected ? "bg-blue-500/[0.04]" : "hover:bg-elevated/80"}`}
                    >
                      <td className="pl-4 pr-2 py-3 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelectTrade(trade.id)}
                          className="rounded border-default text-blue-600 focus:ring-blue-500 cursor-pointer"
                          aria-label={`Select ${trade.symbol} trade`}
                        />
                      </td>

                      <td className="px-4 py-3 min-w-[180px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-primary tracking-tight">{trade.symbol}</span>
                          {strategyObj && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                              {strategyObj.name}
                            </span>
                          )}
                          {isCombined && (
                            <span className="text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                              {trade.combined_entries!.length}x Tranches
                            </span>
                          )}
                          {sweepOpt && sweepOpt.value !== "NONE" && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                              {sweepOpt.shortLabel}
                            </span>
                          )}
                          {trade.fib_zone && trade.fib_zone !== "NONE" && (
                            <span className="text-[10px] font-mono tabular-nums font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                              {trade.fib_zone}
                            </span>
                          )}
                          {trade.breakeven_c2c?.moved && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              C2C BE
                            </span>
                          )}
                          {(() => {
                            const shotCount = Array.from(
                              new Set(
                                [
                                  ...(trade.screenshot_urls || []),
                                  ...(trade.screenshot_url ? [trade.screenshot_url] : []),
                                  ...(trade.entry_chart_url ? [trade.entry_chart_url] : []),
                                  ...(trade.exit_chart_url ? [trade.exit_chart_url] : []),
                                ].filter(Boolean)
                              )
                            ).length;
                            if (shotCount === 0) return null;
                            return (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 inline-flex items-center gap-1">
                                <i className="las la-camera text-xs" />
                                {shotCount}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              account?.account_type === "real" ? "bg-emerald-500" : "bg-blue-500"
                            }`}
                          />
                          <span className="text-[11px] text-muted font-medium truncate max-w-[180px]">
                            {account?.label || "Unknown Account"}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        <Badge variant={trade.direction === "BUY" ? "info" : "danger"} size="sm">
                          <i className={trade.direction === "BUY" ? "las la-arrow-up mr-1" : "las la-arrow-down mr-1"} />
                          {trade.direction}
                        </Badge>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="text-xs font-semibold text-primary">
                          {formatTradeDate(trade.close_time || (trade as any).trade_date)}
                        </div>
                        <div className="text-[11px] text-muted mt-0.5">
                          {getLocalJsDate(trade.open_time)
                            ? `${formatTradeDate(trade.open_time)} · ${getTradeDuration(trade.open_time, trade.close_time)}`
                            : getTradeDuration(trade.open_time, trade.close_time)}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap text-right font-mono tabular-nums text-primary font-semibold">
                        {isDomestic ? qty : Number(qty).toFixed(2)}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-xs text-primary font-semibold">
                          {isDomestic ? trade.open_price.toFixed(2) : trade.open_price.toFixed(5)}
                        </div>
                        <div className="text-[11px] text-muted mt-0.5">
                          → {isDomestic ? trade.close_price.toFixed(2) : trade.close_price.toFixed(5)}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap text-right font-mono tabular-nums">
                        <span
                          className={`text-sm font-extrabold tracking-tight block ${
                            isWin ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {netPnL >= 0 ? "+" : "-"}
                          {currencySymbol}
                          {Math.abs(netPnL).toLocaleString(isDomestic ? "en-IN" : "en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                        {(trade.commission || 0) > 0 && (
                          <span className="text-[10px] text-muted block mt-0.5">
                            Fee: {currencySymbol}{Number(trade.commission).toFixed(2)}
                          </span>
                        )}
                      </td>

                      <td className="pl-3 pr-4 py-3 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInspectedCombinedTrade(trade);
                            }}
                            className="w-8 h-8 rounded-lg bg-base border border-subtle hover:border-blue-500/40 text-secondary hover:text-blue-600 dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors cursor-pointer"
                            title={isCombined ? "Inspect tranches & telemetry" : "Inspect trade details"}
                          >
                            <i className={`las ${isCombined ? "la-layer-group" : "la-eye"} text-sm`} />
                          </button>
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
                          <button
                            type="button"
                            disabled={deletingTradeId === trade.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteTrade(trade);
                            }}
                            className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/25 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                            title="Delete trade"
                            aria-label="Delete trade"
                          >
                            <i className={`las ${deletingTradeId === trade.id ? "la-spinner la-spin" : "la-trash"} text-sm`} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Pagination Footer */}
      {!loading && filteredTrades.length > 0 && (
        <div className="rounded-xl bg-surface border border-default px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 text-secondary font-mono tabular-nums">
            <span>
              Showing{" "}
              <strong className="text-primary">
                {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredTrades.length)}
              </strong>{" "}
              of <strong className="text-primary">{filteredTrades.length}</strong>
            </span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              aria-label="Trades per page"
              className="bg-base border border-default rounded-lg px-2 py-1 text-xs font-sans text-primary outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
              <option value={9999}>All</option>
            </select>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </Button>
              <span className="px-2.5 font-mono tabular-nums text-secondary">
                Page <strong className="text-primary">{currentPage}</strong> / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}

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
        accountLabel={accounts.find((a) => a.id === inspectedCombinedTrade?.account_id)?.label}
        strategies={strategies}
        onClose={() => setInspectedCombinedTrade(null)}
        onShare={(t) => {
          setInspectedCombinedTrade(null);
          setShareTrade(t);
        }}
        onUpdated={(updatedTrade) => {
          setTrades((prev) =>
            prev.map((t) => (t.id === updatedTrade.id ? updatedTrade : t))
          );
          setInspectedCombinedTrade(updatedTrade);
        }}
        onDeleted={(deletedId) => {
          setTrades((prev) => prev.filter((t) => t.id !== deletedId));
          setInspectedCombinedTrade(null);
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
