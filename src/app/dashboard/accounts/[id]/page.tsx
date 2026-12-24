"use client";

import { useState, useEffect, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/firebase/config";
import { doc, getDoc, collection, query, where, getDocs, onSnapshot } from "firebase/firestore";
import { useDemo } from "@/lib/demoContext";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { Button } from "@/components/ui/Button";
import AddTradeModal from "@/components/AddTradeModal";
import EditTradeModal from "@/components/EditTradeModal";
import ImportTradesModal from "@/components/ImportTradesModal";
import ConnectMt5Modal from "@/components/ConnectMt5Modal";
import EditAccountModal from "@/components/EditAccountModal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import toast from "react-hot-toast";

import { deleteManualTradeClient } from "@/lib/tradeClientActions";
import DeleteTradesModal from "@/components/DeleteTradesModal";

import AccountOverview from "@/components/dashboard/AccountOverview";
import TradingHistory from "@/components/dashboard/TradingHistory";
import TradingOverview from "@/components/dashboard/TradingOverview";
import TradingPsychology from "@/components/dashboard/TradingPsychology";
import PositionsTable from "@/components/dashboard/PositionsTable";
import TimeBasedMetrics from "@/components/dashboard/TimeBasedMetrics";
import TradingCalendar from "@/components/dashboard/TradingCalendar";
import { useUiStore } from "@/store/useUiStore";

type TabId = "overview" | "performance" | "positions" | "history" | "calendar";

const WORKSPACE_TABS: { id: TabId; label: string; iconPath: string }[] = [
  {
    id: "overview",
    label: "Overview",
    iconPath: "M3 13h4v8H3v-8zm7-5h4v13h-4V8zm7-5h4v18h-4V3z",
  },
  {
    id: "performance",
    label: "Performance",
    iconPath: "M12 2a10 10 0 1010 10H12V2zm1 0v9h9A9.009 9.009 0 0013 2z",
  },
  {
    id: "positions",
    label: "Daily Positions",
    iconPath: "M4 6h16M4 12h16M4 18h10",
  },
  {
    id: "history",
    label: "History",
    iconPath: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
  },
  {
    id: "calendar",
    label: "Calendar",
    iconPath: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
  },
];

export default function AccountDetailView() {
  const { id } = useParams();
  const accountId = id as string;
  const router = useRouter();
  const { isDemoMode } = useDemo();
  const { setWorkspace } = useUiStore();

  const [account, setAccount] = useState<AccountDoc | null>(null);
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [rawExecutions, setRawExecutions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isMt5ModalOpen, setIsMt5ModalOpen] = useState(false);
  const [isDeleteAccountOpen, setIsDeleteAccountOpen] = useState(false);
  const [isEditAccountOpen, setIsEditAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedEditTrade, setSelectedEditTrade] = useState<TradeDoc | null>(null);

  const handleDeleteTrade = async (tradeId: string) => {
    if (!window.confirm("Are you sure you want to delete this trade? This cannot be undone.")) return;

    if (isDemoMode) {
      setTrades(trades.filter((t) => t.id !== tradeId));
      toast.success("Trade deleted (Demo)");
      return;
    }

    try {
      setLoading(true);
      const res = await deleteManualTradeClient(tradeId, accountId);
      if (res.success) {
        toast.success("Trade deleted successfully");
        await fetchData();
      } else {
        toast.error("Failed to delete trade: " + res.error);
        setLoading(false);
      }
    } catch {
      toast.error("Failed to delete trade");
      setLoading(false);
    }
  };

  const handleDemoDeleteAll = () => {
    if (!window.confirm("Clear all demo trades?")) return;
    setTrades([]);
    setRawExecutions([]);
    toast.success("All trades cleared (Demo)");
  };

  const buildMergedExecutions = (tList: TradeDoc[], baseRaw: any[]) => {
    const pList = [...baseRaw];
    const existingKeys = new Set(
      pList.map((e: any) => `${e.symbol}_${e.time}_${e.direction}`)
    );
    tList.forEach((t) => {
      const qty = (t as any).quantity ?? t.lot_size ?? 0;
      const openDir = t.direction || "BUY";
      const closeDir = openDir === "BUY" ? "SELL" : "BUY";
      const isIpo = (t as any).domestic_segment === "IPO";

      if (t.open_time) {
        const openKey = `${t.symbol}_${t.open_time}_${openDir}`;
        if (!existingKeys.has(openKey)) {
          pList.push({
            id: `exec-open-${t.id}`,
            account_id: t.account_id,
            time: t.open_time,
            symbol: t.symbol,
            direction: openDir,
            price: t.open_price,
            quantity: qty,
            domestic_segment: (t as any).domestic_segment,
            strike_price: (t as any).strike_price,
            option_type: (t as any).option_type,
            order_id: isIpo ? `ipo-buy-${t.id}` : `trade-open-${t.id}`,
          });
        }
      }

      if (t.close_time) {
        const closeKey = `${t.symbol}_${t.close_time}_${closeDir}`;
        if (!existingKeys.has(closeKey)) {
          pList.push({
            id: `exec-close-${t.id}`,
            account_id: t.account_id,
            time: t.close_time,
            symbol: t.symbol,
            direction: closeDir,
            price: t.close_price,
            quantity: qty,
            domestic_segment: (t as any).domestic_segment,
            strike_price: (t as any).strike_price,
            option_type: (t as any).option_type,
            order_id: isIpo ? `ipo-sell-${t.id}` : `trade-close-${t.id}`,
          });
        }
      }
    });
    pList.sort((a: any, b: any) => new Date(b.time).getTime() - new Date(a.time).getTime());
    return pList;
  };

  const fetchData = async () => {
    if (!accountId) return;
    try {
      setLoading(true);
      if (isDemoMode) {
        const demoAcc = DEMO_ACCOUNTS.find((a) => a.id === accountId);
        if (demoAcc) {
          setAccount(demoAcc);
          const demoTrades = generateTradesForAccount(accountId, 0, 30, 0.55, 1.0);
          demoTrades.sort(
            (a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime()
          );
          setTrades(demoTrades);
          setRawExecutions(buildMergedExecutions(demoTrades, []));
        }
        setLoading(false);
        return;
      }

      const accDoc = await getDoc(doc(db, "accounts", accountId));
      if (!accDoc.exists()) {
        setAccount(null);
        setLoading(false);
        return;
      }

      const accData = { id: accDoc.id, ...accDoc.data() } as AccountDoc;
      setAccount(accData);
      if (accData.market_type === "DOMESTIC" || accData.currency === "INR") {
        setWorkspace("DOMESTIC");
      } else {
        setWorkspace("GLOBAL");
      }

      const tSnap = await getDocs(
        query(collection(db, "trades"), where("account_id", "==", accountId))
      );
      const tList = tSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TradeDoc));
      tList.sort(
        (a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime()
      );
      setTrades(tList);

      const rSnap = await getDocs(
        query(collection(db, "raw_executions"), where("account_id", "==", accountId))
      );
      const rList = rSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setRawExecutions(buildMergedExecutions(tList, rList));
    } catch (error) {
      console.error("Error fetching account details:", error);
      toast.error("Failed to load account details");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [accountId, isDemoMode]);

  useEffect(() => {
    if (!accountId || isDemoMode) return;
    let latestTrades: TradeDoc[] = [];
    let latestRaw: any[] = [];

    const unsubTrades = onSnapshot(
      query(collection(db, "trades"), where("account_id", "==", accountId)),
      (snapshot) => {
        latestTrades = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as TradeDoc));
        latestTrades.sort(
          (a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime()
        );
        setTrades(latestTrades);
        setRawExecutions(buildMergedExecutions(latestTrades, latestRaw));
      },
      (error) => console.error("Realtime trades listener error:", error)
    );

    const unsubExec = onSnapshot(
      query(collection(db, "raw_executions"), where("account_id", "==", accountId)),
      (snapshot) => {
        latestRaw = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setRawExecutions(buildMergedExecutions(latestTrades, latestRaw));
      },
      (error) => console.error("Realtime executions listener error:", error)
    );

    return () => {
      unsubTrades();
      unsubExec();
    };
  }, [accountId, isDemoMode]);

  const isDomestic = account?.market_type === "DOMESTIC" || account?.currency === "INR";
  const currencySymbol = isDomestic ? "₹" : "$";

  const snapshotStats = useMemo(() => {
    if (!account) {
      return { equity: 0, netPnl: 0, returnPct: 0, winRate: 0, wins: 0, losses: 0, pf: 0 };
    }
    let netPnl = 0;
    let wins = 0;
    let losses = 0;
    let grossWin = 0;
    let grossLoss = 0;

    trades.forEach((t) => {
      const pnl = isDomestic
        ? (t as any).net_pnl ?? t.profit_loss ?? 0
        : (t.profit_loss || 0) - (t.commission || 0);
      netPnl += pnl;
      if (pnl > 0) {
        wins++;
        grossWin += pnl;
      } else if (pnl < 0) {
        losses++;
        grossLoss += Math.abs(pnl);
      }
    });

    const equity = (account.initial_balance || 0) + netPnl;
    const returnPct =
      account.initial_balance > 0 ? (netPnl / account.initial_balance) * 100 : 0;
    const total = wins + losses;
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const pf = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0;

    return { equity, netPnl, returnPct, winRate, wins, losses, pf };
  }, [account, trades, isDomestic]);

  const formatMoney = (val: number) =>
    `${currencySymbol}${Math.abs(val).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <LoadingSpinner className="w-12 h-12 border-[4px]" />
        <p className="text-secondary text-sm font-semibold mt-4">Loading account workspace...</p>
      </div>
    );
  }

  if (!account) {
    return (
      <div className="max-w-lg mx-auto text-center py-20 space-y-4">
        <div className="w-16 h-16 bg-surface border border-default rounded-2xl flex items-center justify-center mx-auto text-muted">
          <i className="las la-exclamation-circle text-3xl" />
        </div>
        <h2 className="text-xl font-bold text-primary">Account Not Found</h2>
        <p className="text-sm text-secondary">
          This account may have been deleted or is unavailable.
        </p>
        <Button variant="primary" onClick={() => router.push("/dashboard/accounts")}>
          Back to Accounts
        </Button>
      </div>
    );
  }

  const renderActiveTab = () => {
    switch (activeTab) {
      case "overview":
        return (
          <div className="space-y-6">
            <AccountOverview account={account} trades={trades} />
            <TradingPsychology trades={trades} />
          </div>
        );
      case "performance":
        return <TradingOverview trades={trades} />;
      case "positions":
        return (
          <PositionsTable
            positions={trades}
            onTradesCombined={(updatedPrimary, deletedIds) => {
              const delSet = new Set(deletedIds);
              const nextTrades = trades
                .filter((t) => !delSet.has(t.id))
                .map((t) => (t.id === updatedPrimary.id ? updatedPrimary : t));
              setTrades(nextTrades);
              setRawExecutions(buildMergedExecutions(nextTrades, []));
            }}
            onTradeUpdated={(updatedTrade) => {
              const nextTrades = trades.map((t) =>
                t.id === updatedTrade.id ? updatedTrade : t
              );
              setTrades(nextTrades);
              setRawExecutions(buildMergedExecutions(nextTrades, []));
            }}
            onTradeDeleted={(deletedId) => {
              const nextTrades = trades.filter((t) => t.id !== deletedId);
              setTrades(nextTrades);
              setRawExecutions(buildMergedExecutions(nextTrades, []));
            }}
            onTradesUncombined={(restoredTrades, originalCombinedId) => {
              const nextTrades = [
                ...trades.filter((t) => t.id !== originalCombinedId),
                ...restoredTrades,
              ].sort(
                (a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime()
              );
              setTrades(nextTrades);
              setRawExecutions(buildMergedExecutions(nextTrades, []));
            }}
          />
        );
      case "history":
        return (
          <TradingHistory
            executions={rawExecutions}
            onEditTrade={(t) => {
              setSelectedEditTrade(t);
              setIsEditModalOpen(true);
            }}
            onDeleteTrade={handleDeleteTrade}
          />
        );
      case "calendar":
        return (
          <div className="space-y-6">
            <TimeBasedMetrics trades={trades} isDomestic={isDomestic} />
            <TradingCalendar trades={trades} isDomestic={isDomestic} />
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="w-full min-w-0 max-w-7xl mx-auto space-y-4 sm:space-y-6 animate-in fade-in font-sans pb-8 overflow-x-hidden">
      {/* Top Breadcrumb + Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/dashboard/accounts"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-default text-xs font-semibold text-secondary hover:text-primary hover:bg-elevated transition-colors shrink-0"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
            Accounts
          </Link>
          <span className="text-xs text-muted shrink-0">/</span>
          <span className="text-xs font-semibold text-primary truncate min-w-0">
            {account.label}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
          {account.market_type !== "DOMESTIC" && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsMt5ModalOpen(true)}
              className="gap-1.5 w-full sm:w-auto justify-center"
            >
              <svg className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              Connect MT5
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsImportModalOpen(true)}
            className="gap-1.5 w-full sm:w-auto justify-center"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            Import
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsAddModalOpen(true)}
            className="gap-1.5 col-span-2 sm:col-span-1 w-full sm:w-auto justify-center"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Log Trade
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={isDemoMode ? handleDemoDeleteAll : () => setIsDeleteModalOpen(true)}
            className="gap-1.5 w-full sm:w-auto justify-center text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
            Clear Trades
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsEditAccountOpen(true)}
            className="gap-1.5 w-full sm:w-auto justify-center"
            title="Edit Account & Starting Balance"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Edit Balance
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsDeleteAccountOpen(true)}
            className="gap-1.5 w-full sm:w-auto justify-center text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
            title="Delete Account"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
            Delete
          </Button>
        </div>
      </div>

      {/* Cockpit Hero Card */}
      <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
        <div className={`h-1 w-full ${isDomestic ? "bg-emerald-600" : "bg-blue-600"}`} />
        <div className="p-4 sm:p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4 sm:gap-6">
          {/* Account Identity */}
          <div className="flex items-start gap-3 sm:gap-4 min-w-0">
            <div
              className={`w-10 h-10 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center shrink-0 ${
                isDomestic
                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                  : "bg-blue-500/10 border-blue-500/20 text-blue-600 dark:text-blue-400"
              }`}
            >
              <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
            </div>
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-2xl font-extrabold text-primary tracking-tight break-words">
                  {account.label}
                </h1>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Active
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-secondary">
                <span className="font-medium text-primary">{account.broker || "Personal"}</span>
                {account.mt5_login && (
                  <>
                    <span className="text-muted">·</span>
                    <span className="font-mono">MT5 #{account.mt5_login}</span>
                  </>
                )}
                <span className="text-muted">·</span>
                <span className="px-2 py-0.5 rounded bg-elevated border border-subtle font-semibold text-primary">
                  {account.currency}
                </span>
                <span className="px-2 py-0.5 rounded bg-elevated border border-subtle capitalize">
                  {account.account_type}
                </span>
              </div>
            </div>
          </div>

          {/* 4 Live Snapshot Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 xl:min-w-[520px]">
            <div className="rounded-xl bg-base border border-subtle p-3 sm:p-3.5 min-w-0">
              <span className="text-[10px] font-bold text-muted uppercase tracking-wider block truncate">
                Current Equity
              </span>
              <span className="text-sm sm:text-lg font-extrabold font-mono text-primary mt-1 block truncate">
                {formatMoney(snapshotStats.equity)}
              </span>
              <span
                className={`text-[11px] font-mono font-semibold block truncate ${
                  snapshotStats.returnPct >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {snapshotStats.returnPct >= 0 ? "+" : ""}
                {snapshotStats.returnPct.toFixed(2)}%
              </span>
            </div>

            <div className="rounded-xl bg-base border border-subtle p-3 sm:p-3.5 min-w-0">
              <span className="text-[10px] font-bold text-muted uppercase tracking-wider block truncate">
                Net P&amp;L
              </span>
              <span
                className={`text-sm sm:text-lg font-extrabold font-mono mt-1 block truncate ${
                  snapshotStats.netPnl >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {snapshotStats.netPnl >= 0 ? "+" : "-"}
                {formatMoney(snapshotStats.netPnl)}
              </span>
              <span className="text-[11px] text-muted block truncate">
                Start {formatMoney(account.initial_balance || 0)}
              </span>
            </div>

            <div className="rounded-xl bg-base border border-subtle p-3 sm:p-3.5 min-w-0">
              <span className="text-[10px] font-bold text-muted uppercase tracking-wider block truncate">
                Win Rate
              </span>
              <span className="text-sm sm:text-lg font-extrabold font-mono text-blue-600 dark:text-blue-400 mt-1 block truncate">
                {snapshotStats.winRate.toFixed(1)}%
              </span>
              <span className="text-[11px] font-mono text-muted block truncate">
                {snapshotStats.wins}W / {snapshotStats.losses}L
              </span>
            </div>

            <div className="rounded-xl bg-base border border-subtle p-3 sm:p-3.5 min-w-0">
              <span className="text-[10px] font-bold text-muted uppercase tracking-wider block truncate">
                Trades / PF
              </span>
              <span className="text-sm sm:text-lg font-extrabold font-mono text-primary mt-1 block truncate">
                {trades.length}
              </span>
              <span className="text-[11px] font-mono text-secondary block truncate">
                PF {snapshotStats.pf === Infinity ? "∞" : snapshotStats.pf.toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Modern Segmented Pill Navigation */}
      <div className="bg-surface border border-default rounded-2xl p-1.5 flex overflow-x-auto no-scrollbar gap-1.5 max-w-full">
        {WORKSPACE_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 sm:flex-1 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                isActive
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-secondary hover:text-primary hover:bg-elevated"
              }`}
            >
              <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d={tab.iconPath} />
              </svg>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      <div className="min-w-0 w-full">{renderActiveTab()}</div>

      {/* Modals */}
      <ImportTradesModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        accountId={account.id}
        onSuccess={fetchData}
      />

      <ConnectMt5Modal
        isOpen={isMt5ModalOpen}
        onClose={() => setIsMt5ModalOpen(false)}
        account={account}
        onConnected={fetchData}
      />

      <ConfirmModal
        isOpen={isDeleteAccountOpen}
        title="Delete Account"
        message={`Are you sure you want to permanently delete "${account.label}" and all of its trades? This action cannot be undone.`}
        confirmText="Delete Account"
        isDanger={true}
        isLoading={deletingAccount}
        onCancel={() => !deletingAccount && setIsDeleteAccountOpen(false)}
        onConfirm={async () => {
          if (isDemoMode) {
            toast.success("Demo account deleted");
            router.push("/dashboard/accounts");
            return;
          }
          setDeletingAccount(true);
          try {
            const { deleteAccountClient } = await import("@/lib/firebase/clientAccountActions");
            const res = await deleteAccountClient(account.id);
            if (res.success) {
              toast.success("Account deleted");
              router.push("/dashboard/accounts");
            } else {
              toast.error(res.error || "Failed to delete account");
              setDeletingAccount(false);
            }
          } catch {
            toast.error("Failed to delete account");
            setDeletingAccount(false);
          }
        }}
      />

      <DeleteTradesModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        accountId={account.id}
        trades={trades}
        onSuccess={fetchData}
      />

      <AddTradeModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        accountId={account.id}
        accountCurrency={account.currency}
        onAdded={fetchData}
      />

      <EditAccountModal
        isOpen={isEditAccountOpen}
        onClose={() => setIsEditAccountOpen(false)}
        account={account}
        onUpdated={fetchData}
      />

      {selectedEditTrade && (
        <EditTradeModal
          accountId={account.id}
          accountCurrency={account.currency}
          isOpen={isEditModalOpen}
          onClose={() => {
            setIsEditModalOpen(false);
            setSelectedEditTrade(null);
          }}
          trade={selectedEditTrade}
          onUpdated={() => {
            setIsEditModalOpen(false);
            setSelectedEditTrade(null);
            fetchData();
          }}
        />
      )}
    </div>
  );
}
