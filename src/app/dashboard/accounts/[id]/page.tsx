"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { db } from "@/lib/firebase/config";
import { doc, getDoc, collection, query, where, getDocs, onSnapshot } from "firebase/firestore";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import AddTradeModal from "@/components/AddTradeModal";
import EditTradeModal from "@/components/EditTradeModal";
import ImportTradesModal from "@/components/ImportTradesModal";
import ConnectMt5Modal from "@/components/ConnectMt5Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import toast from "react-hot-toast";

import { deleteManualTradeAction } from "@/app/actions/tradeActions";
import DeleteTradesModal from "@/components/DeleteTradesModal";

// Dashboard Components
import AccountOverview from "@/components/dashboard/AccountOverview";
import TradingHistory from "@/components/dashboard/TradingHistory";
import TradingOverview from "@/components/dashboard/TradingOverview";
import TradingPsychology from "@/components/dashboard/TradingPsychology";
import PositionsTable from "@/components/dashboard/PositionsTable";
import TimeBasedMetrics from "@/components/dashboard/TimeBasedMetrics";
import TradingCalendar from "@/components/dashboard/TradingCalendar";
import { useUiStore } from "@/store/useUiStore";

type TabType = "Account Overview" | "Trading Overview" | "Daily Positions" | "Trading History" | "Calendar";

