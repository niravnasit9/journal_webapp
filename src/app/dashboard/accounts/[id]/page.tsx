"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { db } from "@/lib/firebase/config";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import AddTradeModal from "@/components/AddTradeModal";
import EditTradeModal from "@/components/EditTradeModal";
import ImportTradesModal from "@/components/ImportTradesModal";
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
          const pList: any[] = pSnap.docs.map(d => ({ ...d.data(), id: d.id }));

          // Inject IPO Trades as Mock Executions
          const ipoTrades = tList.filter(t => (t as any).domestic_segment === "IPO");
          ipoTrades.forEach(ipo => {
            // Sell execution
            pList.push({
              id: `exec-sell-${ipo.id}`,
              account_id: ipo.account_id,
              time: ipo.close_time,
              symbol: ipo.symbol,
              direction: "SELL",
              price: ipo.close_price,
              quantity: (ipo as any).quantity ?? (ipo as any).units ?? 0,
              domestic_segment: "IPO",
              order_id: `ipo-sell-${ipo.id}`
            });
            // Buy execution
            if (ipo.open_time) {
              pList.push({
                id: `exec-buy-${ipo.id}`,
                account_id: ipo.account_id,
                time: ipo.open_time,
                symbol: ipo.symbol,
                direction: "BUY",
                price: ipo.open_price,
                quantity: (ipo as any).quantity ?? (ipo as any).units ?? 0,
                domestic_segment: "IPO",
                order_id: `ipo-buy-${ipo.id}`
              });
            }
          });

          pList.sort((a: any, b: any) => new Date(b.time).getTime() - new Date(a.time).getTime());
          setRawExecutions(pList);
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
