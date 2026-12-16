"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { TradeDoc, AccountDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import CustomSelect from "@/components/ui/CustomSelect";
import { Input } from "@/components/ui/Input";
import toast from "react-hot-toast";
import { DEMO_ACCOUNTS, DEMO_TRADES } from "@/lib/adminDemoData";
import { useUiStore } from "@/store/useUiStore";

import { useDemo } from "@/lib/demoContext";
import WeeklyScorecard from "@/components/dashboard/WeeklyScorecard";

export default function ReportsPage() {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();
  const [accounts, setAccounts] = useState<AccountDoc[]>([]);
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"scorecard" | "export">("scorecard");

  // Filters
  const [selectedAccountId, setSelectedAccountId] = useState("ALL");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [includeIpos, setIncludeIpos] = useState(true);
  
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";
  const currencySymbol = isDomestic ? "₹" : "$";
  
  useEffect(() => {
    if (user) fetchData();
  }, [user, role, isDemoMode, isDomestic]);

  const fetchData = async () => {
    if (!user) return;
    try {
      setLoading(true);

      if (role === "admin") {
        setAccounts(DEMO_ACCOUNTS);
        setTrades(DEMO_TRADES);
        setLoading(false);
        return;
      }

      const accQuery = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
      const accSnap = await getDocs(accQuery);
      const accDocs = accSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as AccountDoc));
      const workspaceAccounts = accDocs.filter(a => 
        (isDomestic && a.market_type === "DOMESTIC") || 
        (!isDomestic && a.market_type !== "DOMESTIC")
      );
      setAccounts(workspaceAccounts);
      
      let allTrades: TradeDoc[] = [];
      for (const acc of workspaceAccounts) {
        const tQuery = query(collection(db, "trades"), where("account_id", "==", acc.id));
        const tSnap = await getDocs(tQuery);
        const tDocs = tSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as TradeDoc));
        allTrades = [...allTrades, ...tDocs];
      }
      allTrades.sort((a, b) => new Date(a.close_time).getTime() - new Date(b.close_time).getTime());
      setTrades(allTrades);
    } catch (error) {
      console.error("Error fetching data:", error);
    } finally {
      setLoading(false);
    }
  };

  const filteredTrades = trades.filter(t => {
    let match = true;
    if (selectedAccountId !== "ALL" && t.account_id !== selectedAccountId) match = false;
    
    if (startDate) {
      const s = new Date(startDate).getTime();
      const tTime = new Date(t.close_time).getTime();
      if (tTime < s) match = false;
    }
    
    if (endDate) {
      const e = new Date(endDate).getTime();
      // add 24 hours to end date to include trades on that day
      const endOfDay = e + (24 * 60 * 60 * 1000) - 1;
      const tTime = new Date(t.close_time).getTime();
      if (tTime > endOfDay) match = false;
    }
    
    // Check IPO filter for domestic accounts
    if (isDomestic && !includeIpos) {
      if ((t as any).domestic_segment === "IPO") {
        match = false;
      }
    }
    
    return match;
  });

  const handleExportCSV = () => {
    if (filteredTrades.length === 0) {
      toast.error("No data to export");
      return;
    }

    try {
      const headers = [
        "Trade ID", "Account ID", "Symbol", "Direction", "Lot Size", 
        "Open Price", "Close Price", "Open Time", "Close Time", 
        "Pips", "Profit/Loss", "Commission", "Strategy"
      ];
      
      const rows = filteredTrades.map(t => [
        t.id, t.account_id, t.symbol, t.direction, t.lot_size,
        t.open_price, t.close_price, new Date(t.open_time).toISOString(), new Date(t.close_time).toISOString(),
        t.pips, t.profit_loss, t.commission || 0, t.strategy_id || "N/A"
      ]);
      
      const csvContent = [
        headers.join(","),
        ...rows.map(e => e.join(","))
      ].join("\n");
      
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `trading_report_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success("Report downloaded successfully");
    } catch (e: any) {
      toast.error("Export failed: " + e.message);
    }
  };

  if (loading) {
    return (
      <div className="w-full min-w-0 space-y-5 max-w-7xl mx-auto animate-pulse">
        <div className="h-14 w-80 rounded-xl bg-surface border border-default" />
        <div className="h-96 rounded-2xl bg-surface border border-default" />
      </div>
    );
  }

  const totalTrades = filteredTrades.length;
  const netPnL = filteredTrades.reduce((sum, t) => sum + (t.profit_loss - (t.commission || 0)), 0);
  const winRate = totalTrades > 0 ? (filteredTrades.filter(t => (t.profit_loss - (t.commission||0)) > 0).length / totalTrades) * 100 : 0;

  return (
    <div className="w-full min-w-0 space-y-6 max-w-7xl mx-auto font-sans">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary tracking-tight flex items-center gap-2">
            <i className="las la-file-alt text-3xl text-info"></i>
            {isDomestic ? 'Domestic' : 'Global'} Reports &amp; Weekly Review
          </h1>
          <p className="text-secondary text-sm mt-1">Review your weekly performance scorecard or export customized CSV statements.</p>
        </div>

        <div className="flex items-center bg-surface border border-default rounded-xl p-1">
          <button
            type="button"
            onClick={() => setViewMode("scorecard")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              viewMode === "scorecard"
                ? "bg-blue-600 text-white"
                : "text-secondary hover:text-primary"
            }`}
          >
            Weekly Scorecard
          </button>
          <button
            type="button"
            onClick={() => setViewMode("export")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              viewMode === "export"
                ? "bg-blue-600 text-white"
                : "text-secondary hover:text-primary"
            }`}
          >
            CSV Export
          </button>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="print:hidden px-3 h-9 rounded-xl bg-surface border border-default text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1.5 cursor-pointer"
          title="Print or Save as PDF"
        >
          <i className="las la-print text-base" />
          <span>Print / PDF</span>
        </button>
      </div>

      {viewMode === "scorecard" ? (
        <WeeklyScorecard
          uid={user?.uid || "demo"}
          trades={trades}
          isDomestic={isDomestic}
          currencySymbol={currencySymbol}
        />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Filters Sidebar */}
        <Card className="lg:col-span-1 p-5 shadow-sm border-default h-fit">
          <h3 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
            <i className="las la-filter text-lg text-secondary"></i>
            Report Parameters
          </h3>
          
          <div className="space-y-5">
            <div>
              <label className="block text-[11px] font-bold text-secondary uppercase tracking-widest mb-2">Account</label>
              <CustomSelect 
                options={[
                  { value: "ALL", label: `All ${isDomestic ? 'Domestic' : 'Global'} Accounts` },
                  ...accounts.map(acc => ({ value: acc.id, label: acc.label }))
                ]}
                value={selectedAccountId}
                onChange={setSelectedAccountId}
                icon="las la-wallet"
              />
            </div>
            
            <div>
              <label className="block text-[11px] font-bold text-secondary uppercase tracking-widest mb-2">Start Date</label>
              <Input 
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                leftIcon={<i className="las la-calendar text-lg"></i>}
              />
            </div>
            
            <div>
              <label className="block text-[11px] font-bold text-secondary uppercase tracking-widest mb-2">End Date</label>
              <Input 
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                leftIcon={<i className="las la-calendar-check text-lg"></i>}
              />
            </div>

            {isDomestic && (
              <div className="flex items-center justify-between p-3 rounded-lg border border-default bg-elevated/50">
                <label className="text-[11px] font-bold text-secondary uppercase tracking-widest cursor-pointer" htmlFor="include-ipos-toggle">
                  Include IPOs
                </label>
                <div 
                  className={`w-10 h-5 rounded-full relative cursor-pointer transition-colors ${includeIpos ? 'bg-blue-500' : 'bg-surface border border-subtle'}`}
                  onClick={() => setIncludeIpos(!includeIpos)}
                  id="include-ipos-toggle"
                >
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm ${includeIpos ? 'left-[22px]' : 'left-0.5 bg-secondary'}`}></div>
                </div>
              </div>
            )}

            <Button 
              variant="primary" 
              className="w-full mt-4"
              onClick={handleExportCSV}
              leftIcon={<i className="las la-file-csv text-xl"></i>}
            >
              Export CSV
            </Button>
          </div>
        </Card>

        {/* Report Preview */}
        <div className="lg:col-span-3 space-y-6">
          <Card className="border-default shadow-sm overflow-hidden">
            <CardHeader className="bg-elevated/50 border-b border-subtle">
              <CardTitle className="text-sm font-bold text-primary uppercase tracking-widest">Report Preview</CardTitle>
            </CardHeader>
            <CardContent className="p-6">
              
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                <div className="p-4 rounded-xl border border-subtle bg-surface">
                  <div className="text-xs text-secondary font-bold uppercase tracking-widest mb-1">Total Trades</div>
                  <div className="text-2xl font-bold text-primary">{totalTrades}</div>
                </div>
                <div className="p-4 rounded-xl border border-subtle bg-surface">
                  <div className="text-xs text-secondary font-bold uppercase tracking-widest mb-1">Net P/L</div>
                  <div className={`text-2xl font-bold ${netPnL >= 0 ? 'text-success' : 'text-danger'}`}>
                    {netPnL >= 0 ? '+' : '-'}{currencySymbol}{Math.abs(netPnL).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-subtle bg-surface">
                  <div className="text-xs text-secondary font-bold uppercase tracking-widest mb-1">Win Rate</div>
                  <div className="text-2xl font-bold text-primary">{winRate.toFixed(1)}%</div>
                </div>
              </div>

              {filteredTrades.length === 0 ? (
                <div className="p-8 text-center border-2 border-dashed border-subtle rounded-xl text-secondary">
                  No data found for the selected parameters.
                </div>
              ) : (
                <div className="overflow-x-auto pb-2 border border-subtle rounded-xl">
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead>
                      <tr className="bg-elevated text-secondary text-[11px] font-bold uppercase tracking-widest border-b border-subtle">
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Symbol</th>
                        <th className="px-4 py-3 text-right">P/L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle">
                      {filteredTrades.slice(0, 10).map(t => (
                        <tr key={t.id} className="hover:bg-elevated/50 transition-colors">
                          <td className="px-4 py-3 text-secondary">{new Date(t.close_time).toLocaleDateString()}</td>
                          <td className="px-4 py-3 font-bold text-primary">{t.symbol}</td>
                          <td className={`px-4 py-3 text-right font-bold ${t.profit_loss >= 0 ? 'text-success' : 'text-danger'}`}>
                            {t.profit_loss >= 0 ? '+' : '-'}{currencySymbol}{Math.abs(t.profit_loss).toLocaleString(isDomestic ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filteredTrades.length > 10 && (
                    <div className="p-3 text-center text-xs font-bold text-secondary bg-elevated border-t border-subtle">
                      Showing 10 of {filteredTrades.length} trades. Export to see all.
                    </div>
                  )}
                </div>
              )}

            </CardContent>
          </Card>
        </div>

      </div>
      )}
    </div>
  );
}