export default function AccountDetailView() {
  const { id } = useParams();
  const accountId = id as string;
  const router = useRouter();
  const { isDemoMode } = useDemo();
  const { setWorkspace } = useUiStore();
  
  const [account, setAccount] = useState<AccountDoc | null>(null);
  const [trades, setTrades] = useState<TradeDoc[]>([]); // Grouped positions powering charts
  const [rawExecutions, setRawExecutions] = useState<any[]>([]); // Raw ledger for history
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>("Account Overview");
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isMt5ModalOpen, setIsMt5ModalOpen] = useState(false);
  const [isDeleteAccountOpen, setIsDeleteAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedEditTrade, setSelectedEditTrade] = useState<TradeDoc | null>(null);

  const handleDeleteTrade = async (tradeId: string) => {
    if (!window.confirm("Are you sure you want to delete this trade? This cannot be undone.")) return;
    
    if (isDemoMode) {
      setTrades(trades.filter(t => t.id !== tradeId));
      toast.success("Trade deleted (Demo)");
      return;
    }

    try {
      setLoading(true);
      const res = await deleteManualTradeAction(tradeId, accountId);
      if (res.success) {
        toast.success("Trade deleted successfully");
        await fetchData(); // refresh data
      } else {
        toast.error("Failed to delete trade: " + res.error);
        setLoading(false);
      }
    } catch (e: any) {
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
    tList.forEach(t => {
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
            order_id: isIpo ? `ipo-buy-${t.id}` : `trade-open-${t.id}`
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
            order_id: isIpo ? `ipo-sell-${t.id}` : `trade-close-${t.id}`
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
        const demoAcc = DEMO_ACCOUNTS.find(a => a.id === accountId);
        if (demoAcc) {
          setAccount(demoAcc);
          const demoTrades = generateTradesForAccount(accountId, 0, 30, 0.55, 1.0);
          demoTrades.sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime());
          setTrades(demoTrades);
          setRawExecutions([]); 
        } else {
          toast.error("Demo account not found");
          router.push("/dashboard/accounts");
        }
      } else {
        const docRef = doc(db, "accounts", accountId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const accData = docSnap.data() as AccountDoc;
          setAccount(accData);
          setWorkspace(accData.market_type || "GLOBAL");
          
          const q = query(collection(db, "trades"), where("account_id", "==", accountId));
          const tSnap = await getDocs(q);
          const tList = tSnap.docs.map(d => ({ ...d.data(), id: d.id } as TradeDoc));
          tList.sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime());
          setTrades(tList);

          const pq = query(collection(db, "raw_executions"), where("account_id", "==", accountId));
          const pSnap = await getDocs(pq);
          const baseRaw: any[] = pSnap.docs.map(d => ({ ...d.data(), id: d.id }));
          setRawExecutions(buildMergedExecutions(tList, baseRaw));
        } else {
          toast.error("Account not found");
          router.push("/dashboard/accounts");
        }
      }
    } catch (e) {
      console.error(e);
      toast.error("Failed to load account");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    if (isDemoMode || !accountId) return;

    let cachedRaw: any[] = [];
    const pq = query(collection(db, "raw_executions"), where("account_id", "==", accountId));
    const unsubRaw = onSnapshot(pq, (snap) => {
      cachedRaw = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    });

    const unsubAcc = onSnapshot(doc(db, "accounts", accountId), (snap) => {
      if (snap.exists()) {
        setAccount({ ...(snap.data() as AccountDoc), id: snap.id });
      }
    });

    const tq = query(collection(db, "trades"), where("account_id", "==", accountId));
    const unsubTrades = onSnapshot(tq, (snap) => {
      const tList = snap.docs.map(d => ({ ...d.data(), id: d.id } as TradeDoc));
      tList.sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime());
      setTrades(tList);
      setRawExecutions(buildMergedExecutions(tList, cachedRaw));
    });

    return () => {
      unsubRaw();
      unsubAcc();
      unsubTrades();
    };
  }, [accountId, isDemoMode]);

  if (loading) {
    return <div className="p-8 flex items-center justify-center min-h-[50vh]"><LoadingSpinner className="w-10 h-10 border-blue-500" /></div>;
  }
  if (!account) {
    return <div className="text-rose-500 p-8 font-bold text-center">Account not found or access denied</div>;
  }

  const renderActiveTab = () => {
    switch (activeTab) {
      case "Account Overview":
        return <AccountOverview account={account} trades={trades} />;
      case "Trading Overview":
        return <TradingOverview trades={trades} />;
      case "Daily Positions":
        return <PositionsTable positions={trades} />;
      case "Trading History":
        return <TradingHistory executions={rawExecutions} onEditTrade={(t) => { setSelectedEditTrade(t); setIsEditModalOpen(true); }} onDeleteTrade={handleDeleteTrade} />;
      case "Calendar":
        return (
          <div className="space-y-6">
            <TimeBasedMetrics trades={trades} isDomestic={account.market_type === "DOMESTIC" || account.currency === "INR"} />
            <TradingCalendar trades={trades} isDomestic={account.market_type === "DOMESTIC" || account.currency === "INR"} />
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in font-sans">
      
      {/* Header Shell */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl sm:text-3xl font-bold text-primary tracking-tight">{account.label}</h1>
          </div>
          <p className="text-sm text-secondary">
            {account.broker} • {account.account_type}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3 w-full md:w-auto">
          {account.market_type !== "DOMESTIC" && (
            <button
              onClick={() => setIsMt5ModalOpen(true)}
              className="px-4 py-2.5 sm:py-2 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/30 rounded-lg font-bold transition-colors flex items-center justify-center gap-2 text-sm"
            >
              <i className="las la-plug text-lg"></i>
              Connect MT5
            </button>
          )}
          <button 
            onClick={isDemoMode ? handleDemoDeleteAll : () => setIsDeleteModalOpen(true)}
            className="px-4 py-2.5 sm:py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 rounded-lg font-bold transition-colors flex items-center justify-center gap-2 text-sm"
          >
            <i className="las la-calendar-times text-lg"></i>
            Delete Trades
          </button>
          <button 
            onClick={() => setIsImportModalOpen(true)}
            className="px-4 py-2.5 sm:py-2 bg-elevated hover:bg-slate-100 dark:hover:bg-white/5 border border-default rounded-lg font-bold text-primary transition-colors flex items-center justify-center gap-2 text-sm"
          >
            <i className="las la-file-import text-lg"></i>
            Import Trades
          </button>
          <button 
            onClick={() => setIsAddModalOpen(true)}
            className="btn-primary flex items-center justify-center gap-2 py-2.5 sm:py-2 text-sm"
          >
            <i className="las la-plus text-lg"></i>
            Log Trade
          </button>
          <button
            onClick={() => setIsDeleteAccountOpen(true)}
            className="px-3 py-2.5 sm:py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 rounded-lg font-bold transition-colors flex items-center justify-center gap-1.5 text-sm"
            title="Delete Account"
          >
            <i className="las la-trash-alt text-lg"></i>
            <span className="sm:hidden">Delete Account</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex overflow-x-auto no-scrollbar border-b border-default">
        {(["Account Overview", "Trading Overview", "Daily Positions", "Trading History", "Calendar"] as TabType[]).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3 md:px-6 py-3 md:py-4 text-[10px] md:text-sm font-bold uppercase tracking-widest whitespace-nowrap transition-colors border-b-2 ${
              activeTab === tab
                ? "border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-500/5"
                : "border-transparent text-muted hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Active Tab Content Router */}
      <div className="pt-4">
        {renderActiveTab()}
      </div>

      {/* Modals */}
      <ImportTradesModal 
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        accountId={account!.id}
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
            const { deleteAccountAction } = await import("@/app/actions/accountActions");
            const res = await deleteAccountAction(account.id);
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
        accountId={account!.id}
        trades={trades}
        onSuccess={fetchData}
      />

      <AddTradeModal 
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        accountId={account!.id}
        accountCurrency={account!.currency}
        onAdded={fetchData}
      />

      {selectedEditTrade && (
        <EditTradeModal 
          accountId={account!.id}
          accountCurrency={account!.currency}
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
